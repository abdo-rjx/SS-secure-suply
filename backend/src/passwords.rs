use std::sync::OnceLock;

use argon2::password_hash::phc::PasswordHash;
use argon2::{Argon2, PasswordHasher, PasswordVerifier};

use crate::error::AppError;

pub const MIN_PASSWORD_CHARS: usize = 10;
pub const MAX_PASSWORD_BYTES: usize = 256;
pub const MAX_EMAIL_BYTES: usize = 254;
pub const MAX_USER_NAME_CHARS: usize = 120;

/// Argon2id (v19) with the crate's default parameters and a random salt.
/// Returns a PHC string starting with `$argon2id$`.
pub fn hash_password(password: &str) -> Result<String, AppError> {
    validate_password(password)?;
    let hash = Argon2::default()
        .hash_password(password.as_bytes())
        .map_err(|_| AppError::Internal("password hashing failed".into()))?;
    Ok(hash.to_string())
}

/// Check a password against a stored PHC string. Never panics or logs.
pub fn verify_password(password: &str, stored: &str) -> bool {
    if password.len() > MAX_PASSWORD_BYTES {
        return false;
    }
    match PasswordHash::new(stored) {
        Ok(parsed) => Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

/// Verify against a dummy hash so a missing account costs the same as a wrong
/// password (no timing hint about which emails exist).
pub fn dummy_verify(password: &str) {
    static DUMMY: OnceLock<String> = OnceLock::new();
    let hash = DUMMY.get_or_init(|| {
        Argon2::default()
            .hash_password(b"dummy-password-for-timing-only")
            .map(|h| h.to_string())
            .unwrap_or_default()
    });
    if !hash.is_empty() {
        let _ = verify_password(password, hash);
    }
}

pub fn validate_password(password: &str) -> Result<(), AppError> {
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(AppError::bad_request("invalid_password"));
    }
    if password.len() > MAX_PASSWORD_BYTES {
        return Err(AppError::bad_request("invalid_password"));
    }
    Ok(())
}

/// Trim, lowercase and validate an email address (basic shape, no regex crate).
pub fn normalize_email(input: &str) -> Result<String, AppError> {
    let email = input.trim().to_lowercase();
    if email.is_empty() || email.len() > MAX_EMAIL_BYTES || email.chars().any(char::is_whitespace) {
        return Err(AppError::bad_request("invalid_email"));
    }
    let mut parts = email.split('@');
    let local = parts.next().unwrap_or("");
    let domain = parts.next().unwrap_or("");
    if parts.next().is_some()
        || local.is_empty()
        || domain.is_empty()
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains("..")
    {
        return Err(AppError::bad_request("invalid_email"));
    }
    Ok(email)
}

/// Validate a user display name: trimmed, 1..=120 characters.
pub fn normalize_user_name(input: &str) -> Result<String, AppError> {
    let name = input.trim().to_string();
    if name.is_empty() || name.chars().count() > MAX_USER_NAME_CHARS {
        return Err(AppError::bad_request("invalid_user_name"));
    }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_is_argon2id_and_verifies() {
        let hash = hash_password("correct horse battery").expect("hash");
        assert!(hash.starts_with("$argon2id$"), "hash was {hash}");
        assert_ne!(hash, "correct horse battery");
        assert!(verify_password("correct horse battery", &hash));
        assert!(!verify_password("wrong horse battery", &hash));
        assert!(!verify_password("correct horse battery", "not-a-hash"));
    }

    #[test]
    fn same_password_gives_different_salts() {
        let a = hash_password("same-password-123").expect("a");
        let b = hash_password("same-password-123").expect("b");
        assert_ne!(a, b);
        assert!(verify_password("same-password-123", &a));
        assert!(verify_password("same-password-123", &b));
    }

    #[test]
    fn password_rules() {
        assert!(validate_password("1234567890").is_ok());
        assert_eq!(
            validate_password("123456789").unwrap_err().to_string(),
            "invalid_password"
        );
        assert!(validate_password(&"x".repeat(257)).is_err());
        assert!(hash_password("short").is_err());
    }

    #[test]
    fn email_and_name_rules() {
        assert_eq!(normalize_email("  A@Example.COM ").unwrap(), "a@example.com");
        for bad in ["", "no-at", "a@b", "a@b.", "@b.com", "a b@c.com", "a@b@c.com"] {
            assert!(normalize_email(bad).is_err(), "{bad} should be refused");
        }
        assert_eq!(normalize_user_name("  Salma  ").unwrap(), "Salma");
        assert!(normalize_user_name("   ").is_err());
        assert!(normalize_user_name(&"x".repeat(121)).is_err());
    }
}
