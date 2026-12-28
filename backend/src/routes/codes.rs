use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};

use crate::auth::session::{actor_for_user, CurrentUser};
use crate::codes::generate_codes;
use crate::error::AppError;
use crate::routes::products::PENDING_CARTON_MINUTES;
use crate::state::AppState;

pub const MAX_CODES_PER_REQUEST: usize = 10;

#[derive(Debug, Deserialize)]
pub struct GenerateCodesRequest {
    pub count: u32,
    /// Optional product the codes are for. When present, the backend records a
    /// pending carton creation for it (the product cannot be deleted meanwhile).
    pub product_hash: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct GenerateCodesResponse {
    pub codes: Vec<String>,
    pub hashes: Vec<String>,
}

/// Approved cooperative only. Codes are generated in memory and returned once.
/// They are never stored and never logged.
pub async fn generate(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<GenerateCodesRequest>,
) -> Result<Json<GenerateCodesResponse>, AppError> {
    let actor = actor_for_user(&state.pool, current.user.id)
        .await?
        .ok_or_else(|| AppError::forbidden("actor_required"))?;
    if actor.status != "approved" || actor.role != "cooperative" {
        return Err(AppError::forbidden("cooperative_only"));
    }
    if req.count == 0 || req.count as usize > MAX_CODES_PER_REQUEST {
        return Err(AppError::bad_request("invalid_count"));
    }

    if let Some(raw_hash) = req.product_hash.as_deref().map(str::trim) {
        if !raw_hash.is_empty() {
            let value = raw_hash.to_ascii_lowercase();
            let hex_part = value.strip_prefix("0x").unwrap_or("");
            if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(AppError::bad_request("invalid_hash"));
            }
            let hash = format!("0x{hex_part}");
            let owned: Option<(i64,)> = sqlx::query_as(
                "SELECT id FROM product_sheets WHERE cooperative_address = $1 AND content_hash = $2",
            )
            .bind(&actor.wallet_address)
            .bind(&hash)
            .fetch_optional(&state.pool)
            .await?;
            if owned.is_none() {
                return Err(AppError::not_found("product_not_found"));
            }
            sqlx::query("DELETE FROM pending_carton_creations WHERE content_hash = $1 AND expires_at <= now()")
                .bind(&hash)
                .execute(&state.pool)
                .await?;
            sqlx::query(
                "INSERT INTO pending_carton_creations (cooperative_address, content_hash, expires_at) \
                 VALUES ($1, $2, now() + ($3 * interval '1 minute'))",
            )
            .bind(&actor.wallet_address)
            .bind(&hash)
            .bind(PENDING_CARTON_MINUTES)
            .execute(&state.pool)
            .await?;
        }
    }

    let pairs = generate_codes(req.count as usize)?;
    let mut codes = Vec::with_capacity(pairs.len());
    let mut hashes = Vec::with_capacity(pairs.len());
    for (code, hash) in pairs {
        codes.push(code);
        hashes.push(hash);
    }
    Ok(Json(GenerateCodesResponse { codes, hashes }))
}
