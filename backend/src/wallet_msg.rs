use std::str::FromStr;

use alloy_primitives::{Address, Signature};
use chrono::{DateTime, SecondsFormat, Utc};

use crate::config::Config;
use crate::error::AppError;

/// Parse an Ethereum address and return it as lowercase 0x-prefixed hex.
pub fn normalize_address(input: &str) -> Result<String, AppError> {
    let trimmed = input.trim();
    if trimmed.len() != 42 || !trimmed.starts_with("0x") && !trimmed.starts_with("0X") {
        return Err(AppError::bad_request("invalid_address"));
    }
    let addr =
        Address::from_str(trimmed).map_err(|_| AppError::bad_request("invalid_address"))?;
    if addr == Address::ZERO {
        return Err(AppError::bad_request("invalid_address"));
    }
    Ok(format!("0x{}", hex::encode(addr.as_slice())))
}

fn site_domain(config: &Config) -> Result<String, AppError> {
    let url = reqwest::Url::parse(&config.site_url)
        .map_err(|_| AppError::Internal("SITE_URL is invalid".into()))?;
    let host = url
        .host_str()
        .ok_or_else(|| AppError::Internal("SITE_URL has no host".into()))?;
    match url.port() {
        Some(port) => Ok(format!("{host}:{port}")),
        None => Ok(host.to_string()),
    }
}

/// Build an EIP-4361 (Sign-In with Ethereum) message for wallet linking.
pub fn build_eip4361_message(
    config: &Config,
    address: &str,
    nonce: &str,
    issued_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
) -> Result<String, AppError> {
    let domain = site_domain(config)?;
    let uri = config.site_url.trim_end_matches('/');
    let addr = Address::from_str(address)
        .map_err(|_| AppError::Internal("stored address is invalid".into()))?;
    Ok(format!(
        "{domain} wants you to sign in with your Ethereum account:\n\
         {addr}\n\
         \n\
         Link this wallet to your account.\n\
         \n\
         URI: {uri}\n\
         Version: 1\n\
         Chain ID: {}\n\
         Nonce: {nonce}\n\
         Issued At: {}\n\
         Expiration Time: {}",
        config.chain_id,
        issued_at.to_rfc3339_opts(SecondsFormat::Secs, true),
        expires_at.to_rfc3339_opts(SecondsFormat::Secs, true),
    ))
}

/// Verify an EIP-191 personal_sign signature over `message` for `address`.
pub fn verify_personal_sign(address: &str, message: &str, signature: &str) -> Result<(), AppError> {
    let expected =
        Address::from_str(address).map_err(|_| AppError::bad_request("invalid_address"))?;
    let raw = signature.trim();
    let raw = raw.strip_prefix("0x").or_else(|| raw.strip_prefix("0X")).unwrap_or(raw);
    if raw.len() != 130 || !raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::bad_request("invalid_signature"));
    }
    let sig =
        Signature::from_str(raw).map_err(|_| AppError::bad_request("invalid_signature"))?;
    let recovered = sig
        .recover_address_from_msg(message)
        .map_err(|_| AppError::bad_request("invalid_signature"))?;
    if recovered != expected {
        return Err(AppError::bad_request("invalid_signature"));
    }
    Ok(())
}

/// Validate an on-chain transaction hash: 0x + 64 hex digits. Returns lowercase.
pub fn normalize_tx_hash(input: &str) -> Result<String, AppError> {
    let trimmed = input.trim();
    let raw = trimmed
        .strip_prefix("0x")
        .or_else(|| trimmed.strip_prefix("0X"))
        .ok_or_else(|| AppError::bad_request("invalid_tx_hash"))?;
    if raw.len() != 64 || !raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::bad_request("invalid_tx_hash"));
    }
    Ok(format!("0x{}", raw.to_lowercase()))
}
