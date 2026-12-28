use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use alloy_primitives::keccak256;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::auth::session::{actor_for_user, CurrentUser};
use crate::error::AppError;
use crate::models::ActorRow;
use crate::state::AppState;
use crate::wallet_msg::normalize_address;

pub const MAX_NAME: usize = 120;
pub const MAX_DESCRIPTION: usize = 2000;
pub const MAX_ORIGIN: usize = 120;

/// Minutes a code-generation request keeps a carton creation "pending".
pub const PENDING_CARTON_MINUTES: i64 = 2;

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct ProductSheet {
    pub id: i64,
    pub cooperative_address: String,
    pub name: String,
    pub description: String,
    pub origin: String,
    pub content_hash: String,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
    pub archived_at: Option<chrono::DateTime<chrono::Utc>>,
    /// True when at least one carton on chain references this content hash.
    /// Not a database column.
    #[sqlx(default)]
    pub used: bool,
}

#[derive(Debug, Serialize)]
pub struct ProductListResponse {
    pub products: Vec<ProductSheet>,
}

#[derive(Debug, Deserialize)]
pub struct CreateProductRequest {
    pub name: String,
    pub description: String,
    pub origin: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateProductRequest {
    pub name: String,
    pub description: String,
    pub origin: String,
}

#[derive(Debug, Default, Deserialize)]
pub struct ProductListQuery {
    pub cooperative: Option<String>,
    /// `1` or `true` also returns archived sheets (for the cooperative's own list).
    pub include_archived: Option<String>,
}

/// Canonical text hashed on chain: `v1\n<name>\n<description>\n<origin>`.
pub fn content_hash(name: &str, description: &str, origin: &str) -> String {
    let canonical = format!("v1\n{name}\n{description}\n{origin}");
    format!("0x{}", hex::encode(keccak256(canonical.as_bytes())))
}

fn clean(value: &str) -> String {
    value.trim().to_string()
}

fn clean_fields(name: &str, description: &str, origin: &str) -> Result<(String, String, String), AppError> {
    let name = clean(name);
    let description = clean(description);
    let origin = clean(origin);
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(AppError::bad_request("invalid_name"));
    }
    if description.chars().count() > MAX_DESCRIPTION {
        return Err(AppError::bad_request("invalid_description"));
    }
    if origin.is_empty() || origin.chars().count() > MAX_ORIGIN {
        return Err(AppError::bad_request("invalid_origin"));
    }
    Ok((name, description, origin))
}

fn normalize_hash(raw: &str) -> Result<String, AppError> {
    let value = raw.trim().to_ascii_lowercase();
    let hex_part = value.strip_prefix("0x").unwrap_or("");
    if hex_part.len() != 64 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::bad_request("invalid_hash"));
    }
    Ok(format!("0x{hex_part}"))
}

/// Approved cooperative only. A sheet is content-addressed: changing any field
/// gives a new hash, so an older sheet is never overwritten (new version).
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    Json(req): Json<CreateProductRequest>,
) -> Result<(StatusCode, Json<ProductSheet>), AppError> {
    let actor = approved_cooperative(&state, &current).await?;
    let (name, description, origin) = clean_fields(&req.name, &req.description, &req.origin)?;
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

    // Adding the same content again restores an archived sheet instead of hiding it.
    if res.rows_affected() == 0 {
        sqlx::query(
            "UPDATE product_sheets SET archived_at = NULL, updated_at = now() \
             WHERE cooperative_address = $1 AND content_hash = $2 AND archived_at IS NOT NULL",
        )
        .bind(&actor.wallet_address)
        .bind(&hash)
        .execute(&state.pool)
        .await?;
    }

    let mut sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at \
         FROM product_sheets WHERE cooperative_address = $1 AND content_hash = $2",
    )
    .bind(&actor.wallet_address)
    .bind(&hash)
    .fetch_one(&state.pool)
    .await?;
    sheet.used = product_used(&state, &hash).await?;

    let status = if res.rows_affected() > 0 {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    Ok((status, Json(sheet)))
}

/// Public list of product sheets, optionally filtered by cooperative wallet.
/// Archived sheets are hidden by default (new carton creation); they stay
/// resolvable by hash for verification and history.
pub async fn list(
    State(state): State<AppState>,
    Query(query): Query<ProductListQuery>,
) -> Result<Json<ProductListResponse>, AppError> {
    let cooperative = match query.cooperative.as_deref().map(str::trim) {
        Some(v) if !v.is_empty() => Some(normalize_address(v)?),
        _ => None,
    };
    let include_archived = matches!(
        query.include_archived.as_deref().map(str::trim),
        Some("1") | Some("true") | Some("yes")
    );
    let mut rows = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at \
         FROM product_sheets \
         WHERE ($1::text IS NULL OR cooperative_address = $1) \
           AND ($2::bool OR archived_at IS NULL) \
         ORDER BY created_at DESC, id DESC",
    )
    .bind(&cooperative)
    .bind(include_archived)
    .fetch_all(&state.pool)
    .await?;
    for row in &mut rows {
        row.used = product_used(&state, &row.content_hash).await?;
    }
    Ok(Json(ProductListResponse { products: rows }))
}

/// Public product sheet lookup by hash. Archived sheets are still returned so
/// verification and history keep showing the product of old cartons.
pub async fn get(
    State(state): State<AppState>,
    Path(hash): Path<String>,
) -> Result<Json<ProductSheet>, AppError> {
    let normalized = normalize_hash(&hash)?;
    let mut sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at \
         FROM product_sheets WHERE content_hash = $1 ORDER BY id ASC LIMIT 1",
    )
    .bind(&normalized)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("product_not_found"))?;
    sheet.used = product_used(&state, &sheet.content_hash).await?;
    Ok(Json(sheet))
}

/// Edit a sheet of the connected cooperative.
/// - Unused sheet: updated in place (new content and new hash on the same row).
/// - Sheet already used by a carton: a new version row is created and the old
///   one is archived, so old cartons keep their sheet in verification/history.
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(hash_or_id): Path<String>,
    Json(req): Json<UpdateProductRequest>,
) -> Result<(StatusCode, Json<ProductSheet>), AppError> {
    let id = parse_id(&hash_or_id)?;
    let actor = approved_cooperative(&state, &current).await?;
    let (name, description, origin) = clean_fields(&req.name, &req.description, &req.origin)?;

    let sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at \
         FROM product_sheets WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("product_not_found"))?;
    if !sheet
        .cooperative_address
        .eq_ignore_ascii_case(&actor.wallet_address)
    {
        return Err(AppError::forbidden("product_not_owner"));
    }

    let new_hash = content_hash(&name, &description, &origin);
    if new_hash.eq_ignore_ascii_case(&sheet.content_hash) {
        let mut unchanged = sqlx::query_as::<_, ProductSheet>(
            "UPDATE product_sheets SET name = $2, description = $3, origin = $4, updated_at = now() \
             WHERE id = $1 RETURNING id, cooperative_address, name, description, origin, content_hash, \
             created_at, updated_at, archived_at",
        )
        .bind(id)
        .bind(&name)
        .bind(&description)
        .bind(&origin)
        .fetch_one(&state.pool)
        .await?;
        unchanged.used = product_used(&state, &unchanged.content_hash).await?;
        return Ok((StatusCode::OK, Json(unchanged)));
    }

    if carton_creation_pending(&state, &sheet.content_hash).await? {
        return Err(AppError::conflict("carton_creation_pending"));
    }

    // Another sheet of this cooperative already has that content.
    let duplicate: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM product_sheets \
         WHERE cooperative_address = $1 AND content_hash = $2 AND id <> $3",
    )
    .bind(&actor.wallet_address)
    .bind(&new_hash)
    .bind(id)
    .fetch_optional(&state.pool)
    .await?;
    if duplicate.is_some() {
        return Err(AppError::conflict("product_already_exists"));
    }

    let used = product_used(&state, &sheet.content_hash).await?;
    if !used {
        // No carton ever used this sheet: edit the row in place.
        let mut updated = sqlx::query_as::<_, ProductSheet>(
            "UPDATE product_sheets SET name = $2, description = $3, origin = $4, content_hash = $5, \
             archived_at = NULL, updated_at = now() \
             WHERE id = $1 RETURNING id, cooperative_address, name, description, origin, content_hash, \
             created_at, updated_at, archived_at",
        )
        .bind(id)
        .bind(&name)
        .bind(&description)
        .bind(&origin)
        .bind(&new_hash)
        .fetch_one(&state.pool)
        .await
        .map_err(|e| {
            if crate::error::is_unique_violation(&e) {
                AppError::conflict("product_already_exists")
            } else {
                AppError::from(e)
            }
        })?;
        updated.used = false;
        return Ok((StatusCode::OK, Json(updated)));
    }

    // Used by a carton: keep the old version resolvable, archive it, add a new version.
    let inserted = sqlx::query_as::<_, ProductSheet>(
        "INSERT INTO product_sheets (cooperative_address, name, description, origin, content_hash) \
         VALUES ($1, $2, $3, $4, $5) RETURNING id, cooperative_address, name, description, origin, \
         created_at, updated_at, archived_at, content_hash",
    )
    .bind(&actor.wallet_address)
    .bind(&name)
    .bind(&description)
    .bind(&origin)
    .bind(&new_hash)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if crate::error::is_unique_violation(&e) {
            AppError::conflict("product_already_exists")
        } else {
            AppError::from(e)
        }
    })?;
    sqlx::query(
        "UPDATE product_sheets SET archived_at = COALESCE(archived_at, now()), updated_at = now() \
         WHERE id = $1",
    )
    .bind(id)
    .execute(&state.pool)
    .await?;
    let mut created = inserted;
    created.used = false;
    Ok((StatusCode::CREATED, Json(created)))
}

/// Real delete of a sheet, owner only. Refused while a carton uses the product
/// or while a carton creation is pending for it.
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(hash_or_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let id = parse_id(&hash_or_id)?;
    let actor = approved_cooperative(&state, &current).await?;
    let sheet = owned_sheet(&state, id, &actor.wallet_address).await?;

    if product_used(&state, &sheet.content_hash).await? {
        return Err(AppError::conflict("product_in_use"));
    }
    if carton_creation_pending(&state, &sheet.content_hash).await? {
        return Err(AppError::conflict("carton_creation_pending"));
    }
    sqlx::query("DELETE FROM product_sheets WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?;
    Ok(Json(serde_json::json!({ "deleted": true })))
}

/// Hide a used sheet from new carton creation. It stays resolvable by hash for
/// verification and history, and can be restored.
pub async fn archive(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(hash_or_id): Path<String>,
) -> Result<Json<ProductSheet>, AppError> {
    let id = parse_id(&hash_or_id)?;
    let actor = approved_cooperative(&state, &current).await?;
    owned_sheet(&state, id, &actor.wallet_address).await?;
    let mut sheet = sqlx::query_as::<_, ProductSheet>(
        "UPDATE product_sheets SET archived_at = COALESCE(archived_at, now()), updated_at = now() \
         WHERE id = $1 RETURNING id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await?;
    sheet.used = product_used(&state, &sheet.content_hash).await?;
    Ok(Json(sheet))
}

/// Make an archived sheet visible again for new carton creation.
pub async fn restore(
    State(state): State<AppState>,
    current: CurrentUser,
    Path(hash_or_id): Path<String>,
) -> Result<Json<ProductSheet>, AppError> {
    let id = parse_id(&hash_or_id)?;
    let actor = approved_cooperative(&state, &current).await?;
    owned_sheet(&state, id, &actor.wallet_address).await?;
    let mut sheet = sqlx::query_as::<_, ProductSheet>(
        "UPDATE product_sheets SET archived_at = NULL, updated_at = now() \
         WHERE id = $1 RETURNING id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await?;
    sheet.used = product_used(&state, &sheet.content_hash).await?;
    Ok(Json(sheet))
}

fn parse_id(raw: &str) -> Result<i64, AppError> {
    raw.trim()
        .parse::<i64>()
        .ok()
        .filter(|id| *id > 0)
        .ok_or_else(|| AppError::bad_request("invalid_product_id"))
}

async fn approved_cooperative(
    state: &AppState,
    current: &CurrentUser,
) -> Result<ActorRow, AppError> {
    let actor = actor_for_user(&state.pool, current.user.id)
        .await?
        .ok_or_else(|| AppError::forbidden("actor_required"))?;
    if actor.status != "approved" || actor.role != "cooperative" {
        return Err(AppError::forbidden("cooperative_only"));
    }
    Ok(actor)
}

async fn owned_sheet(state: &AppState, id: i64, wallet: &str) -> Result<ProductSheet, AppError> {
    let sheet = sqlx::query_as::<_, ProductSheet>(
        "SELECT id, cooperative_address, name, description, origin, content_hash, \
         created_at, updated_at, archived_at \
         FROM product_sheets WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::not_found("product_not_found"))?;
    if !sheet.cooperative_address.eq_ignore_ascii_case(wallet) {
        return Err(AppError::forbidden("product_not_owner"));
    }
    Ok(sheet)
}

async fn product_used(state: &AppState, hash: &str) -> Result<bool, AppError> {
    state
        .chain
        .product_used(hash.to_string())
        .await
        .map_err(|e| AppError::Internal(format!("chain error: {e}")))
}

pub async fn carton_creation_pending(state: &AppState, hash: &str) -> Result<bool, AppError> {
    let (pending,): (bool,) = sqlx::query_as(
        "SELECT EXISTS(SELECT 1 FROM pending_carton_creations \
         WHERE content_hash = $1 AND expires_at > now())",
    )
    .bind(hash.to_ascii_lowercase())
    .fetch_one(&state.pool)
    .await?;
    Ok(pending)
}
