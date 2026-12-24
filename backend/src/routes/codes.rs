use axum::extract::State;
use axum::Json;
use serde::{Deserialize, Serialize};

use crate::auth::session::{actor_for_user, CurrentUser};
use crate::codes::generate_codes;
use crate::error::AppError;
use crate::state::AppState;

pub const MAX_CODES_PER_REQUEST: usize = 10;

#[derive(Debug, Deserialize)]
pub struct GenerateCodesRequest {
    pub count: u32,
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
    let pairs = generate_codes(req.count as usize)?;
    let mut codes = Vec::with_capacity(pairs.len());
    let mut hashes = Vec::with_capacity(pairs.len());
    for (code, hash) in pairs {
        codes.push(code);
        hashes.push(hash);
    }
    Ok(Json(GenerateCodesResponse { codes, hashes }))
}
