use axum::extract::{Path, Query, State};
use axum::Json;
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::admin_tx::{verify_admin_tx, AdminAction};
use crate::auth::session::AdminUser;
use crate::error::AppError;
use crate::models::{ActorRow, AdminActorView, AdminListQuery, RejectRequest, TxHashRequest};
use crate::state::AppState;
use crate::wallet_msg::normalize_tx_hash;

const STATUSES: [&str; 4] = ["pending", "approved", "rejected", "suspended"];
const ROLE_PREFIXES: [(&str, &str); 3] = [
    ("cooperative", "COOP"),
    ("transporter", "TRN"),
    ("seller", "SEL"),
];

#[derive(Debug, Serialize)]
pub struct AdminListResponse {
    pub requests: Vec<AdminActorView>,
}

#[derive(Debug, FromRow)]
struct JoinedActorRow {
    id: i64,
    user_id: Uuid,
    email: String,
    role: String,
    business_name: String,
    wallet_address: String,
    status: String,
    public_id: Option<String>,
    reject_reason: Option<String>,
    tx_hash: Option<String>,
    created_at: chrono::DateTime<chrono::Utc>,
    updated_at: chrono::DateTime<chrono::Utc>,
    reviewed_at: Option<chrono::DateTime<chrono::Utc>>,
    reviewed_by: Option<Uuid>,
}

impl From<JoinedActorRow> for AdminActorView {
    fn from(r: JoinedActorRow) -> Self {
        Self {
            id: r.id,
            user_id: r.user_id,
            email: r.email,
            role: r.role,
            business_name: r.business_name,
            wallet_address: r.wallet_address,
            status: r.status,
            public_id: r.public_id,
            reject_reason: r.reject_reason,
            tx_hash: r.tx_hash,
            created_at: r.created_at,
            updated_at: r.updated_at,
            reviewed_at: r.reviewed_at,
            reviewed_by: r.reviewed_by,
        }
    }
}

pub async fn list(
    State(state): State<AppState>,
    _admin: AdminUser,
    Query(query): Query<AdminListQuery>,
) -> Result<Json<AdminListResponse>, AppError> {
    let status_filter = match query.status.as_deref().map(|s| s.trim().to_lowercase()) {
        None => Some("pending".to_string()),
        Some(s) if s == "all" => None,
        Some(s) if STATUSES.contains(&s.as_str()) => Some(s),
        Some(_) => return Err(AppError::bad_request("invalid_status")),
    };

    let rows = sqlx::query_as::<_, JoinedActorRow>(
        "SELECT a.id, a.user_id, u.email, a.role, a.business_name, a.wallet_address, a.status, \
         a.public_id, a.reject_reason, a.tx_hash, a.created_at, a.updated_at, a.reviewed_at, \
         a.reviewed_by \
         FROM actor_requests a JOIN users u ON u.id = a.user_id \
         WHERE ($1::text IS NULL OR a.status = $1) \
         ORDER BY a.created_at ASC, a.id ASC",
    )
    .bind(&status_filter)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminListResponse {
        requests: rows.into_iter().map(AdminActorView::from).collect(),
    }))
}

async fn lock_request(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    id: i64,
) -> Result<ActorRow, AppError> {
    sqlx::query_as::<_, ActorRow>(
        "SELECT id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by \
         FROM actor_requests WHERE id = $1 FOR UPDATE",
    )
    .bind(id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| AppError::not_found("request_not_found"))
}

/// Record an admin transaction hash. A hash can be used once only.
async fn record_tx_hash(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tx_hash: &str,
    actor_request_id: i64,
    action: &str,
) -> Result<(), AppError> {
    let res = sqlx::query(
        "INSERT INTO used_tx_hashes (tx_hash, actor_request_id, action) VALUES ($1, $2, $3) \
         ON CONFLICT (tx_hash) DO NOTHING",
    )
    .bind(tx_hash)
    .bind(actor_request_id)
    .bind(action)
    .execute(&mut **tx)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::conflict("tx_hash_already_used"));
    }
    Ok(())
}

pub async fn approve(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<TxHashRequest>,
) -> Result<Json<ActorRow>, AppError> {
    let tx_hash = normalize_tx_hash(&req.tx_hash)?;
    let mut tx = state.pool.begin().await?;
    let actor = lock_request(&mut tx, id).await?;
    if actor.status != "pending" {
        return Err(AppError::conflict("invalid_status"));
    }
    verify_admin_tx(
        &state,
        &tx_hash,
        AdminAction::Approve,
        &actor.wallet_address,
        &actor.role,
    )
    .await?;
    record_tx_hash(&mut tx, &tx_hash, id, AdminAction::Approve.name()).await?;

    let prefix = ROLE_PREFIXES
        .iter()
        .find(|(role, _)| *role == actor.role)
        .map(|(_, p)| *p)
        .ok_or_else(|| AppError::Internal("unknown actor role in database".into()))?;

    let (last_value,): (i32,) =
        sqlx::query_as("UPDATE public_id_counters SET last_value = last_value + 1 WHERE prefix = $1 RETURNING last_value")
            .bind(prefix)
            .fetch_one(&mut *tx)
            .await?;
    let public_id = format!("{prefix}-{last_value:03}");

    let updated = sqlx::query_as::<_, ActorRow>(
        "UPDATE actor_requests SET status = 'approved', public_id = $2, tx_hash = $3, \
         reviewed_at = now(), reviewed_by = $4, updated_at = now() WHERE id = $1 \
         RETURNING id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by",
    )
    .bind(id)
    .bind(&public_id)
    .bind(&tx_hash)
    .bind(admin.0.user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(updated))
}

/// Reject a pending request. A pending applicant has no role on chain, so there is
/// no on-chain transaction to verify for this action.
pub async fn reject(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<RejectRequest>,
) -> Result<Json<ActorRow>, AppError> {
    let reason = req.reason.map(|r| r.trim().to_string()).filter(|r| !r.is_empty());
    if let Some(r) = &reason {
        if r.chars().count() > 500 {
            return Err(AppError::bad_request("reason_too_long"));
        }
    }
    let mut tx = state.pool.begin().await?;
    let actor = lock_request(&mut tx, id).await?;
    if actor.status != "pending" {
        return Err(AppError::conflict("invalid_status"));
    }
    let updated = sqlx::query_as::<_, ActorRow>(
        "UPDATE actor_requests SET status = 'rejected', reject_reason = $2, \
         reviewed_at = now(), reviewed_by = $3, updated_at = now() WHERE id = $1 \
         RETURNING id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by",
    )
    .bind(id)
    .bind(&reason)
    .bind(admin.0.user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(updated))
}

pub async fn suspend(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<TxHashRequest>,
) -> Result<Json<ActorRow>, AppError> {
    let tx_hash = normalize_tx_hash(&req.tx_hash)?;
    let mut tx = state.pool.begin().await?;
    let actor = lock_request(&mut tx, id).await?;
    if actor.status != "approved" {
        return Err(AppError::conflict("invalid_status"));
    }
    verify_admin_tx(
        &state,
        &tx_hash,
        AdminAction::Suspend,
        &actor.wallet_address,
        &actor.role,
    )
    .await?;
    record_tx_hash(&mut tx, &tx_hash, id, AdminAction::Suspend.name()).await?;

    let updated = sqlx::query_as::<_, ActorRow>(
        "UPDATE actor_requests SET status = 'suspended', tx_hash = $2, \
         reviewed_at = now(), reviewed_by = $3, updated_at = now() WHERE id = $1 \
         RETURNING id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by",
    )
    .bind(id)
    .bind(&tx_hash)
    .bind(admin.0.user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(updated))
}

/// Reactivate a suspended actor. The role stays the same; the on-chain
/// transaction must be an ACTOR_SET event for the same wallet and role.
pub async fn reactivate(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<TxHashRequest>,
) -> Result<Json<ActorRow>, AppError> {
    let tx_hash = normalize_tx_hash(&req.tx_hash)?;
    let mut tx = state.pool.begin().await?;
    let actor = lock_request(&mut tx, id).await?;
    if actor.status != "suspended" {
        return Err(AppError::conflict("invalid_status"));
    }
    verify_admin_tx(
        &state,
        &tx_hash,
        AdminAction::Reactivate,
        &actor.wallet_address,
        &actor.role,
    )
    .await?;
    record_tx_hash(&mut tx, &tx_hash, id, AdminAction::Reactivate.name()).await?;

    let updated = sqlx::query_as::<_, ActorRow>(
        "UPDATE actor_requests SET status = 'approved', tx_hash = $2, \
         reviewed_at = now(), reviewed_by = $3, updated_at = now() WHERE id = $1 \
         RETURNING id, user_id, role, business_name, wallet_address, status, public_id, \
         reject_reason, tx_hash, created_at, updated_at, reviewed_at, reviewed_by",
    )
    .bind(id)
    .bind(&tx_hash)
    .bind(admin.0.user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Json(updated))
}
