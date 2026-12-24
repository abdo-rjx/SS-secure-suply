use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use alloy_primitives::keccak256;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::auth::session::{actor_for_user, CurrentUser};
use crate::error::AppError;
use crate::state::AppState;
use crate::wallet_msg::normalize_address;

pub const MAX_NAME: usize = 120;
pub const MAX_DESCRIPTION: usize = 2000;
pub const MAX_ORIGIN: usize = 120;

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct ProductSheet {
    pub id: i64,
    pub cooperative_address: String,
    pub name: String,
    pub description: String,
    pub origin: String,
    pub content_hash: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProductRequest {
    pub name: String,
    pub description: String,
    pub origin: String,
}

/// Canonical text hashed on chain: `v1\n<name>\n<description>\n<origin>`.
pub fn content_hash(name: &str, description: &str, origin: &str) -> String {
    let canonical = format!("v1\n{name}\n{description}\n{origin}");
    format!("0x{}", hex::encode(keccak256(canonical.as_bytes())))
}

fn clean(value: &str) -> String {
    value.trim().to_string()
}

/// Approved cooperative only. A sheet is content-addressed: changing any field
/// gives a new hash, so an older sheet is never overwritten (new version).
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<CreateProductRequest>,
) -> Result<(StatusCode, Json<ProductSheet>), AppError> {
    let actor = actor_for_user(&state.pool, current.user.id)
        .await?
        .ok_or_else(|| AppError::forbidden("actor_required"))?;
    if actor.status != "approved" || actor.role != "cooperative" {
        return Err(AppError::forbidden("cooperative_only"));
    }

    let name = clean(&req.name);
    let description = clean(&req.description);
    let origin = clean(&req.origin);
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(AppError::bad_request("invalid_name"));
    }
    if description.chars().count() > MAX_DESCRIPTION {
        return Err(AppError::bad_request("invalid_description"));
    }
    if origin.is_empty() || origin.chars().count() > MAX_ORIGIN {
        return Err(AppError::bad_request("invalid_origin"));
    }

    let hash = content_hash(&name, &description, &origin);
    let res = sqlx::query(
        "INSERT INTO product_sheets (cooperative_address, name, description, origin, content_hash) \
         VALUES ($1, $2, $3, $4, $5) \
         ON CONFLICT (cooperative_address, content_hash) DO NOTHING",
    )
    .bind(&actor.wallet_address)
    .bind(&name)
    .bind(&description)
    .bind(&origin)
    .bind(&hash)
    .execute(&state.pool)
    .await?;

    let sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, created_at \
         FROM product_sheets WHERE cooperative_address = $1 AND content_hash = $2",
    )
    .bind(&actor.wallet_address)
    .bind(&hash)
    .fetch_one(&state.pool)
    .await?;

    let status = if res.rows_affected() > 0 {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    Ok((status, Json(sheet)))
}

#[derive(Debug, Deserialize)]
pub struct ProductListQuery {
    pub cooperative: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProductListResponse {
    pub products: Vec<ProductSheet>,
}

/// Public list of product sheets, optionally filtered by cooperative wallet.
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ProductListQuery>,
) -> Result<Json<ProductListResponse>, AppError> {
    let cooperative = match query.cooperative.as_deref().map(str::trim) {
        Some(v) if !v.is_empty() => Some(normalize_address(v)?),
        _ => None,
    };
    let rows = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, created_at \
         FROM product_sheets WHERE ($1::text IS NULL OR cooperative_address = $1) \
         ORDER BY created_at DESC, id DESC",
    )
    .bind(&cooperative)
    .fetch_all(&state.pool)
    .await?;
    Ok(Json(ProductListResponse { products: rows }))
}

/// Public product sheet lookup by hash.
pub async fn get(
    State(state): State<AppState>,
    Path(hash): Path<String>,
) -> Result<Json<ProductSheet>, AppError> {
    let raw = hash.trim().to_ascii_lowercase();
    let hex_part = raw.strip_prefix("0x").unwrap_or("");
    if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::bad_request("invalid_hash"));
    }
    let normalized = format!("0x{hex_part}");
    let sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, created_at \
         FROM product_sheets WHERE content_hash = $1 ORDER BY id ASC LIMIT 1",
    )
    .bind(&normalized)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("product_not_found"))?;
    Ok(Json(sheet))
}
