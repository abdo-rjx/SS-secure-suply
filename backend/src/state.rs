use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use sqlx::PgPool;

use crate::auth::google::GoogleVerifier;
use crate::chain::{ChainClient, RpcChain};
use crate::config::Config;
use crate::error::AppError;

/// Fixed-window in-memory rate limiter (60 second window).
pub struct RateLimiter {
    inner: Mutex<HashMap<String, (Instant, u32)>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(HashMap::new()),
        }
    }

    pub fn check(&self, key: &str, limit: u32) -> Result<(), AppError> {
        let mut map = self.inner.lock().expect("rate limiter lock");
        let now = Instant::now();
        let entry = map.entry(key.to_string()).or_insert((now, 0));
        if now.duration_since(entry.0) >= Duration::from_secs(60) {
            *entry = (now, 0);
        }
        if entry.1 >= limit {
            return Err(AppError::TooManyRequests("rate_limited".into()));
        }
        entry.1 += 1;
        Ok(())
    }
}

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub google: Arc<GoogleVerifier>,
    pub chain: Arc<dyn ChainClient>,
    pub rate_limiter: Arc<RateLimiter>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config) -> Self {
        let chain = Arc::new(RpcChain::new(&config.rpc_url, &config.contract_address));
        Self::with_chain(pool, config, chain)
    }

    pub fn with_chain(pool: PgPool, config: Config, chain: Arc<dyn ChainClient>) -> Self {
        let google = GoogleVerifier::new(
            config.google_client_id.clone(),
            config.google_jwks_url.clone(),
        );
        Self {
            pool,
            config: Arc::new(config),
            google: Arc::new(google),
            chain,
            rate_limiter: Arc::new(RateLimiter::new()),
        }
    }
}
