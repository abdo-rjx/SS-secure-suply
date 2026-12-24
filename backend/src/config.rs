use std::env;

pub const DEFAULT_JWKS_URL: &str = "https://www.googleapis.com/oauth2/v3/certs";
pub const DEFAULT_SITE_URL: &str = "http://localhost:5173";
pub const DEFAULT_CHAIN_ID: u64 = 31337;
pub const DEFAULT_RPC_URL: &str = "http://127.0.0.1:8545";

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub google_client_id: String,
    pub google_jwks_url: String,
    pub admin_email: String,
    pub site_url: String,
    pub chain_id: u64,
    pub cookie_secure: bool,
    pub rpc_url: String,
    pub contract_address: String,
    pub verify_sold_threshold: i64,
    pub verify_any_threshold: i64,
    pub verify_rate_limit: u32,
    pub indexer_start_block: u64,
    pub indexer_poll_interval_ms: u64,
    pub indexer_batch_size: u64,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = required("DATABASE_URL")?;
        let google_client_id = required("GOOGLE_CLIENT_ID")?;
        let admin_email = required("ADMIN_EMAIL")?.to_lowercase();
        let google_jwks_url =
            env::var("GOOGLE_JWKS_URL").unwrap_or_else(|_| DEFAULT_JWKS_URL.to_string());
        let site_url = env::var("SITE_URL").unwrap_or_else(|_| DEFAULT_SITE_URL.to_string());
        let chain_id = match env::var("CHAIN_ID") {
            Ok(v) if !v.trim().is_empty() => v
                .trim()
                .parse::<u64>()
                .map_err(|_| "CHAIN_ID must be an unsigned integer".to_string())?,
            _ => DEFAULT_CHAIN_ID,
        };
        // Cookies are Secure by default. Set COOKIE_SECURE=false only for plain HTTP
        // development on a host other than localhost.
        let cookie_secure = match env::var("COOKIE_SECURE") {
            Ok(v) => !matches!(v.trim().to_lowercase().as_str(), "false" | "0" | "no"),
            Err(_) => true,
        };
        let rpc_url = match env::var("RPC_URL") {
            Ok(v) if !v.trim().is_empty() => v.trim().to_string(),
            _ => DEFAULT_RPC_URL.to_string(),
        };
        let contract_address = required("CONTRACT_ADDRESS")?.trim().to_ascii_lowercase();
        if contract_address.len() != 42
            || !contract_address.starts_with("0x")
            || !contract_address[2..].bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("CONTRACT_ADDRESS must be a 0x address".to_string());
        }
        let verify_sold_threshold = env_number("VERIFY_SOLD_THRESHOLD", 3, 1)?;
        let verify_any_threshold = env_number("VERIFY_ANY_THRESHOLD", 20, 1)?;
        let verify_rate_limit = env_number("VERIFY_RATE_LIMIT", 30, 1)? as u32;
        let indexer_start_block = env_number("INDEXER_START_BLOCK", 0, 0)? as u64;
        let indexer_poll_interval_ms = env_number("INDEXER_POLL_INTERVAL_MS", 2000, 1)? as u64;
        let indexer_batch_size = env_number("INDEXER_BATCH_SIZE", 500, 1)? as u64;
        Ok(Self {
            database_url,
            google_client_id,
            google_jwks_url,
            admin_email,
            site_url,
            chain_id,
            cookie_secure,
            rpc_url,
            contract_address,
            verify_sold_threshold,
            verify_any_threshold,
            verify_rate_limit,
            indexer_start_block,
            indexer_poll_interval_ms,
            indexer_batch_size,
        })
    }
}

fn required(name: &str) -> Result<String, String> {
    match env::var(name) {
        Ok(v) if !v.trim().is_empty() => Ok(v),
        _ => Err(format!("missing required environment variable {name}")),
    }
}

fn env_number(name: &str, default: i64, min: i64) -> Result<i64, String> {
    let value = match env::var(name) {
        Ok(v) if !v.trim().is_empty() => v
            .trim()
            .parse::<i64>()
            .map_err(|_| format!("{name} must be an integer"))?,
        _ => default,
    };
    if value < min {
        return Err(format!("{name} must be at least {min}"));
    }
    Ok(value)
}
