use std::env;

pub const DEFAULT_JWKS_URL: &str = "https://www.googleapis.com/oauth2/v3/certs";
pub const DEFAULT_SITE_URL: &str = "http://localhost:5173";
pub const DEFAULT_CHAIN_ID: u64 = 31337;

#[derive(Debug, Clone)]
pub struct Config {
    pub database_url: String,
    pub google_client_id: String,
    pub google_jwks_url: String,
    pub admin_email: String,
    pub site_url: String,
    pub chain_id: u64,
    pub cookie_secure: bool,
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
        Ok(Self {
            database_url,
            google_client_id,
            google_jwks_url,
            admin_email,
            site_url,
            chain_id,
            cookie_secure,
        })
    }
}

fn required(name: &str) -> Result<String, String> {
    match env::var(name) {
        Ok(v) if !v.trim().is_empty() => Ok(v),
        _ => Err(format!("missing required environment variable {name}")),
    }
}
