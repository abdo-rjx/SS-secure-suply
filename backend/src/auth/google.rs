use std::collections::HashMap;
use std::sync::RwLock;

use jsonwebtoken::{decode, decode_header, Algorithm, DecodingKey, Validation};
use serde::Deserialize;

use crate::error::AppError;

const GOOGLE_ISSUERS: [&str; 2] = ["accounts.google.com", "https://accounts.google.com"];

#[derive(Debug, Clone)]
pub struct GoogleClaims {
    pub sub: String,
    pub email: String,
    pub name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawClaims {
    sub: Option<String>,
    email: Option<String>,
    email_verified: Option<bool>,
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct JwksResponse {
    keys: Vec<JwkEntry>,
}

#[derive(Debug, Deserialize)]
struct JwkEntry {
    kid: Option<String>,
    kty: Option<String>,
    n: Option<String>,
    e: Option<String>,
    #[serde(default)]
    alg: Option<String>,
    #[serde(default, rename = "use")]
    key_use: Option<String>,
}

pub struct GoogleVerifier {
    client_id: String,
    jwks_url: String,
    http: reqwest::Client,
    keys: RwLock<HashMap<String, (String, String)>>,
}

impl GoogleVerifier {
    pub fn new(client_id: String, jwks_url: String) -> Self {
        Self {
            client_id,
            jwks_url,
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(10))
                .build()
                .expect("failed to build HTTP client"),
            keys: RwLock::new(HashMap::new()),
        }
    }

    /// Test helper: preload one RSA public key (modulus and exponent, base64url).
    pub fn with_rsa_key(self, kid: &str, n: &str, e: &str) -> Self {
        self.keys
            .write()
            .expect("key cache poisoned")
            .insert(kid.to_string(), (n.to_string(), e.to_string()));
        self
    }

    async fn key_for(&self, kid: &str) -> Result<(String, String), AppError> {
        if let Some(found) = self
            .keys
            .read()
            .expect("key cache poisoned")
            .get(kid)
            .cloned()
        {
            return Ok(found);
        }
        self.refresh_jwks().await?;
        self.keys
            .read()
            .expect("key cache poisoned")
            .get(kid)
            .cloned()
            .ok_or_else(|| AppError::unauthorized("unknown_signing_key"))
    }

    async fn refresh_jwks(&self) -> Result<(), AppError> {
        let resp = self
            .http
            .get(&self.jwks_url)
            .send()
            .await
            .map_err(|_| AppError::unauthorized("google_keys_unavailable"))?;
        if !resp.status().is_success() {
            return Err(AppError::unauthorized("google_keys_unavailable"));
        }
        let body: JwksResponse = resp
            .json()
            .await
            .map_err(|_| AppError::unauthorized("google_keys_invalid"))?;
        let mut cache = self.keys.write().expect("key cache poisoned");
        for entry in body.keys {
            // Only RSA signing keys are valid for Google ID tokens.
            if entry.kty.as_deref() != Some("RSA") {
                continue;
            }
            let alg_ok = matches!(entry.alg.as_deref(), None | Some("RS256"));
            let use_ok = matches!(entry.key_use.as_deref(), None | Some("sig"));
            if !alg_ok || !use_ok {
                continue;
            }
            if let (Some(kid), Some(n), Some(e)) = (entry.kid, entry.n, entry.e) {
                cache.insert(kid, (n, e));
            }
        }
        Ok(())
    }

    pub async fn verify(&self, token: &str) -> Result<GoogleClaims, AppError> {
        let header = decode_header(token).map_err(|_| AppError::unauthorized("invalid_token"))?;
        if header.alg != Algorithm::RS256 {
            return Err(AppError::unauthorized("invalid_token_alg"));
        }
        let kid = header
            .kid
            .ok_or_else(|| AppError::unauthorized("invalid_token_kid"))?;
        let (n, e) = self.key_for(&kid).await?;
        let key = DecodingKey::from_rsa_components(&n, &e)
            .map_err(|_| AppError::unauthorized("invalid_signing_key"))?;

        let mut validation = Validation::new(Algorithm::RS256);
        validation.set_audience(&[self.client_id.as_str()]);
        validation.set_issuer(&GOOGLE_ISSUERS);
        validation.leeway = 30;
        validation.validate_exp = true;

        let data = decode::<RawClaims>(token, &key, &validation)
            .map_err(|_| AppError::unauthorized("invalid_token"))?;
        let claims = data.claims;

        let sub = claims
            .sub
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| AppError::unauthorized("invalid_token"))?;
        let email = claims
            .email
            .map(|e| e.trim().to_lowercase())
            .filter(|e| !e.is_empty())
            .ok_or_else(|| AppError::unauthorized("email_missing"))?;
        if claims.email_verified != Some(true) {
            return Err(AppError::unauthorized("email_not_verified"));
        }
        Ok(GoogleClaims {
            sub,
            email,
            name: claims.name.filter(|n| !n.trim().is_empty()),
        })
    }
}
