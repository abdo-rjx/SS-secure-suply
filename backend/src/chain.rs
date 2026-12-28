use std::future::Future;
use std::pin::Pin;

use alloy_primitives::{keccak256, U256};
use serde_json::{json, Value};

/// Boxed future used by the chain client trait (no extra dependency for async traits).
pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, thiserror::Error)]
pub enum ChainError {
    #[error("rpc error: {0}")]
    Rpc(String),
    #[error("decode error: {0}")]
    Decode(String),
}

#[derive(Debug, Clone)]
pub struct ChainLog {
    pub address: String,
    pub topics: Vec<String>,
    pub data: String,
    pub block_number: u64,
    pub tx_hash: String,
    pub log_index: u64,
}

#[derive(Debug, Clone)]
pub struct TxReceipt {
    pub status: bool,
    pub from: String,
    pub to: Option<String>,
    pub block_number: u64,
    pub logs: Vec<ChainLog>,
}

#[derive(Debug, Clone, Default)]
pub struct UnitInfo {
    pub carton_id: u64,
    pub owner: String,
    pub exists: bool,
    pub sold: bool,
    pub offered_to: String,
}

#[derive(Debug, Clone)]
pub struct CartonInfo {
    pub id: u64,
    pub product_hash: String,
    pub origin: String,
    pub owner: String,
    pub state: u8,
    pub activated: bool,
}

/// Decoded `History` event.
#[derive(Debug, Clone)]
pub struct HistoryEvent {
    pub block_number: u64,
    pub tx_hash: String,
    pub log_index: u64,
    pub carton_id: String,
    pub order_id: String,
    pub code_hash: String,
    pub action: String,
    pub actor: String,
    pub timestamp: i64,
    pub data: String,
    pub payload: Vec<u8>,
}

pub fn selector(signature: &str) -> String {
    let hash = keccak256(signature.as_bytes());
    hex::encode(&hash.as_slice()[..4])
}

pub fn history_topic() -> String {
    format!(
        "0x{}",
        hex::encode(keccak256(
            b"History(uint256,uint256,bytes32,bytes32,address,uint64,bytes)"
        ))
    )
}

fn hex_to_bytes(input: &str) -> Result<Vec<u8>, ChainError> {
    let t = input.trim();
    let raw = t
        .strip_prefix("0x")
        .or_else(|| t.strip_prefix("0X"))
        .unwrap_or(t);
    hex::decode(raw).map_err(|_| ChainError::Decode("invalid hex data".into()))
}

fn parse_quantity(value: &Value) -> Result<u64, ChainError> {
    let s = value
        .as_str()
        .ok_or_else(|| ChainError::Decode("quantity is not a string".into()))?;
    let raw = s.strip_prefix("0x").unwrap_or(s);
    u64::from_str_radix(raw, 16).map_err(|_| ChainError::Decode(format!("bad quantity {s}")))
}

fn words(data_hex: &str) -> Result<Vec<Vec<u8>>, ChainError> {
    let bytes = hex_to_bytes(data_hex)?;
    if bytes.len() % 32 != 0 {
        return Err(ChainError::Decode(
            "data length is not a multiple of 32 bytes".into(),
        ));
    }
    Ok(bytes.chunks(32).map(|c| c.to_vec()).collect())
}

fn word_address(w: &[u8]) -> String {
    format!("0x{}", hex::encode(&w[12..32]))
}

fn word_u64(w: &[u8]) -> u64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&w[24..32]);
    u64::from_be_bytes(b)
}

fn word_bool(w: &[u8]) -> bool {
    w.iter().any(|b| *b != 0)
}

fn topic_u256(topic: &str) -> Option<String> {
    let bytes = hex_to_bytes(topic).ok()?;
    if bytes.len() != 32 {
        return None;
    }
    Some(U256::from_be_slice(&bytes).to_string())
}

impl HistoryEvent {
    pub fn decode(log: &ChainLog) -> Option<Self> {
        if log.topics.len() < 4 {
            return None;
        }
        if log.topics[0].to_ascii_lowercase() != history_topic() {
            return None;
        }
        let carton_id = topic_u256(&log.topics[1])?;
        let order_id = topic_u256(&log.topics[2])?;
        let code_hash_bytes = hex_to_bytes(&log.topics[3]).ok()?;
        if code_hash_bytes.len() != 32 {
            return None;
        }
        let code_hash = format!("0x{}", hex::encode(&code_hash_bytes));

        let head = words(&log.data).ok()?;
        if head.len() < 4 {
            return None;
        }
        let action_bytes = &head[0];
        let action_end = action_bytes
            .iter()
            .position(|b| *b == 0)
            .unwrap_or(action_bytes.len());
        let action = String::from_utf8(action_bytes[..action_end].to_vec()).ok()?;
        let actor = word_address(&head[1]);
        let timestamp = word_u64(&head[2]) as i64;
        let offset = word_u64(&head[3]) as usize;

        let all = hex_to_bytes(&log.data).ok()?;
        if offset + 32 > all.len() {
            return None;
        }
        let len = word_u64(&all[offset..offset + 32]) as usize;
        if offset + 32 + len > all.len() {
            return None;
        }
        let payload = all[offset + 32..offset + 32 + len].to_vec();
        let data = format!("0x{}", hex::encode(&payload));

        Some(Self {
            block_number: log.block_number,
            tx_hash: log.tx_hash.to_ascii_lowercase(),
            log_index: log.log_index,
            carton_id,
            order_id,
            code_hash,
            action,
            actor,
            timestamp,
            data,
            payload,
        })
    }
}

/// Address from the first 32-byte word of an ABI payload.
pub fn payload_address(word: &[u8]) -> Option<String> {
    if word.len() != 32 {
        return None;
    }
    Some(word_address(word))
}

/// Low byte of a role word from an ABI payload.
pub fn payload_role(word: &[u8]) -> Option<u8> {
    if word.len() != 32 {
        return None;
    }
    if word[..31].iter().any(|b| *b != 0) {
        return None;
    }
    Some(word[31])
}

pub trait ChainClient: Send + Sync {
    fn chain_id(&self) -> BoxFut<'_, Result<u64, ChainError>>;
    fn contract_owner(&self) -> BoxFut<'_, Result<String, ChainError>>;
    fn transaction_receipt(
        &self,
        tx_hash: String,
    ) -> BoxFut<'_, Result<Option<TxReceipt>, ChainError>>;
    fn latest_block(&self) -> BoxFut<'_, Result<u64, ChainError>>;
    fn history_logs(&self, from_block: u64, to_block: u64) -> BoxFut<'_, Result<Vec<ChainLog>, ChainError>>;
    fn unit_info(&self, code_hash: String) -> BoxFut<'_, Result<UnitInfo, ChainError>>;
    fn carton_info(&self, carton_id: u64) -> BoxFut<'_, Result<Option<CartonInfo>, ChainError>>;
    /// True when at least one carton on chain references this product hash.
    fn product_used(&self, product_hash: String) -> BoxFut<'_, Result<bool, ChainError>>;
}

/// JSON-RPC client over HTTP using the project's existing `reqwest`.
#[derive(Clone)]
pub struct RpcChain {
    url: String,
    contract: String,
    http: reqwest::Client,
}

impl RpcChain {
    pub fn new(url: &str, contract: &str) -> Self {
        Self {
            url: url.to_string(),
            contract: contract.to_ascii_lowercase(),
            http: reqwest::Client::new(),
        }
    }

    async fn rpc(&self, method: &str, params: Value) -> Result<Value, ChainError> {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let res = self
            .http
            .post(&self.url)
            .json(&body)
            .send()
            .await
            .map_err(|e| ChainError::Rpc(e.to_string()))?;
        let status = res.status();
        let text = res.text().await.map_err(|e| ChainError::Rpc(e.to_string()))?;
        if !status.is_success() {
            return Err(ChainError::Rpc(format!("HTTP {status}")));
        }
        let value: Value =
            serde_json::from_str(&text).map_err(|e| ChainError::Rpc(e.to_string()))?;
        if let Some(err) = value.get("error") {
            return Err(ChainError::Rpc(err.to_string()));
        }
        value
            .get("result")
            .cloned()
            .ok_or_else(|| ChainError::Rpc("missing result".into()))
    }

    async fn eth_call(&self, data: &str) -> Result<String, ChainError> {
        let res = self
            .rpc(
                "eth_call",
                json!([{ "to": self.contract, "data": data }, "latest"]),
            )
            .await?;
        res.as_str()
            .map(|s| s.to_string())
            .ok_or_else(|| ChainError::Decode("eth_call result is not a string".into()))
    }

    fn parse_log(&self, l: &Value) -> ChainLog {
        let address = l["address"]
            .as_str()
            .unwrap_or("")
            .to_ascii_lowercase();
        let topics = l["topics"]
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.as_str())
                    .map(|s| s.to_ascii_lowercase())
                    .collect()
            })
            .unwrap_or_default();
        let data = l["data"]
            .as_str()
            .unwrap_or("0x")
            .to_ascii_lowercase();
        let block_number = parse_quantity(&l["blockNumber"]).unwrap_or(0);
        let log_index = parse_quantity(&l["logIndex"]).unwrap_or(0);
        let tx_hash = l["transactionHash"]
            .as_str()
            .unwrap_or("")
            .to_ascii_lowercase();
        ChainLog {
            address,
            topics,
            data,
            block_number,
            tx_hash,
            log_index,
        }
    }
}

impl ChainClient for RpcChain {
    fn chain_id(&self) -> BoxFut<'_, Result<u64, ChainError>> {
        Box::pin(async move {
            let res = self.rpc("eth_chainId", json!([])).await?;
            parse_quantity(&res)
        })
    }

    fn contract_owner(&self) -> BoxFut<'_, Result<String, ChainError>> {
        Box::pin(async move {
            let data = format!("0x{}", selector("owner()"));
            let res = self.eth_call(&data).await?;
            let w = words(&res)?;
            if w.is_empty() {
                return Err(ChainError::Decode("owner() returned no data".into()));
            }
            Ok(word_address(&w[0]))
        })
    }

    fn transaction_receipt(
        &self,
        tx_hash: String,
    ) -> BoxFut<'_, Result<Option<TxReceipt>, ChainError>> {
        Box::pin(async move {
            let res = self
                .rpc("eth_getTransactionReceipt", json!([tx_hash]))
                .await?;
            if res.is_null() {
                return Ok(None);
            }
            let status = parse_quantity(&res["status"]).unwrap_or(0) == 1;
            let from = res["from"].as_str().unwrap_or("").to_ascii_lowercase();
            let to = res["to"].as_str().map(|s| s.to_ascii_lowercase());
            let block_number = parse_quantity(&res["blockNumber"]).unwrap_or(0);
            let logs = res["logs"]
                .as_array()
                .map(|arr| arr.iter().map(|l| self.parse_log(l)).collect())
                .unwrap_or_default();
            Ok(Some(TxReceipt {
                status,
                from,
                to,
                block_number,
                logs,
            }))
        })
    }

    fn latest_block(&self) -> BoxFut<'_, Result<u64, ChainError>> {
        Box::pin(async move {
            let res = self.rpc("eth_blockNumber", json!([])).await?;
            parse_quantity(&res)
        })
    }

    fn history_logs(
        &self,
        from_block: u64,
        to_block: u64,
    ) -> BoxFut<'_, Result<Vec<ChainLog>, ChainError>> {
        Box::pin(async move {
            let filter = json!([{
                "address": self.contract,
                "fromBlock": format!("0x{from_block:x}"),
                "toBlock": format!("0x{to_block:x}"),
                "topics": [history_topic()],
            }]);
            let res = self.rpc("eth_getLogs", filter).await?;
            let arr = res
                .as_array()
                .ok_or_else(|| ChainError::Decode("eth_getLogs result is not an array".into()))?;
            let mut out = Vec::new();
            for l in arr {
                if l["removed"].as_bool() == Some(true) {
                    continue;
                }
                let log = self.parse_log(l);
                if log.address != self.contract {
                    continue;
                }
                out.push(log);
            }
            Ok(out)
        })
    }

    fn unit_info(&self, code_hash: String) -> BoxFut<'_, Result<UnitInfo, ChainError>> {
        Box::pin(async move {
            let raw = code_hash
                .strip_prefix("0x")
                .or_else(|| code_hash.strip_prefix("0X"))
                .unwrap_or(&code_hash)
                .to_ascii_lowercase();
            let data = format!("0x{}{:0>64}", selector("units(bytes32)"), raw);
            let res = self.eth_call(&data).await?;
            if res == "0x" || res.is_empty() {
                return Ok(UnitInfo::default());
            }
            let w = words(&res)?;
            if w.len() < 5 {
                return Err(ChainError::Decode("units() returned too few words".into()));
            }
            Ok(UnitInfo {
                carton_id: word_u64(&w[0]),
                owner: word_address(&w[1]),
                exists: word_bool(&w[2]),
                sold: word_bool(&w[3]),
                offered_to: word_address(&w[4]),
            })
        })
    }

    fn carton_info(&self, carton_id: u64) -> BoxFut<'_, Result<Option<CartonInfo>, ChainError>> {
        Box::pin(async move {
            let data = format!("0x{}{:064x}", selector("cartons(uint256)"), carton_id);
            let res = self.eth_call(&data).await?;
            if res == "0x" || res.is_empty() {
                return Ok(None);
            }
            let w = words(&res)?;
            if w.len() < 6 {
                return Err(ChainError::Decode("cartons() returned too few words".into()));
            }
            let id = word_u64(&w[0]);
            if id == 0 {
                return Ok(None);
            }
            Ok(Some(CartonInfo {
                id,
                product_hash: format!("0x{}", hex::encode(&w[1])),
                origin: word_address(&w[2]),
                owner: word_address(&w[3]),
                state: word_u64(&w[4]) as u8,
                activated: word_bool(&w[5]),
            }))
        })
    }

    fn product_used(&self, product_hash: String) -> BoxFut<'_, Result<bool, ChainError>> {
        Box::pin(async move {
            let wanted = product_hash.trim().to_ascii_lowercase();
            let wanted = if wanted.starts_with("0x") {
                wanted
            } else {
                format!("0x{wanted}")
            };
            let res = self.eth_call(&format!("0x{}", selector("cartonCount()"))).await?;
            let count = if res == "0x" || res.is_empty() {
                0
            } else {
                let w = words(&res)?;
                if w.is_empty() {
                    0
                } else {
                    word_u64(&w[0])
                }
            };
            for id in 1..=count {
                let data = format!("0x{}{:064x}", selector("cartons(uint256)"), id);
                let raw = self.eth_call(&data).await?;
                if raw == "0x" || raw.is_empty() {
                    continue;
                }
                let w = words(&raw)?;
                if w.len() < 2 {
                    continue;
                }
                let hash = format!("0x{}", hex::encode(&w[1]));
                if hash.eq_ignore_ascii_case(&wanted) {
                    return Ok(true);
                }
            }
            Ok(false)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex_word_u64(v: u64) -> String {
        format!("{:064x}", v)
    }

    #[test]
    fn decodes_history_event_from_log() {
        let topic = history_topic();
        let payload = vec![0xAAu8; 64];
        let mut data = Vec::new();
        // action bytes32 "ACTOR_SET"
        let mut action = [0u8; 32];
        action[..9].copy_from_slice(b"ACTOR_SET");
        data.extend_from_slice(&action);
        // actor address
        let mut actor = [0u8; 32];
        actor[12..].copy_from_slice(&[0x11u8; 20]);
        data.extend_from_slice(&actor);
        // timestamp
        let mut ts = [0u8; 32];
        ts[24..].copy_from_slice(&1234u64.to_be_bytes());
        data.extend_from_slice(&ts);
        // offset = 128
        let mut offset = [0u8; 32];
        offset[24..].copy_from_slice(&128u64.to_be_bytes());
        data.extend_from_slice(&offset);
        // length
        let mut len = [0u8; 32];
        len[24..].copy_from_slice(&64u64.to_be_bytes());
        data.extend_from_slice(&len);
        data.extend_from_slice(&payload);

        let log = ChainLog {
            address: "0xabc".into(),
            topics: vec![
                topic,
                format!("0x{}", hex_word_u64(7)),
                format!("0x{}", hex_word_u64(0)),
                format!("0x{}", format!("{:064x}", 9u64)),
            ],
            data: format!("0x{}", hex::encode(&data)),
            block_number: 5,
            tx_hash: "0xDEAD".into(),
            log_index: 2,
        };
        let ev = HistoryEvent::decode(&log).expect("decode");
        assert_eq!(ev.action, "ACTOR_SET");
        assert_eq!(ev.actor, format!("0x{}", "11".repeat(20)));
        assert_eq!(ev.timestamp, 1234);
        assert_eq!(ev.carton_id, "7");
        assert_eq!(ev.order_id, "0");
        assert_eq!(ev.code_hash, format!("0x{:064x}", 9));
        assert_eq!(ev.payload, payload);
        assert_eq!(ev.tx_hash, "0xdead");
        assert_eq!(ev.log_index, 2);
        assert_eq!(ev.block_number, 5);
    }

    #[test]
    fn selector_matches_known_values() {
        assert_eq!(selector("owner()"), "8da5cb5b");
        assert_eq!(selector("units(bytes32)"), "feae7dc3");
        assert_eq!(selector("cartons(uint256)"), "80a490fc");
    }

    #[test]
    fn payload_role_reads_low_byte() {
        let mut w = [0u8; 32];
        w[31] = 2;
        assert_eq!(payload_role(&w), Some(2));
        w[0] = 1;
        assert_eq!(payload_role(&w), None);
    }
}
