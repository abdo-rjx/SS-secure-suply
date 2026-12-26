use serde::Serialize;
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::codes::{code_hash_hex, normalize_code};
use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct PublicBusiness {
    pub public_id: Option<String>,
    pub role: String,
    pub business_name: String,
    pub wallet_address: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct HistoryView {
    pub action: String,
    pub actor: String,
    pub tx_hash: String,
    pub block_number: i64,
    pub log_index: i32,
    pub timestamp: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct VerifyResponse {
    /// ORIGINAL, SOLD, NOT_ACTIVATED, BLOCKED, CANCELLED or UNKNOWN.
    pub result: String,
    pub suspicious: bool,
    pub warning: bool,
    pub anti_copy_alert: bool,
    pub code_hash: String,
    pub carton_id: Option<String>,
    pub activated: Option<bool>,
    pub sold: Option<bool>,
    pub origin: Option<PublicBusiness>,
    pub holder: Option<PublicBusiness>,
    pub history: Vec<HistoryView>,
}

fn chain_err(e: crate::chain::ChainError) -> AppError {
    AppError::Internal(format!("chain error: {e}"))
}

async fn find_business(pool: &PgPool, wallet: &str) -> Result<Option<PublicBusiness>, AppError> {
    let row = sqlx::query_as::<_, (String, Option<String>, String, String)>(
        "SELECT role, public_id, business_name, wallet_address FROM actor_requests \
         WHERE lower(wallet_address) = lower($1) AND status <> 'rejected' \
         ORDER BY id ASC LIMIT 1",
    )
    .bind(wallet)
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|(role, public_id, business_name, wallet_address)| PublicBusiness {
        public_id,
        role,
        business_name,
        wallet_address,
    }))
}

/// Verify one unit code. The current state (unit, carton) is always read from the
/// contract, so a late indexer cannot change the result. History comes from the
/// indexed events.
pub async fn verify_code(
    state: &AppState,
    raw_code: &str,
    scan_id: Option<&str>,
) -> Result<VerifyResponse, AppError> {
    let code = normalize_code(raw_code)?;
    // Only a SHA-256 hash of the client scan id is stored. Even if a client sent
    // something derived from the unit code, the database never gets raw code.
    let scan_hash = match scan_id {
        Some(raw) => {
            let s = raw.trim();
            if s.is_empty() || s.len() > 100 || !s.chars().all(|c| c.is_ascii_graphic()) {
                return Err(AppError::bad_request("invalid_scan_id"));
            }
            Some(hex::encode(Sha256::digest(s.as_bytes())))
        }
        None => None,
    };
    let code_hash = code_hash_hex(&code);

    let unit = state
        .chain
        .unit_info(code_hash.clone())
        .await
        .map_err(chain_err)?;
    if !unit.exists {
        return Ok(VerifyResponse {
            result: "UNKNOWN".to_string(),
            suspicious: false,
            warning: false,
            anti_copy_alert: false,
            code_hash,
            carton_id: None,
            activated: None,
            sold: None,
            origin: None,
            holder: None,
            history: Vec::new(),
        });
    }

    let carton = state
        .chain
        .carton_info(unit.carton_id)
        .await
        .map_err(chain_err)?
        .ok_or_else(|| AppError::Internal("carton not found on chain for an existing unit".into()))?;

    // First match wins: CANCELLED, BLOCKED, NOT_ACTIVATED, SOLD, ORIGINAL.
    let result = if carton.state == 5 {
        "CANCELLED"
    } else if carton.state == 4 {
        "BLOCKED"
    } else if !carton.activated {
        "NOT_ACTIVATED"
    } else if unit.sold {
        "SOLD"
    } else {
        "ORIGINAL"
    };

    // A scan id hash is stored once per code. The same id (for example after a page
    // refresh) does not increment the verification count.
    let is_new_scan = match &scan_hash {
        Some(s) => {
            let res = sqlx::query(
                "INSERT INTO verification_scans (code_hash, scan_id) VALUES ($1, $2) \
                 ON CONFLICT (code_hash, scan_id) DO NOTHING",
            )
            .bind(&code_hash)
            .bind(s)
            .execute(&state.pool)
            .await?;
            res.rows_affected() > 0
        }
        None => true,
    };
    let count: i64 = if is_new_scan {
        let (count,): (i64,) = sqlx::query_as(
            "INSERT INTO unit_verifications (code_hash, count) VALUES ($1, 1) \
             ON CONFLICT (code_hash) DO UPDATE \
             SET count = unit_verifications.count + 1, last_verified_at = now() \
             RETURNING count",
        )
        .bind(&code_hash)
        .fetch_one(&state.pool)
        .await?;
        count
    } else {
        let row: Option<(i64,)> =
            sqlx::query_as("SELECT count FROM unit_verifications WHERE code_hash = $1")
                .bind(&code_hash)
                .fetch_optional(&state.pool)
                .await?;
        row.map(|(c,)| c).unwrap_or(0)
    };

    let sold_alert = unit.sold && count > state.config.verify_sold_threshold;
    let any_alert = count > state.config.verify_any_threshold;
    if sold_alert {
        sqlx::query(
            "INSERT INTO alerts (code_hash, carton_id, cooperative_address, kind) \
             VALUES ($1, $2, $3, 'sold_threshold') \
             ON CONFLICT (code_hash, kind) DO NOTHING",
        )
        .bind(&code_hash)
        .bind(carton.id as i64)
        .bind(&carton.origin)
        .execute(&state.pool)
        .await?;
    }
    if any_alert {
        sqlx::query(
            "INSERT INTO alerts (code_hash, carton_id, cooperative_address, kind) \
             VALUES ($1, $2, $3, 'any_threshold') \
             ON CONFLICT (code_hash, kind) DO NOTHING",
        )
        .bind(&code_hash)
        .bind(carton.id as i64)
        .bind(&carton.origin)
        .execute(&state.pool)
        .await?;
    }

    // Carton-level events (CARTON_CREATED, CARTON_OPENED, ...) carry carton_id and a
    // zero code_hash; unit-level events carry the unit code_hash (and the carton id).
    // Matching on carton_id alone would show the sale of a sibling unit in the history
    // of an unsold unit, so unit events are matched on the verified code_hash only.
    let zero_hash = format!("0x{}", "00".repeat(32));
    let history = sqlx::query_as::<_, HistoryView>(
        "SELECT action, actor, tx_hash, block_number, log_index, event_timestamp AS timestamp \
         FROM chain_events WHERE code_hash = $1 OR (carton_id = $2 AND code_hash = $3) \
         ORDER BY block_number ASC, log_index ASC",
    )
    .bind(&code_hash)
    .bind(carton.id.to_string())
    .bind(&zero_hash)
    .fetch_all(&state.pool)
    .await?;

    let origin = find_business(&state.pool, &carton.origin).await?;
    let holder = find_business(&state.pool, &carton.owner).await?;

    Ok(VerifyResponse {
        result: result.to_string(),
        suspicious: result == "NOT_ACTIVATED",
        warning: sold_alert || any_alert,
        anti_copy_alert: sold_alert || any_alert,
        code_hash,
        carton_id: Some(carton.id.to_string()),
        activated: Some(carton.activated),
        sold: Some(unit.sold),
        origin,
        holder,
        history,
    })
}
