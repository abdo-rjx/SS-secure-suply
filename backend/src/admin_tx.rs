use crate::chain::{payload_address, payload_role, HistoryEvent};
use crate::error::AppError;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdminAction {
    Approve,
    Suspend,
    Reactivate,
}

impl AdminAction {
    pub fn name(self) -> &'static str {
        match self {
            AdminAction::Approve => "approve",
            AdminAction::Suspend => "suspend",
            AdminAction::Reactivate => "reactivate",
        }
    }

    pub fn event_action(self) -> &'static str {
        match self {
            AdminAction::Approve | AdminAction::Reactivate => "ACTOR_SET",
            AdminAction::Suspend => "ACTOR_REMOVED",
        }
    }
}

pub fn role_number(role: &str) -> Option<u8> {
    match role {
        "cooperative" => Some(1),
        "transporter" => Some(2),
        "seller" => Some(3),
        _ => None,
    }
}

fn chain_err(e: crate::chain::ChainError) -> AppError {
    AppError::Internal(format!("chain error: {e}"))
}

fn norm(addr: &str) -> String {
    addr.trim().to_ascii_lowercase()
}

/// Check an admin transaction on chain before the database accepts it:
/// - the RPC is on the configured chain id;
/// - the transaction has a successful receipt;
/// - it was sent to the configured contract by the contract owner;
/// - it contains a History event with the expected action and the expected
///   wallet and role (ACTOR_SET for approve/reactivate, ACTOR_REMOVED for suspend).
pub async fn verify_admin_tx(
    state: &AppState,
    tx_hash: &str,
    action: AdminAction,
    wallet_address: &str,
    role: &str,
) -> Result<(), AppError> {
    let contract = norm(&state.config.contract_address);
    let chain_id = state.chain.chain_id().await.map_err(chain_err)?;
    if chain_id != state.config.chain_id {
        return Err(AppError::bad_request("chain_id_mismatch"));
    }

    let receipt = state
        .chain
        .transaction_receipt(tx_hash.to_string())
        .await
        .map_err(chain_err)?
        .ok_or_else(|| AppError::bad_request("tx_not_found"))?;
    if !receipt.status {
        return Err(AppError::bad_request("tx_failed"));
    }
    if norm(receipt.to.as_deref().unwrap_or("")) != contract {
        return Err(AppError::bad_request("tx_wrong_contract"));
    }
    let owner = norm(&state.chain.contract_owner().await.map_err(chain_err)?);
    if norm(&receipt.from) != owner {
        return Err(AppError::bad_request("tx_not_contract_owner"));
    }

    let expected_role = role_number(role)
        .ok_or_else(|| AppError::Internal(format!("unknown actor role {role}")))?;
    let expected_wallet = norm(wallet_address);
    let expected_event = action.event_action();

    for log in &receipt.logs {
        if norm(&log.address) != contract {
            continue;
        }
        let Some(ev) = HistoryEvent::decode(log) else {
            continue;
        };
        if ev.action != expected_event || ev.payload.len() != 64 {
            continue;
        }
        let Some(account) = payload_address(&ev.payload[0..32]) else {
            continue;
        };
        let Some(ev_role) = payload_role(&ev.payload[32..64]) else {
            continue;
        };
        if norm(&account) == expected_wallet && ev_role == expected_role {
            return Ok(());
        }
    }
    Err(AppError::bad_request("tx_mismatch"))
}
