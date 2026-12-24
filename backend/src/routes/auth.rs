use axum::extract::State;
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use axum::Json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::auth::session::{
    actor_for_user, clear_session_cookies, create_session, me_response, set_session_cookies,
    CurrentUser,
};
use crate::error::AppError;
use crate::models::{GoogleLoginRequest, MeResponse, UserRow, UserView};
use crate::state::AppState;

#[derive(Debug, FromRow)]
struct UpsertUserRow {
    id: Uuid,
    google_sub: String,
    email: String,
    name: Option<String>,
    wallet_address: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn google_login(
    State(state): State<AppState>,
    Json(req): Json<GoogleLoginRequest>,
) -> Result<Response, AppError> {
    if req.id_token.trim().is_empty() {
        return Err(AppError::bad_request("id_token_required"));
    }
    let claims = state.google.verify(req.id_token.trim()).await?;

    let row = sqlx::query_as::<_, UpsertUserRow>(
        "INSERT INTO users (google_sub, email, name) VALUES ($1, $2, $3) \
         ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, \
         updated_at = now() \
         RETURNING id, google_sub, email, name, wallet_address, created_at",
    )
    .bind(&claims.sub)
    .bind(&claims.email)
    .bind(&claims.name)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if crate::error::is_unique_violation(&e) {
            AppError::conflict("email_used_by_other_account")
        } else {
            AppError::from(e)
        }
    })?;
    let user = UserRow {
        id: row.id,
        google_sub: row.google_sub,
        email: row.email,
        name: row.name,
        wallet_address: row.wallet_address,
        created_at: row.created_at,
    };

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
    let mut res = Json(me).into_response();
    res.headers_mut().extend(headers);
    Ok(res)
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
