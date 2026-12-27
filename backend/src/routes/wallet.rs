use axum::extract::State;
use axum::Json;
use chrono::{Duration, Utc};
use sqlx::FromRow;
use uuid::Uuid;

use crate::auth::session::{actor_for_user, random_hex, CurrentUser};
use crate::error::{is_unique_violation, AppError};
use crate::models::{
    UserRow, UserView, WalletNonceRequest, WalletNonceResponse, WalletVerifyRequest,
};
use crate::state::AppState;
use crate::wallet_msg::{
    build_eip4361_message, normalize_address, verify_personal_sign,
};

const NONCE_TTL_MINUTES: i64 = 10;

#[derive(Debug, FromRow)]
struct NonceRow {
    id: i64,
    message: String,
}

pub async fn nonce(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<WalletNonceRequest>,
) -> Result<Json<WalletNonceResponse>, AppError> {
    let address = normalize_address(&req.address)?;

    if current.user.wallet_address.is_some() {
        return Err(AppError::conflict("wallet_already_linked"));
    }
    if let Some(actor) = actor_for_user(&state.pool, current.user.id).await? {
        if actor.status != "rejected" {
            return Err(AppError::conflict("wallet_locked"));
        }
    }
    let taken: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM users WHERE wallet_address = $1 AND id <> $2")
            .bind(&address)
            .bind(current.user.id)
            .fetch_optional(&state.pool)
            .await?;
    if taken.is_some() {
        return Err(AppError::conflict("wallet_taken"));
    }

    // Only the newest nonce for a user is valid.
    sqlx::query("UPDATE wallet_nonces SET used_at = now() WHERE user_id = $1 AND used_at IS NULL")
        .bind(current.user.id)
        .execute(&state.pool)
        .await?;

    let nonce = random_hex(16)?;
    let issued_at = Utc::now();
    let expires_at = issued_at + Duration::minutes(NONCE_TTL_MINUTES);
    let message = build_eip4361_message(&state.config, &address, &nonce, issued_at, expires_at)?;

    sqlx::query(
        "INSERT INTO wallet_nonces (user_id, address, nonce, message, expires_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(current.user.id)
    .bind(&address)
    .bind(&nonce)
    .bind(&message)
    .bind(expires_at)
    .execute(&state.pool)
    .await?;

    Ok(Json(WalletNonceResponse {
        address,
        nonce,
        message,
        expires_at,
    }))
}

#[derive(Debug, FromRow)]
struct LockedUserRow {
    id: Uuid,
    google_sub: Option<String>,
    email: String,
    name: Option<String>,
    wallet_address: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
}

pub async fn verify(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<WalletVerifyRequest>,
) -> Result<Json<UserView>, AppError> {
    let address = normalize_address(&req.address)?;
    let signature = req.signature.trim().to_string();

    let mut tx = state.pool.begin().await?;

    let user = sqlx::query_as::<_, LockedUserRow>(
        "SELECT id, google_sub, email, name, wallet_address, created_at \
         FROM users WHERE id = $1 FOR UPDATE",
    )
    .bind(current.user.id)
    .fetch_one(&mut *tx)
    .await?;
    if user.wallet_address.is_some() {
        return Err(AppError::conflict("wallet_already_linked"));
    }

    let active_actor: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM actor_requests WHERE user_id = $1 AND status <> 'rejected'",
    )
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await?;
    if active_actor.is_some() {
        return Err(AppError::conflict("wallet_locked"));
    }

    let nonce_row = sqlx::query_as::<_, NonceRow>(
        "SELECT id, message FROM wallet_nonces \
         WHERE user_id = $1 AND address = $2 AND used_at IS NULL AND expires_at > now() \
         ORDER BY id DESC LIMIT 1 FOR UPDATE",
    )
    .bind(user.id)
    .bind(&address)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::bad_request("nonce_missing_or_expired"))?;

    verify_personal_sign(&address, &nonce_row.message, &signature)?;

    let taken: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM users WHERE wallet_address = $1 AND id <> $2")
            .bind(&address)
            .bind(user.id)
            .fetch_optional(&mut *tx)
            .await?;
    if taken.is_some() {
        return Err(AppError::conflict("wallet_taken"));
    }

    sqlx::query("UPDATE wallet_nonces SET used_at = now() WHERE id = $1")
        .bind(nonce_row.id)
        .execute(&mut *tx)
        .await?;

    let updated = sqlx::query_as::<_, LockedUserRow>(
        "UPDATE users SET wallet_address = $1, updated_at = now() WHERE id = $2 \
         RETURNING id, google_sub, email, name, wallet_address, created_at",
    )
    .bind(&address)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            AppError::conflict("wallet_taken")
        } else {
            AppError::from(e)
        }
    })?;

    tx.commit().await?;

    Ok(Json(UserView::from(UserRow {
        id: updated.id,
        google_sub: updated.google_sub,
        email: updated.email,
        name: updated.name,
        wallet_address: updated.wallet_address,
        created_at: updated.created_at,
    })))
}
