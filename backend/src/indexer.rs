use std::time::Duration;

use crate::chain::HistoryEvent;
use crate::error::AppError;
use crate::state::AppState;

fn chain_err(e: crate::chain::ChainError) -> AppError {
    AppError::Internal(format!("chain error: {e}"))
}

/// One indexer poll: read History logs from `last_block + 1` to the latest block and
/// store them. `UNIQUE (tx_hash, log_index)` makes inserts idempotent, and the
/// last indexed block is saved in the same transaction as the batch.
/// Returns the number of new event rows inserted.
pub async fn poll_once(state: &AppState) -> Result<usize, AppError> {
    let latest = state.chain.latest_block().await.map_err(chain_err)? as i64;
    let (last,): (i64,) =
        sqlx::query_as("SELECT last_block FROM indexer_state WHERE id = 1")
            .fetch_one(&state.pool)
            .await?;

    let start = if last < 0 {
        state.config.indexer_start_block as i64
    } else {
        last + 1
    };
    if latest < start {
        return Ok(0);
    }

    let batch = state.config.indexer_batch_size.max(1) as i64;
    let mut from = start;
    let mut inserted = 0usize;
    while from <= latest {
        let to = std::cmp::min(from + batch - 1, latest);
        let logs = state
            .chain
            .history_logs(from as u64, to as u64)
            .await
            .map_err(chain_err)?;

        let mut tx = state.pool.begin().await?;
        for log in &logs {
            let Some(ev) = HistoryEvent::decode(log) else {
                continue;
            };
            let res = sqlx::query(
                "INSERT INTO chain_events \
                 (block_number, tx_hash, log_index, carton_id, order_id, code_hash, action, actor, event_timestamp, data) \
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
                 ON CONFLICT (tx_hash, log_index) DO NOTHING",
            )
            .bind(ev.block_number as i64)
            .bind(&ev.tx_hash)
            .bind(ev.log_index as i64)
            .bind(&ev.carton_id)
            .bind(&ev.order_id)
            .bind(&ev.code_hash)
            .bind(&ev.action)
            .bind(&ev.actor)
            .bind(ev.timestamp)
            .bind(&ev.data)
            .execute(&mut *tx)
            .await?;
            inserted += res.rows_affected() as usize;
        }
        sqlx::query("UPDATE indexer_state SET last_block = $1 WHERE id = 1")
            .bind(to)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        from = to + 1;
    }
    Ok(inserted)
}

/// Background loop used by `main`. Errors are printed and retried on the next tick.
pub async fn run_loop(state: AppState) {
    let period = Duration::from_millis(state.config.indexer_poll_interval_ms.max(1));
    let mut tick = tokio::time::interval(period);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        tick.tick().await;
        if let Err(err) = poll_once(&state).await {
            eprintln!("indexer error: {err}");
        }
    }
}
