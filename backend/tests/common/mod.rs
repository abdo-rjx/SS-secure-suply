#![allow(dead_code)]

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::Router;
use backend::app::build_router;
use backend::auth::google::GoogleVerifier;
use backend::chain::{
    history_topic, BoxFut, CartonInfo, ChainClient, ChainError, ChainLog, TxReceipt, UnitInfo,
};
use backend::config::Config;
use backend::state::AppState;
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

pub const TEST_KID: &str = "test-key";
pub const TEST_CLIENT_ID: &str = "test-client-id.apps.googleusercontent.com";
pub const TEST_ADMIN_EMAIL: &str = "admin@example.com";
pub const TEST_N: &str = "mMdXhEstkVNo-RoZVr57gkVqgzknUZu26JIldo1zanMyEiTrXQcrWNIULPcm0beDcOjRKsVTtHqRFs3PWoXBSN9LKDRxYZAR45MZOLkqKvdRNRkTAfJ0VKapfytEhujRCWk-k0xmpOEUPWQJwwFMZ_dq3XUuQLTehHp6U4oGUfPdF8yjeIdDJE070Yh4OOlHqzZBYXfaAd5hcRxLv1cxZ7Ch2176YxAs47yTeRLofj35Ij4mdNuwta5hZOmNQgKpQ6zeABhKf3XBDlZIDWurl6ibI4MzEIHRe3wtJbagn38fvgPm-N8uQ_4PHWu3NYZ-OjyO0DPWMXlGTi6Z0WvcxQ";

pub const CHAIN_ID: u64 = 31337;
pub const CONTRACT: &str = "0x1111111111111111111111111111111111111111";
pub const OWNER: &str = "0x2222222222222222222222222222222222222222";

pub fn tx_hash(n: u8) -> String {
    format!("0x{}", format!("{:02x}", n).repeat(32))
}

pub fn zero_code_hash() -> String {
    format!("0x{}", "00".repeat(32))
}

fn word_u256_hex(v: u64) -> String {
    format!("0x{:064x}", v)
}

fn address_word(addr: &str) -> [u8; 32] {
    let raw = addr.trim_start_matches("0x");
    let bytes = hex::decode(raw).expect("valid hex address");
    let mut w = [0u8; 32];
    w[12..32].copy_from_slice(&bytes);
    w
}

/// ABI payload of `setActor` / `removeActor`: address word + role word.
pub fn actor_payload(wallet: &str, role: u8) -> Vec<u8> {
    let mut out = Vec::with_capacity(64);
    out.extend_from_slice(&address_word(wallet));
    let mut r = [0u8; 32];
    r[31] = role;
    out.extend_from_slice(&r);
    out
}

/// Build a `ChainLog` carrying a `History` event.
#[allow(clippy::too_many_arguments)]
pub fn history_log(
    block_number: u64,
    tx_hash: &str,
    log_index: u64,
    action: &str,
    actor: &str,
    carton_id: u64,
    order_id: u64,
    code_hash: &str,
    payload: &[u8],
) -> ChainLog {
    let mut data = Vec::new();
    let mut action_word = [0u8; 32];
    action_word[..action.len()].copy_from_slice(action.as_bytes());
    data.extend_from_slice(&action_word);
    data.extend_from_slice(&address_word(actor));
    let mut ts = [0u8; 32];
    ts[24..].copy_from_slice(&1_700_000_000u64.to_be_bytes());
    data.extend_from_slice(&ts);
    let mut offset = [0u8; 32];
    offset[24..].copy_from_slice(&128u64.to_be_bytes());
    data.extend_from_slice(&offset);
    let mut len = [0u8; 32];
    len[24..].copy_from_slice(&(payload.len() as u64).to_be_bytes());
    data.extend_from_slice(&len);
    data.extend_from_slice(payload);
    let pad = (32 - (payload.len() % 32)) % 32;
    data.extend(std::iter::repeat_n(0u8, pad));

    ChainLog {
        address: CONTRACT.to_string(),
        topics: vec![
            history_topic(),
            word_u256_hex(carton_id),
            word_u256_hex(order_id),
            code_hash.to_ascii_lowercase(),
        ],
        data: format!("0x{}", hex::encode(&data)),
        block_number,
        tx_hash: tx_hash.to_ascii_lowercase(),
        log_index,
    }
}

#[derive(Default)]
pub struct MockData {
    pub chain_id: u64,
    pub owner: String,
    pub receipts: HashMap<String, TxReceipt>,
    pub logs: Vec<ChainLog>,
    pub latest_block: u64,
    pub units: HashMap<String, UnitInfo>,
    pub cartons: HashMap<u64, CartonInfo>,
}

/// In-memory chain used by the integration tests. No network call.
pub struct MockChain {
    data: Mutex<MockData>,
}

impl MockChain {
    pub fn new() -> Self {
        Self {
            data: Mutex::new(MockData {
                chain_id: CHAIN_ID,
                owner: OWNER.to_string(),
                ..Default::default()
            }),
        }
    }

    pub fn set_chain_id(&self, id: u64) {
        self.data.lock().unwrap().chain_id = id;
    }

    pub fn set_latest(&self, block: u64) {
        self.data.lock().unwrap().latest_block = block;
    }

    pub fn add_raw_tx(&self, tx_hash: &str, status: bool, from: &str, to: &str, logs: Vec<ChainLog>) {
        let receipt = TxReceipt {
            status,
            from: from.to_ascii_lowercase(),
            to: Some(to.to_ascii_lowercase()),
            block_number: 1,
            logs,
        };
        self.data
            .lock()
            .unwrap()
            .receipts
            .insert(tx_hash.to_ascii_lowercase(), receipt);
    }

    /// Receipt from the contract owner to the contract with a History event for
    /// `wallet` and `role` (1 cooperative, 2 transporter, 3 seller).
    pub fn add_actor_tx(&self, tx_hash: &str, action: &str, wallet: &str, role: u8) {
        let log = history_log(
            1,
            tx_hash,
            0,
            action,
            OWNER,
            0,
            0,
            &zero_code_hash(),
            &actor_payload(wallet, role),
        );
        self.add_raw_tx(tx_hash, true, OWNER, CONTRACT, vec![log]);
    }

    pub fn push_log(&self, log: ChainLog) {
        self.data.lock().unwrap().logs.push(log);
    }

    pub fn set_unit(&self, code_hash: &str, unit: UnitInfo) {
        self.data
            .lock()
            .unwrap()
            .units
            .insert(code_hash.to_ascii_lowercase(), unit);
    }

    pub fn set_carton(&self, carton: CartonInfo) {
        self.data.lock().unwrap().cartons.insert(carton.id, carton);
    }
}

impl ChainClient for MockChain {
    fn chain_id(&self) -> BoxFut<'_, Result<u64, ChainError>> {
        Box::pin(async move { Ok(self.data.lock().unwrap().chain_id) })
    }

    fn contract_owner(&self) -> BoxFut<'_, Result<String, ChainError>> {
        Box::pin(async move { Ok(self.data.lock().unwrap().owner.clone()) })
    }

    fn transaction_receipt(
        &self,
        tx_hash: String,
    ) -> BoxFut<'_, Result<Option<TxReceipt>, ChainError>> {
        Box::pin(async move {
            let key = tx_hash.to_ascii_lowercase();
            Ok(self.data.lock().unwrap().receipts.get(&key).cloned())
        })
    }

    fn latest_block(&self) -> BoxFut<'_, Result<u64, ChainError>> {
        Box::pin(async move { Ok(self.data.lock().unwrap().latest_block) })
    }

    fn history_logs(
        &self,
        from_block: u64,
        to_block: u64,
    ) -> BoxFut<'_, Result<Vec<ChainLog>, ChainError>> {
        Box::pin(async move {
            let d = self.data.lock().unwrap();
            let mut out: Vec<ChainLog> = d
                .logs
                .iter()
                .filter(|l| {
                    l.address.eq_ignore_ascii_case(CONTRACT)
                        && l.block_number >= from_block
                        && l.block_number <= to_block
                })
                .cloned()
                .collect();
            out.sort_by_key(|l| (l.block_number, l.log_index));
            Ok(out)
        })
    }

    fn unit_info(&self, code_hash: String) -> BoxFut<'_, Result<UnitInfo, ChainError>> {
        Box::pin(async move {
            let d = self.data.lock().unwrap();
            Ok(d.units
                .get(&code_hash.to_ascii_lowercase())
                .cloned()
                .unwrap_or_default())
        })
    }

    fn carton_info(&self, carton_id: u64) -> BoxFut<'_, Result<Option<CartonInfo>, ChainError>> {
        Box::pin(async move {
            let d = self.data.lock().unwrap();
            Ok(d.cartons.get(&carton_id).cloned())
        })
    }

    fn product_used(&self, product_hash: String) -> BoxFut<'_, Result<bool, ChainError>> {
        Box::pin(async move {
            let wanted = product_hash.to_ascii_lowercase();
            let d = self.data.lock().unwrap();
            Ok(d.cartons
                .values()
                .any(|c| c.product_hash.eq_ignore_ascii_case(&wanted)))
        })
    }
}

pub fn test_config() -> Config {
    Config {
        database_url: String::new(),
        google_client_id: TEST_CLIENT_ID.to_string(),
        google_jwks_url: "http://127.0.0.1:1/certs".to_string(),
        app_env: "test".to_string(),
        admin_email: TEST_ADMIN_EMAIL.to_string(),
        site_url: "http://localhost:5173".to_string(),
        chain_id: CHAIN_ID,
        // Plain HTTP in tests; production default is true.
        cookie_secure: false,
        rpc_url: "http://127.0.0.1:1".to_string(),
        contract_address: CONTRACT.to_string(),
        verify_sold_threshold: 3,
        verify_any_threshold: 20,
        verify_rate_limit: 30,
        auth_rate_limit: 1000,
        indexer_start_block: 0,
        indexer_poll_interval_ms: 100,
        indexer_batch_size: 500,
    }
}

pub fn state_with_config(pool: PgPool, chain: Arc<dyn ChainClient>, config: Config) -> AppState {
    let mut state = AppState::with_chain(pool, config, chain);
    // Rebuild the Google verifier with the static test key so no HTTP call is needed.
    let google = GoogleVerifier::new(
        TEST_CLIENT_ID.to_string(),
        "http://127.0.0.1:1/certs".to_string(),
    )
    .with_rsa_key(TEST_KID, TEST_N, "AQAB");
    state.google = Arc::new(google);
    state
}

pub fn app_with_config(pool: PgPool, chain: Arc<MockChain>, config: Config) -> Router {
    build_router(state_with_config(pool, chain, config))
}

pub fn app_with_chain(pool: PgPool, chain: Arc<MockChain>) -> Router {
    app_with_config(pool, chain, test_config())
}

#[derive(Clone)]
pub struct Auth {
    pub sid: String,
    pub csrf: String,
}

impl Auth {
    pub fn cookie_header(&self) -> String {
        format!("sid={}; csrf={}", self.sid, self.csrf)
    }
}

/// Create (or reuse) a user and a valid session directly in the database.
/// No Google token is needed. Returns the auth cookies and the user id.
pub async fn session_for(pool: &PgPool, sub: &str, email: &str) -> (Auth, Uuid) {
    use sha2::{Digest, Sha256};
    let email = email.to_lowercase();
    let existing: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM users WHERE google_sub = $1")
        .bind(sub)
        .fetch_optional(pool)
        .await
        .expect("query user");
    let user_id = match existing {
        Some((id,)) => id,
        None => {
            let (id,): (Uuid,) = sqlx::query_as(
                "INSERT INTO users (google_sub, email, name) VALUES ($1, $2, $3) RETURNING id",
            )
            .bind(sub)
            .bind(&email)
            .bind(sub)
            .fetch_one(pool)
            .await
            .expect("insert user");
            id
        }
    };
    let sid = format!("sid-{sub}");
    let csrf = format!("csrf-{sub}");
    let token_hash = Sha256::digest(sid.as_bytes()).to_vec();
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) \
         VALUES ($1, $2, $3, now() + interval '1 hour') \
         ON CONFLICT (token_hash) DO NOTHING",
    )
    .bind(&token_hash)
    .bind(user_id)
    .bind(&csrf)
    .execute(pool)
    .await
    .expect("insert session");
    (Auth { sid, csrf }, user_id)
}

/// Insert a non-rejected actor request for a user.
pub async fn insert_actor(
    pool: &PgPool,
    user_id: Uuid,
    role: &str,
    business_name: &str,
    wallet: &str,
    public_id: Option<&str>,
    status: &str,
) -> i64 {
    let (id,): (i64,) = sqlx::query_as(
        "INSERT INTO actor_requests (user_id, role, business_name, wallet_address, public_id, status) \
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(user_id)
    .bind(role)
    .bind(business_name)
    .bind(wallet.to_ascii_lowercase())
    .bind(public_id)
    .bind(status)
    .fetch_one(pool)
    .await
    .expect("insert actor");
    id
}

pub async fn send(app: &Router, req: Request<Body>) -> (StatusCode, HeaderMap, Value) {
    let res = app.clone().oneshot(req).await.expect("request should run");
    let status = res.status();
    let headers = res.headers().clone();
    let bytes = http_body_util::BodyExt::collect(res.into_body())
        .await
        .expect("body collect")
        .to_bytes();
    let json = if bytes.is_empty() {
        Value::Null
    } else {
        serde_json::from_slice(&bytes).unwrap_or(Value::Null)
    };
    (status, headers, json)
}

pub fn post_json(path: &str, body: &Value, auth: Option<&Auth>) -> Request<Body> {
    let mut b = Request::builder()
        .method("POST")
        .uri(path)
        .header("content-type", "application/json");
    if let Some(a) = auth {
        b = b
            .header("cookie", a.cookie_header())
            .header("x-csrf-token", &a.csrf);
    }
    b.body(Body::from(serde_json::to_vec(body).unwrap())).unwrap()
}

use tower::ServiceExt;
