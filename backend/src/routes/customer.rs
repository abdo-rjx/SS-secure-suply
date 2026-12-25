use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::auth::session::{
    actor_for_user, cookie_value, load_session_user, CurrentUser, COOKIE_SID,
};
use crate::error::AppError;
use crate::state::AppState;

const MAX_REPORT_MESSAGE: usize = 500;

#[derive(Debug, Deserialize)]
pub struct SavedRequest {
    pub code_hash: String,
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct SavedProductView {
    pub id: i64,
    pub code_hash: String,
    pub carton_id: Option<i64>,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Serialize)]
pub struct SavedListResponse {
    pub items: Vec<SavedProductView>,
}

/// Validate a 0x-prefixed 32-byte hash and return it in lowercase.
pub fn normalize_hash(raw: &str) -> Result<String, AppError> {
    let t = raw.trim().to_ascii_lowercase();
    let hex_part = t.strip_prefix("0x").unwrap_or("");
    if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::bad_request("invalid_hash"));
    }
    Ok(format!("0x{hex_part}"))
}

fn chain_err(e: crate::chain::ChainError) -> AppError {
    AppError::Internal(format!("chain error: {e}"))
}

async fn optional_user(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<Option<CurrentUser>, AppError> {
    let Some(token) = cookie_value(headers, COOKIE_SID) else {
        return Ok(None);
    };
    Ok(load_session_user(&state.pool, &token).await?)
}

async fn approved_cooperative(
    state: &AppState,
    current: &CurrentUser,
) -> Result<crate::models::ActorRow, AppError> {
    let actor = actor_for_user(&state.pool, current.user.id)
        .await?
        .ok_or_else(|| AppError::forbidden("actor_required"))?;
    if actor.status != "approved" || actor.role != "cooperative" {
        return Err(AppError::forbidden("cooperative_only"));
    }
    Ok(actor)
}

/// Signed-in customer saves a verified unit. The unit must exist on chain.
pub async fn save_product(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<SavedRequest>,
) -> Result<(StatusCode, Json<SavedProductView>), AppError> {
    let code_hash = normalize_hash(&req.code_hash)?;
    let unit = state
        .chain
        .unit_info(code_hash.clone())
        .await
        .map_err(chain_err)?;
    if !unit.exists {
        return Err(AppError::not_found("code_not_found"));
    }
    let row = sqlx::query_as::<_, SavedProductView>(
        "INSERT INTO saved_products (user_id, code_hash, carton_id) VALUES ($1, $2, $3) \
         ON CONFLICT (user_id, code_hash) DO UPDATE SET carton_id = EXCLUDED.carton_id \
         RETURNING id, code_hash, carton_id, created_at",
    )
    .bind(current.user.id)
    .bind(&code_hash)
    .bind(unit.carton_id as i64)
    .fetch_one(&state.pool)
    .await?;
    Ok((StatusCode::CREATED, Json(row)))
}

/// Signed-in customer lists saved verified products.
pub async fn list_saved(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<SavedListResponse>, AppError> {
    let items = sqlx::query_as::<_, SavedProductView>(
        "SELECT id, code_hash, carton_id, created_at FROM saved_products \
         WHERE user_id = $1 ORDER BY created_at DESC, id DESC",
    )
    .bind(current.user.id)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(SavedListResponse { items }))
}

#[derive(Debug, Deserialize)]
pub struct ReportRequest {
    pub code_hash: String,
    pub message: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ReportCreatedResponse {
    pub id: i64,
    pub code_hash: String,
}

/// Report a suspicious unit. Login is optional: a signed-in user is attached
/// to the report; an anonymous visitor can still report.
pub async fn create_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ReportRequest>,
) -> Result<(StatusCode, Json<ReportCreatedResponse>), AppError> {
    let code_hash = normalize_hash(&req.code_hash)?;
    let message = req.message.unwrap_or_default().trim().to_string();
    if message.chars().count() > MAX_REPORT_MESSAGE {
        return Err(AppError::bad_request("invalid_message"));
    }

    let unit = state
        .chain
        .unit_info(code_hash.clone())
        .await
        .map_err(chain_err)?;
    let (carton_id, cooperative_address) = if unit.exists {
        let carton = state
            .chain
            .carton_info(unit.carton_id)
            .await
            .map_err(chain_err)?;
        (
            Some(unit.carton_id as i64),
            carton.map(|c| c.origin.to_ascii_lowercase()),
        )
    } else {
        (None, None)
    };

    let user = optional_user(&state, &headers).await?;
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO reports (user_id, code_hash, carton_id, cooperative_address, message) \
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(user.as_ref().map(|u| u.user.id))
    .bind(&code_hash)
    .bind(carton_id)
    .bind(&cooperative_address)
    .bind(&message)
    .fetch_one(&state.pool)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(ReportCreatedResponse { id, code_hash }),
    ))
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct CooperativeReportView {
    pub id: i64,
    pub code_hash: String,
    pub carton_id: Option<i64>,
    pub message: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Serialize)]
pub struct CooperativeReportsResponse {
    pub reports: Vec<CooperativeReportView>,
}

/// Approved cooperative lists reports about its own cartons. Never includes emails.
pub async fn cooperative_reports(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<CooperativeReportsResponse>, AppError> {
    let actor = approved_cooperative(&state, &current).await?;
    let reports = sqlx::query_as::<_, CooperativeReportView>(
        "SELECT id, code_hash, carton_id, message, created_at FROM reports \
         WHERE cooperative_address = $1 ORDER BY created_at DESC, id DESC",
    )
    .bind(&actor.wallet_address)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(CooperativeReportsResponse { reports }))
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct CooperativeAlertView {
    pub id: i64,
    pub code_hash: String,
    pub carton_id: Option<i64>,
    pub kind: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Serialize)]
pub struct CooperativeAlertsResponse {
    pub alerts: Vec<CooperativeAlertView>,
}

/// Approved cooperative lists anti-copy alerts about its own cartons.
pub async fn cooperative_alerts(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<CooperativeAlertsResponse>, AppError> {
    let actor = approved_cooperative(&state, &current).await?;
    let alerts = sqlx::query_as::<_, CooperativeAlertView>(
        "SELECT id, code_hash, carton_id, kind, created_at FROM alerts \
         WHERE cooperative_address = $1 ORDER BY created_at DESC, id DESC",
    )
    .bind(&actor.wallet_address)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(CooperativeAlertsResponse { alerts }))
}
