use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::auth::session::{
    actor_for_user, clear_session_cookies, create_session, me_response, set_session_cookies,
    CurrentUser,
};
use crate::error::{is_unique_violation, AppError};
use crate::models::{
    GoogleLoginRequest, LoginRequest, MeResponse, SignupRequest, UserRow, UserView,
};
use crate::passwords::{
    dummy_verify, hash_password, normalize_email, normalize_user_name, validate_password,
    verify_password,
};
use crate::state::AppState;

#[derive(Debug, FromRow)]
struct UserAuthRow {
    id: Uuid,
    google_sub: Option<String>,
    email: String,
    name: Option<String>,
    wallet_address: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
    password_hash: Option<String>,
}

impl UserAuthRow {
    fn into_user(self) -> UserRow {
        UserRow {
            id: self.id,
            google_sub: self.google_sub,
            email: self.email,
            name: self.name,
            wallet_address: self.wallet_address,
            created_at: self.created_at,
        }
    }
}

async fn session_response(
    state: &AppState,
    user: UserRow,
    status: StatusCode,
) -> Result<Response, AppError> {
    let (token, csrf_token) = create_session(&state.pool, user.id).await?;
    let actor = actor_for_user(&state.pool, user.id).await?;
    let me = MeResponse {
        user: UserView::from(user.clone()),
        actor,
        is_admin: user.email == state.config.admin_email,
        csrf_token: csrf_token.clone(),
    };

    let mut headers = HeaderMap::new();
    set_session_cookies(
        &mut headers,
        &token,
        &csrf_token,
        state.config.cookie_secure,
    );
    let mut res = (status, Json(me)).into_response();
    res.headers_mut().extend(headers);
    Ok(res)
}

pub async fn google_login(
    State(state): State<AppState>,
    Json(req): Json<GoogleLoginRequest>,
) -> Result<Response, AppError> {
    if state.config.google_client_id.trim().is_empty() {
        return Err(AppError::bad_request("google_not_configured"));
    }
    if req.id_token.trim().is_empty() {
        return Err(AppError::bad_request("id_token_required"));
    }
    let claims = state.google.verify(req.id_token.trim()).await?;

    // Never merge a password account and a Google account automatically: the
    // Google email is verified, but the password account email is not proven to
    // belong to the same person. Same for the reverse direction.
    if let Some(by_sub) = sqlx::query_as::<_, UserAuthRow>(
        "SELECT id, google_sub, email, name, wallet_address, created_at, password_hash \
         FROM users WHERE google_sub = $1",
    )
    .bind(&claims.sub)
    .fetch_optional(&state.pool)
    .await?
    {
        if by_sub.email != claims.email {
            let email_owner: Option<(Option<String>,)> = sqlx::query_as(
                "SELECT password_hash FROM users WHERE email = $1 AND id <> $2",
            )
            .bind(&claims.email)
            .bind(by_sub.id)
            .fetch_optional(&state.pool)
            .await?;
            if let Some((password_hash,)) = email_owner {
                let code = if password_hash.is_some() {
                    "account_exists_with_password"
                } else {
                    "email_used_by_other_account"
                };
                return Err(AppError::conflict(code));
            }
        }
        let updated = sqlx::query_as::<_, UserAuthRow>(
            "UPDATE users SET email = $2, name = COALESCE($3, name), updated_at = now() \
             WHERE id = $1 \
             RETURNING id, google_sub, email, name, wallet_address, created_at, password_hash",
        )
        .bind(by_sub.id)
        .bind(&claims.email)
        .bind(&claims.name)
        .fetch_one(&state.pool)
        .await
        .map_err(|e| {
            if is_unique_violation(&e) {
                AppError::conflict("email_used_by_other_account")
            } else {
                AppError::from(e)
            }
        })?;
        return session_response(&state, updated.into_user(), StatusCode::OK).await;
    }

    if let Some(existing) = sqlx::query_as::<_, UserAuthRow>(
        "SELECT id, google_sub, email, name, wallet_address, created_at, password_hash \
         FROM users WHERE email = $1",
    )
    .bind(&claims.email)
    .fetch_optional(&state.pool)
    .await?
    {
        let code = if existing.password_hash.is_some() {
            "account_exists_with_password"
        } else {
            "email_used_by_other_account"
        };
        return Err(AppError::conflict(code));
    }

    let created = sqlx::query_as::<_, UserAuthRow>(
        "INSERT INTO users (google_sub, email, name) VALUES ($1, $2, $3) \
         RETURNING id, google_sub, email, name, wallet_address, created_at, password_hash",
    )
    .bind(&claims.sub)
    .bind(&claims.email)
    .bind(&claims.name)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            AppError::conflict("email_used_by_other_account")
        } else {
            AppError::from(e)
        }
    })?;

    session_response(&state, created.into_user(), StatusCode::OK).await
}

/// Create a password account. Every new account is a simple client (no actor
/// request). The admin email is refused here: the admin account is created from
/// the terminal (scripts/create-admin.sh) or by a verified Google login.
pub async fn signup(
    State(state): State<AppState>,
    Json(req): Json<SignupRequest>,
) -> Result<Response, AppError> {
    let name = normalize_user_name(&req.name)?;
    let email = normalize_email(&req.email)?;
    validate_password(&req.password)?;

    if email == state.config.admin_email {
        return Err(AppError::forbidden("admin_signup_forbidden"));
    }

    if let Some(existing) = sqlx::query_as::<_, UserAuthRow>(
        "SELECT id, google_sub, email, name, wallet_address, created_at, password_hash \
         FROM users WHERE email = $1",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?
    {
        let code = if existing.password_hash.is_some() {
            "email_already_registered"
        } else {
            "email_used_by_google"
        };
        return Err(AppError::conflict(code));
    }

    let password_hash = hash_password(&req.password)?;
    let created = sqlx::query_as::<_, UserAuthRow>(
        "INSERT INTO users (google_sub, email, name, password_hash) \
         VALUES (NULL, $1, $2, $3) \
         RETURNING id, google_sub, email, name, wallet_address, created_at, password_hash",
    )
    .bind(&email)
    .bind(&name)
    .bind(&password_hash)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            AppError::conflict("email_already_registered")
        } else {
            AppError::from(e)
        }
    })?;

    session_response(&state, created.into_user(), StatusCode::CREATED).await
}

/// Password login. A wrong email and a wrong password give the exact same
/// generic error. Passwords are never logged.
pub async fn login(
    State(state): State<AppState>,
    Json(req): Json<LoginRequest>,
) -> Result<Response, AppError> {
    let email = match normalize_email(&req.email) {
        Ok(v) => v,
        Err(_) => {
            dummy_verify(&req.password);
            return Err(AppError::unauthorized("invalid_credentials"));
        }
    };
    let row = sqlx::query_as::<_, UserAuthRow>(
        "SELECT id, google_sub, email, name, wallet_address, created_at, password_hash \
         FROM users WHERE email = $1",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await?;

    let Some(row) = row else {
        dummy_verify(&req.password);
        return Err(AppError::unauthorized("invalid_credentials"));
    };
    let Some(stored_hash) = row.password_hash.as_deref() else {
        // Google-only account: no password exists, so no password can match.
        dummy_verify(&req.password);
        return Err(AppError::unauthorized("invalid_credentials"));
    };
    if !verify_password(&req.password, stored_hash) {
        return Err(AppError::unauthorized("invalid_credentials"));
    }

    session_response(&state, row.into_user(), StatusCode::OK).await
}

pub async fn me(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<MeResponse>, AppError> {
    Ok(Json(me_response(&state, &current).await?))
}

pub async fn logout(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Response, AppError> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(&current.token_hash)
        .execute(&state.pool)
        .await?;
    let mut headers = HeaderMap::new();
    clear_session_cookies(&mut headers, state.config.cookie_secure);
    let mut res = Json(serde_json::json!({ "ok": true })).into_response();
    res.headers_mut().extend(headers);
    Ok(res)
}
