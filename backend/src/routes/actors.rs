use axum::extract::{Query, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Deserialize)]
pub struct ActorsQuery {
    pub role: Option<String>,
}

/// Public view of an approved actor. Never includes email or phone.
#[derive(Debug, Clone, FromRow, Serialize)]
pub struct PublicActor {
    pub public_id: Option<String>,
    pub role: String,
    pub business_name: String,
    pub wallet_address: String,
}

#[derive(Debug, Serialize)]
pub struct ActorsResponse {
    pub actors: Vec<PublicActor>,
}

const ROLES: [&str; 3] = ["cooperative", "transporter", "seller"];

/// Public list of approved actors, used by the dashboards to pick a sender,
/// buyer or transporter wallet.
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ActorsQuery>,
) -> Result<Json<ActorsResponse>, AppError> {
    let role_filter = match query.role.as_deref().map(|r| r.trim().to_lowercase()) {
        None => None,
        Some(r) if r.is_empty() => None,
        Some(r) if ROLES.contains(&r.as_str()) => Some(r),
        Some(_) => return Err(AppError::bad_request("invalid_role")),
    };
    let rows = sqlx::query_as::<_, PublicActor>(
        "SELECT public_id, role, business_name, wallet_address \
         FROM actor_requests \
         WHERE status = 'approved' AND ($1::text IS NULL OR role = $1) \
         ORDER BY role ASC, public_id ASC, id ASC",
    )
    .bind(&role_filter)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(ActorsResponse { actors: rows }))
}
