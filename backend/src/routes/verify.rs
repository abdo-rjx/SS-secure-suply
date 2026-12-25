use axum::extract::State;
use axum::Json;
use serde::Deserialize;

use crate::error::AppError;
use crate::state::AppState;
use crate::verify::{verify_code, VerifyResponse};

#[derive(Debug, Deserialize)]
pub struct VerifyRequest {
    pub code: String,
    /// One id per user scan. A page refresh reuses the same id, so refreshes
    /// are not counted as new scans for the anti-copy alert.
    pub scan_id: Option<String>,
}

pub async fn verify(
    State(state): State<AppState>,
    Json(req): Json<VerifyRequest>,
) -> Result<Json<VerifyResponse>, AppError> {
    let res = verify_code(&state, &req.code, req.scan_id.as_deref()).await?;
    Ok(Json(res))
}
