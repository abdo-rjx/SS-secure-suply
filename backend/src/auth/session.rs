use axum::extract::FromRequestParts;
use axum::http::header::{self, HeaderMap, HeaderValue};
use axum::http::request::Parts;
use chrono::{DateTime, Duration, Utc};
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::{ActorRow, MeResponse, UserRow, UserView};
use crate::state::AppState;

pub const COOKIE_SID: &str = "sid";
pub const COOKIE_CSRF: &str = "csrf";
pub const CSRF_HEADER: &str = "x-csrf-token";
pub const SESSION_TTL_HOURS: i64 = 24;

pub fn random_hex(bytes: usize) -> Result<String, AppError> {
    let mut buf = vec![0u8; bytes];
    getrandom::fill(&mut buf).map_err(|_| AppError::Internal("random generator failed".into()))?;
    Ok(hex::encode(buf))
}

pub fn hash_token(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

pub fn cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    for value in headers.get_all(header::COOKIE) {
        let Ok(raw) = value.to_str() else { continue };
        for part in raw.split(';') {
            let part = part.trim();
            if let Some((k, v)) = part.split_once('=') {
                if k == name {
                    return Some(v.to_string());
                }
            }
        }
    }
    None
}

fn cookie_pair(name: &str, value: &str, max_age: i64, http_only: bool, secure: bool) -> HeaderValue {
    let mut cookie = format!("{name}={value}; Path=/; Max-Age={max_age}; SameSite=Lax");
    if http_only {
        cookie.push_str("; HttpOnly");
    }
    if secure {
        cookie.push_str("; Secure");
    }
    HeaderValue::from_str(&cookie).expect("cookie header value is valid")
}

pub fn set_session_cookies(
    headers: &mut HeaderMap,
    token: &str,
    csrf_token: &str,
    secure: bool,
) {
    let max_age = SESSION_TTL_HOURS * 3600;
    headers.append(
        header::SET_COOKIE,
        cookie_pair(COOKIE_SID, token, max_age, true, secure),
    );
    headers.append(
        header::SET_COOKIE,
        cookie_pair(COOKIE_CSRF, csrf_token, max_age, false, secure),
    );
}

pub fn clear_session_cookies(headers: &mut HeaderMap, secure: bool) {
    headers.append(
        header::SET_COOKIE,
        cookie_pair(COOKIE_SID, "", 0, true, secure),
    );
    headers.append(
        header::SET_COOKIE,
        cookie_pair(COOKIE_CSRF, "", 0, false, secure),
    );
}

pub async fn create_session(
    pool: &sqlx::PgPool,
    user_id: Uuid,
) -> Result<(String, String), AppError> {
    let token = random_hex(32)?;
    let csrf_token = random_hex(32)?;
    let token_hash = hash_token(&token);
    let expires_at = Utc::now() + Duration::hours(SESSION_TTL_HOURS);
    sqlx::query("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES ($1, $2, $3, $4)")
        .bind(&token_hash)
        .bind(user_id)
        .bind(&csrf_token)
        .bind(expires_at)
        .execute(pool)
        .await?;
    Ok((token, csrf_token))
}

#[derive(Debug, FromRow)]
struct SessionUserRow {
    id: Uuid,
    google_sub: Option<String>,
    email: String,
    name: Option<String>,
    wallet_address: Option<String>,
    created_at: DateTime<Utc>,
    csrf_token: String,
}

#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub user: UserRow,
    pub csrf_token: String,
    pub token_hash: Vec<u8>,
}

pub async fn load_session_user(
    pool: &sqlx::PgPool,
    token: &str,
) -> Result<Option<CurrentUser>, AppError> {
    let token_hash = hash_token(token);
    let row = sqlx::query_as::<_, SessionUserRow>(
        "SELECT u.id, u.google_sub, u.email, u.name, u.wallet_address, u.created_at, s.csrf_token \
         FROM sessions s JOIN users u ON u.id = s.user_id \
         WHERE s.token_hash = $1 AND s.expires_at > now()",
    )
    .bind(&token_hash)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|r| CurrentUser {
        user: UserRow {
            id: r.id,
            google_sub: r.google_sub,
            email: r.email,
            name: r.name,
            wallet_address: r.wallet_address,
            created_at: r.created_at,
        },
        csrf_token: r.csrf_token,
        token_hash,
    }))
}

pub fn csrf_matches(provided: &str, expected: &str) -> bool {
    provided.as_bytes().len() == expected.as_bytes().len()
        && bool::from(provided.as_bytes().ct_eq(expected.as_bytes()))
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = cookie_value(&parts.headers, COOKIE_SID)
            .ok_or_else(|| AppError::unauthorized("not_signed_in"))?;
        load_session_user(&state.pool, &token)
            .await?
            .ok_or_else(|| AppError::unauthorized("session_expired"))
    }
}

/// Signed in user whose email equals ADMIN_EMAIL.
#[derive(Debug, Clone)]
pub struct AdminUser(pub CurrentUser);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let user = CurrentUser::from_request_parts(parts, state).await?;
        if user.user.email != state.config.admin_email {
            return Err(AppError::forbidden("admin_only"));
        }
        Ok(AdminUser(user))
    }
}

pub async fn actor_for_user(pool: &sqlx::PgPool, user_id: Uuid) -> Result<Option<ActorRow>, AppError> {
    let row = sqlx::query_as::<_, ActorRow>(
        "SELECT id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by \
         FROM actor_requests WHERE user_id = $1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn me_response(state: &AppState, current: &CurrentUser) -> Result<MeResponse, AppError> {
    let actor = actor_for_user(&state.pool, current.user.id).await?;
    let is_admin = current.user.email == state.config.admin_email;
    Ok(MeResponse {
        user: UserView::from(current.user.clone()),
        actor,
        is_admin,
        csrf_token: current.csrf_token.clone(),
    })
}
