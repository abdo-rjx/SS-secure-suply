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
    pub app_env: String,
    pub admin_email: String,
    pub site_url: String,
    pub chain_id: u64,
    pub cookie_secure: bool,
    pub rpc_url: String,
    pub contract_address: String,
    pub verify_sold_threshold: i64,
    pub verify_any_threshold: i64,
    pub verify_rate_limit: u32,
    pub auth_rate_limit: u32,
    pub indexer_start_block: u64,
    pub indexer_poll_interval_ms: u64,
    pub indexer_batch_size: u64,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        let database_url = required("DATABASE_URL")?;
        // Google sign-in is optional. When empty, the Google route refuses logins
        // and the frontend hides the Google button.
        let google_client_id = env::var("GOOGLE_CLIENT_ID")
            .map(|v| v.trim().to_string())
            .unwrap_or_default();
        let admin_email = required("ADMIN_EMAIL")?.trim().to_lowercase();
        let app_env = resolve_app_env(env::var("APP_ENV").ok().as_deref());
        let google_jwks_url = resolve_jwks_url(env::var("GOOGLE_JWKS_URL").ok().as_deref());
        validate_jwks_url(&app_env, &google_jwks_url)?;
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
        let auth_rate_limit = env_number("AUTH_RATE_LIMIT", 10, 1)? as u32;
        let indexer_start_block = env_number("INDEXER_START_BLOCK", 0, 0)? as u64;
        let indexer_poll_interval_ms = env_number("INDEXER_POLL_INTERVAL_MS", 2000, 1)? as u64;
        let indexer_batch_size = env_number("INDEXER_BATCH_SIZE", 500, 1)? as u64;
        Ok(Self {
            database_url,
            google_client_id,
            google_jwks_url,
            app_env,
            admin_email,
            site_url,
            chain_id,
            cookie_secure,
            rpc_url,
            contract_address,
            verify_sold_threshold,
            verify_any_threshold,
            verify_rate_limit,
            auth_rate_limit,
            indexer_start_block,
            indexer_poll_interval_ms,
            indexer_batch_size,
        })
    }
}

/// Fail closed: an unset or empty APP_ENV is treated as production.
fn resolve_app_env(raw: Option<&str>) -> String {
    raw.map(|v| v.trim().to_lowercase())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "production".to_string())
}

/// An unset or empty GOOGLE_JWKS_URL uses the real Google certs URL.
fn resolve_jwks_url(raw: Option<&str>) -> String {
    raw.map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| DEFAULT_JWKS_URL.to_string())
}

/// Production mode must use the real Google JWKS URL.
/// Refusing a custom URL stops a local test JWKS from being accepted in production.
pub fn validate_jwks_url(app_env: &str, jwks_url: &str) -> Result<(), String> {
    if app_env.trim().eq_ignore_ascii_case("production") && jwks_url != DEFAULT_JWKS_URL {
        return Err(
            "GOOGLE_JWKS_URL must be the default Google JWKS URL in production mode (APP_ENV=production)"
                .to_string(),
        );
    }
    Ok(())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_refuses_custom_jwks_url() {
        let err = validate_jwks_url("production", "http://127.0.0.1:18082/.well-known/jwks.json")
            .expect_err("custom JWKS must be refused in production");
        assert!(err.contains("GOOGLE_JWKS_URL"));
        assert!(validate_jwks_url("Production", "https://evil.example/certs").is_err());
    }

    #[test]
    fn production_accepts_default_jwks_url() {
        assert!(validate_jwks_url("production", DEFAULT_JWKS_URL).is_ok());
    }

    #[test]
    fn development_accepts_test_jwks_url() {
        assert!(validate_jwks_url("development", "http://127.0.0.1:18082/.well-known/jwks.json").is_ok());
        assert!(validate_jwks_url("test", "http://127.0.0.1:1/certs").is_ok());
    }

    #[test]
    fn unset_or_empty_app_env_fails_closed_as_production() {
        assert_eq!(resolve_app_env(None), "production");
        assert_eq!(resolve_app_env(Some("")), "production");
        assert_eq!(resolve_app_env(Some("   ")), "production");
        assert_eq!(resolve_app_env(Some(" DEVELOPMENT ")), "development");

        // With APP_ENV unset, a local test JWKS URL must be refused.
        let env = resolve_app_env(None);
        let url = "http://127.0.0.1:18082/.well-known/jwks.json";
        assert!(validate_jwks_url(&env, url).is_err());
        // Unset or empty GOOGLE_JWKS_URL uses the real Google URL and is accepted.
        let default_url = resolve_jwks_url(None);
        assert_eq!(default_url, DEFAULT_JWKS_URL);
        assert_eq!(resolve_jwks_url(Some("")), DEFAULT_JWKS_URL);
        assert!(validate_jwks_url(&env, &default_url).is_ok());
    }
}
