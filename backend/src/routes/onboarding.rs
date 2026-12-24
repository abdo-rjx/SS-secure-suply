use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;

use crate::auth::session::{actor_for_user, CurrentUser};
use crate::error::{is_unique_violation, AppError};
use crate::models::{ActorRow, OnboardingRequest};
use crate::state::AppState;

pub const ROLES: [&str; 3] = ["cooperative", "transporter", "seller"];
pub const MAX_BUSINESS_NAME: usize = 120;

pub async fn apply(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<OnboardingRequest>,
) -> Result<(StatusCode, Json<ActorRow>), AppError> {
    let role = req.role.trim().to_lowercase();
    if !ROLES.contains(&role.as_str()) {
        return Err(AppError::bad_request("invalid_role"));
    }
    let business_name = req.business_name.trim().to_string();
    if business_name.is_empty() {
        return Err(AppError::bad_request("invalid_business_name"));
    }
    if business_name.chars().count() > MAX_BUSINESS_NAME {
        return Err(AppError::bad_request("invalid_business_name"));
    }
    let wallet_address = current
        .user
        .wallet_address
        .clone()
        .ok_or_else(|| AppError::bad_request("wallet_not_linked"))?;

    if actor_for_user(&state.pool, current.user.id).await?.is_some() {
        return Err(AppError::conflict("already_applied"));
    }
    let wallet_busy: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM actor_requests WHERE wallet_address = $1 AND status <> 'rejected'",
    )
    .bind(&wallet_address)
    .fetch_optional(&state.pool)
    .await?;
    if wallet_busy.is_some() {
        return Err(AppError::conflict("wallet_taken"));
    }

    let actor = sqlx::query_as::<_, ActorRow>(
        "INSERT INTO actor_requests (user_id, role, business_name, wallet_address) \
         VALUES ($1, $2, $3, $4) \
         RETURNING id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by",
    )
    .bind(current.user.id)
    .bind(&role)
    .bind(&business_name)
    .bind(&wallet_address)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            AppError::conflict("wallet_taken")
        } else {
            AppError::from(e)
        }
    })?;

    Ok((StatusCode::CREATED, Json(actor)))
}
