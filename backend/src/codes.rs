use alloy_primitives::keccak256;

use crate::error::AppError;

pub const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
pub const CODE_LEN: usize = 26;

/// Encode 16 random bytes as 26 Crockford Base32 characters (big endian, padded).
pub fn encode_code(bytes: &[u8; 16]) -> String {
    let mut n = u128::from_be_bytes(*bytes);
    let mut out = [0u8; CODE_LEN];
    for i in (0..CODE_LEN).rev() {
        out[i] = ALPHABET[(n & 31) as usize];
        n >>= 5;
    }
    String::from_utf8(out.to_vec()).expect("Crockford alphabet is ASCII")
}

/// Normalize user input: ignore spaces and hyphens, upper case, map I/L to 1 and O to 0.
/// Returns the canonical 26-character code.
pub fn normalize_code(input: &str) -> Result<String, AppError> {
    let mut out = String::with_capacity(CODE_LEN);
    for ch in input.chars() {
        if ch == '-' || ch.is_whitespace() {
            continue;
        }
        let up = ch.to_ascii_uppercase();
        let mapped = match up {
            'I' | 'L' => '1',
            'O' => '0',
            c => c,
        };
        if !mapped.is_ascii() || !ALPHABET.contains(&(mapped as u8)) {
            return Err(AppError::bad_request("invalid_code"));
        }
        out.push(mapped);
    }
    if out.len() != CODE_LEN {
        return Err(AppError::bad_request("invalid_code"));
    }
    // 26 characters carry 130 bits; the first character holds only the top 3 bits
    // of the 128-bit value, so its 2 high bits must be zero (value 0..=7).
    if !matches!(out.as_bytes()[0], b'0'..=b'7') {
        return Err(AppError::bad_request("invalid_code"));
    }
    Ok(out)
}

/// keccak256 of the canonical ASCII code, as lowercase 0x bytes32 hex.
pub fn code_hash_hex(normalized: &str) -> String {
    format!("0x{}", hex::encode(keccak256(normalized.as_bytes()).as_slice()))
}

/// Generate one code and its hash. The code is returned to the caller only.
pub fn generate_code() -> Result<(String, String), AppError> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| AppError::Internal("random generator failed".into()))?;
    let code = encode_code(&bytes);
    let hash = code_hash_hex(&code);
    Ok((code, hash))
}

/// Generate `count` distinct codes. Codes and hashes are returned in matching order.
pub fn generate_codes(count: usize) -> Result<Vec<(String, String)>, AppError> {
    let mut out: Vec<(String, String)> = Vec::with_capacity(count);
    while out.len() < count {
        let (code, hash) = generate_code()?;
        if !out.iter().any(|(_, h)| *h == hash) {
            out.push((code, hash));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode_known_vector() {
        let bytes: [u8; 16] = [
            0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6, 0x07, 0x18, 0x29, 0x3a, 0x4b, 0x5c, 0x6d, 0x7e,
            0x8f, 0x90,
        ];
        assert_eq!(encode_code(&bytes), "51PB1X9SFP0WC2JEJBBHPQX3WG");
    }

    #[test]
    fn normalize_accepts_case_hyphens_and_confused_letters() {
        assert_eq!(
            normalize_code(" 51pb1x9s-fp0wc2jejbbhpqx3wg ").unwrap(),
            "51PB1X9SFP0WC2JEJBBHPQX3WG"
        );
        // I/L map to 1, O maps to 0.
        assert_eq!(
            normalize_code("51PB1X9SFPOWC2JEJBBHPQX3WG").unwrap(),
            "51PB1X9SFP0WC2JEJBBHPQX3WG"
        );
        assert!(normalize_code("51PB1X9SFP0WC2JEJBBHPQX3W").is_err());
        assert!(normalize_code("51PB1X9SFP0WC2JEJBBHPQX3WU").is_err());
        assert!(normalize_code("91PB1X9SFP0WC2JEJBBHPQX3WG").is_err());
    }

    #[test]
    fn generated_codes_are_unique_and_hash_matches() {
        let pairs = generate_codes(10).unwrap();
        assert_eq!(pairs.len(), 10);
        for (code, hash) in &pairs {
            assert_eq!(code.len(), CODE_LEN);
            assert_eq!(normalize_code(code).unwrap(), *code);
            assert_eq!(code_hash_hex(code), *hash);
        }
        for i in 0..pairs.len() {
            for j in (i + 1)..pairs.len() {
                assert_ne!(pairs[i].0, pairs[j].0);
                assert_ne!(pairs[i].1, pairs[j].1);
            }
        }
    }

    /// Shared test vector: the same file is read by contracts/test/HashVector.t.sol.
    #[test]
    fn shared_rust_solidity_hash_vector() {
        let raw = include_str!("../../contracts/test/vectors/code_hash_vector.json");
        let v: serde_json::Value = serde_json::from_str(raw).expect("valid vector JSON");
        let code = v["normalized_code"].as_str().expect("normalized_code");
        let expected = v["hash"].as_str().expect("hash");
        assert_eq!(code, "51PB1X9SFP0WC2JEJBBHPQX3WG");
        assert_eq!(code_hash_hex(code), expected);
        assert_eq!(
            expected,
            "0xcd8113e25d4e5babbe5f60177a78048b9de498a25c47d72e705b68bb9681fad6"
        );
    }
}
