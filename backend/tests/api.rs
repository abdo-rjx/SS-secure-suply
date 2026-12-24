use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::Router;
use backend::app::build_router;
use backend::config::Config;
use backend::state::AppState;
use k256::ecdsa::SigningKey;
use serde_json::{json, Value};
use sqlx::PgPool;
use tower::ServiceExt;

const TEST_KID: &str = "test-key";
const TEST_CLIENT_ID: &str = "test-client-id.apps.googleusercontent.com";
const TEST_ADMIN_EMAIL: &str = "admin@example.com";
const TEST_N: &str = "mMdXhEstkVNo-RoZVr57gkVqgzknUZu26JIldo1zanMyEiTrXQcrWNIULPcm0beDcOjRKsVTtHqRFs3PWoXBSN9LKDRxYZAR45MZOLkqKvdRNRkTAfJ0VKapfytEhujRCWk-k0xmpOEUPWQJwwFMZ_dq3XUuQLTehHp6U4oGUfPdF8yjeIdDJE070Yh4OOlHqzZBYXfaAd5hcRxLv1cxZ7Ch2176YxAs47yTeRLofj35Ij4mdNuwta5hZOmNQgKpQ6zeABhKf3XBDlZIDWurl6ibI4MzEIHRe3wtJbagn38fvgPm-N8uQ_4PHWu3NYZ-OjyO0DPWMXlGTi6Z0WvcxQ";

const TEST_RSA_PEM: &str = "-----BEGIN PRIVATE KEY-----
MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQCYx1eESy2RU2j5
GhlWvnuCRWqDOSdRm7bokiV2jXNqczISJOtdBytY0hQs9ybRt4Nw6NEqxVO0epEW
zc9ahcFI30soNHFhkBHjkxk4uSoq91E1GRMB8nRUpql/K0SG6NEJaT6TTGak4RQ9
ZAnDAUxn92rddS5AtN6EenpTigZR890XzKN4h0MkTTvRiHg46UerNkFhd9oB3mFx
HEu/VzFnsKHbXvpjECzjvJN5Euh+PfkiPiZ027C1rmFk6Y1CAqlDrN4AGEp/dcEO
VkgNa6uXqJsjgzMQgdF7fC0ltqCffx++A+b43y5D/g8da7c1hn46PI7QM9YxeUZO
LpnRa9zFAgMBAAECggEAAZWDh0geQ1T5kCegnqEf97RPi+fCTBrQtS2avNVvnmlu
WfjPBepmnSekdOjlGqSL9NY9IPPlz8e7jGB652XeoKpMBbExgcD0Jodmagulb8eb
rHDDnTAN27jUphBlR/7O+AmC0BUpNUluI8rPPRnc2HEcxwoJfjtB2V7JuOcD9MKN
66+vtmCpEiHnzlW+rgUP0pYKBg/IngupzgRU5VFfirQV3tbZh37MPSJaMAi/3bFq
vudZ9TUrTuSDeHDH9YlUoVgVcmqkMcs9T71raX5oyUg7BJQhbDqQD8Pu9jBDXb06
CRjhckOhnWZEFJElYQ+TWdD8RmMOi3NKzk+NUfbeWwKBgQDPpI0EsTqglG69RMb6
Qn38MPdI1XKqk7/DFkaKrTm0TKE4tCjbzkxnsJgS4FlZqlBhedVh+3st9X4pLVkC
WygGG/DWvR7cDiFR7ZXfCdobCgRA8yZG0PS5Iy3Tq10yfwi02ZNIq6Y2FTzJUATh
QxgQhCzPQSFPLrAgTEsr4JFPXwKBgQC8W9mPTsm8EgtZufJGeyGzNzyrRpU5SjkM
G93jHC+gHUXSq75c/cELfSOgqbPBhaV34+YWlTVd/pt0s8vrCokycR6gaM3gDnVc
HCTBlQ97MeXLGMKk6FbsJFEW758bnkLjVF2TgoDJE9zIaIlUFFsPMDB9rRZSEzxW
MTlHUWsaWwKBgFDBHlcE1lg9YhQZ+4i482ZxZLreyImujJXCxAyK8jY81zbGWl2i
DfUFqR8uQZGtuzUtvN8ufumQ4FADYuqXqSk3FKNvSeErXaoPTIpBuqFpc94OsoQ4
H/UgyWHY85X/8dLkC3PnzeyatdlVVZCGF4XU4dh47AtvjPACu/mEjP7hAoGAYIpb
Kd5h+2jsNGLf0EwP68El8UtN9H0cXB50TZEGv/QA84dfHF5a8T6EYjZYkZmkQ5yl
M3HqVnDG0LvOintt8lKUNfdBfdMrR7iNBkMWGjhq5Pud19PVqVa70Ruj2w30jnuR
MqeyxlzNzlH2AQgl29UBJYjvZcXCKRM1nl4WnP0CgYAEIrinblMI+W8jIqNRiuDg
G27iETBx7DXXzjIiWrcFJqlHyssB7J4j9s5xJ8R5lDyf17ts6U2bci9Tz/oDIfCR
fChKDxEtkv13b/s3b1nN0sWT+V8CmfKHcOQ6bG5nuSVzxWe8YH+JdkpGKhWDBggL
8eYtXWTTCQKtH0TPnpqZVQ==
-----END PRIVATE KEY-----";

const TX1: &str = "0x1111111111111111111111111111111111111111111111111111111111111111";
const TX2: &str = "0x2222222222222222222222222222222222222222222222222222222222222222";

fn test_state(pool: PgPool) -> AppState {
    let config = Config {
        database_url: String::new(),
        google_client_id: TEST_CLIENT_ID.to_string(),
        google_jwks_url: "http://127.0.0.1:1/certs".to_string(),
        admin_email: TEST_ADMIN_EMAIL.to_string(),
        site_url: "http://localhost:5173".to_string(),
        chain_id: 31337,
        // Plain HTTP in tests; production default is true.
        cookie_secure: false,
    };
    let state = AppState::new(pool, config);
    // Rebuild the Google verifier with the static test key so no HTTP call is needed.
    let google = backend::auth::google::GoogleVerifier::new(
        TEST_CLIENT_ID.to_string(),
        "http://127.0.0.1:1/certs".to_string(),
    )
    .with_rsa_key(TEST_KID, TEST_N, "AQAB");
    AppState {
        pool: state.pool,
        config: state.config,
        google: std::sync::Arc::new(google),
    }
}

fn test_app(pool: PgPool) -> Router {
    build_router(test_state(pool))
}

fn now_ts() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

fn google_token(sub: &str, email: &str, name: &str, email_verified: bool) -> String {
    google_token_with(sub, email, name, email_verified, TEST_CLIENT_ID, TEST_KID, now_ts() + 3600)
}

#[allow(clippy::too_many_arguments)]
fn google_token_with(
    sub: &str,
    email: &str,
    name: &str,
    email_verified: bool,
    aud: &str,
    kid: &str,
    exp: u64,
) -> String {
    use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(kid.to_string());
    let claims = json!({
        "iss": "https://accounts.google.com",
        "aud": aud,
        "sub": sub,
        "email": email,
        "email_verified": email_verified,
        "name": name,
        "iat": now_ts(),
        "exp": exp,
    });
    let key = EncodingKey::from_rsa_pem(TEST_RSA_PEM.as_bytes()).expect("test RSA key");
    encode(&header, &claims, &key).expect("sign test token")
}

#[derive(Clone)]
struct Auth {
    sid: String,
    csrf: String,
}

impl Auth {
    fn cookie_header(&self) -> String {
        format!("sid={}; csrf={}", self.sid, self.csrf)
    }
}

async fn send(app: &Router, req: Request<Body>) -> (StatusCode, HeaderMap, Value) {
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

fn get_req(path: &str, auth: Option<&Auth>) -> Request<Body> {
    let mut b = Request::builder().method("GET").uri(path);
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
    }
    b.body(Body::empty()).unwrap()
}

fn post_req(path: &str, body: &Value, auth: Option<&Auth>, csrf: Option<&str>) -> Request<Body> {
    let mut b = Request::builder()
        .method("POST")
        .uri(path)
        .header("content-type", "application/json");
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
    }
    if let Some(c) = csrf {
        b = b.header("x-csrf-token", c);
    }
    b.body(Body::from(serde_json::to_vec(body).unwrap())).unwrap()
}

fn parse_set_cookies(headers: &HeaderMap) -> Vec<String> {
    headers
        .get_all("set-cookie")
        .iter()
        .map(|v| v.to_str().unwrap().to_string())
        .collect()
}

async fn login(app: &Router, sub: &str, email: &str, name: &str) -> (Auth, Value) {
    let token = google_token(sub, email, name, true);
    let req = post_req("/api/auth/google", &json!({ "id_token": token }), None, None);
    let (status, headers, body) = send(app, req).await;
    assert_eq!(status, StatusCode::OK, "login failed: {body}");
    let cookies = parse_set_cookies(&headers);
    let mut sid = None;
    let mut csrf = None;
    for c in cookies {
        if let Some(rest) = c.strip_prefix("sid=") {
            sid = Some(rest.split(';').next().unwrap().to_string());
        }
        if let Some(rest) = c.strip_prefix("csrf=") {
            csrf = Some(rest.split(';').next().unwrap().to_string());
        }
    }
    let auth = Auth {
        sid: sid.expect("sid cookie"),
        csrf: csrf.expect("csrf cookie"),
    };
    assert_eq!(auth.csrf, body["csrf_token"].as_str().unwrap());
    (auth, body)
}

fn sign_with_key(key: &SigningKey, message: &str) -> String {
    use alloy_primitives::eip191_hash_message;
    let digest = eip191_hash_message(message.as_bytes());
    let (sig, recid) = key
        .sign_prehash_recoverable(digest.as_slice())
        .expect("sign");
    let mut bytes = sig.to_bytes().to_vec();
    bytes.push(recid.to_byte() + 27);
    format!("0x{}", hex::encode(bytes))
}

fn test_key(seed: u8) -> SigningKey {
    let mut bytes = [0u8; 32];
    bytes[31] = seed;
    bytes[0] = 0x01;
    SigningKey::from_slice(&bytes).expect("valid test key")
}

fn address_of(key: &SigningKey) -> String {
    let sig_hex = sign_with_key(key, "derive address");
    let raw = sig_hex.trim_start_matches("0x");
    let sig: alloy_primitives::Signature = raw.parse().expect("signature parse");
    let addr = sig.recover_address_from_msg("derive address").expect("recover");
    format!("0x{}", hex::encode(addr.as_slice()))
}

async fn link_wallet(app: &Router, auth: &Auth, key: &SigningKey) -> String {
    let address = address_of(key);
    let req = post_req(
        "/api/wallet/nonce",
        &json!({ "address": address }),
        Some(auth),
        Some(&auth.csrf),
    );
    let (status, _, body) = send(app, req).await;
    assert_eq!(status, StatusCode::OK, "nonce failed: {body}");
    let message = body["message"].as_str().unwrap().to_string();
    let signature = sign_with_key(key, &message);
    let req = post_req(
        "/api/wallet/verify",
        &json!({ "address": address, "signature": signature }),
        Some(auth),
        Some(&auth.csrf),
    );
    let (status, _, body) = send(app, req).await;
    assert_eq!(status, StatusCode::OK, "verify failed: {body}");
    address
}

async fn apply_actor(app: &Router, auth: &Auth, role: &str, business_name: &str) -> Value {
    let req = post_req(
        "/api/onboarding",
        &json!({ "role": role, "business_name": business_name }),
        Some(auth),
        Some(&auth.csrf),
    );
    let (status, _, body) = send(app, req).await;
    assert_eq!(status, StatusCode::CREATED, "onboarding failed: {body}");
    body
}

/// Create a pending actor: login, link wallet, apply. Returns (auth, address, actor json).
async fn pending_actor(
    app: &Router,
    sub: &str,
    email: &str,
    role: &str,
    name: &str,
    key: &SigningKey,
) -> (Auth, String, Value) {
    let (auth, _) = login(app, sub, email, name).await;
    let address = link_wallet(app, &auth, key).await;
    let actor = apply_actor(app, &auth, role, name).await;
    (auth, address, actor)
}

// ---------------------------------------------------------------------------
// Health + Google auth
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn health_ok(pool: PgPool) {
    let app = test_app(pool);
    let (status, _, body) = send(&app, get_req("/api/health", None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");
}

#[sqlx::test(migrations = "./migrations")]
async fn google_login_creates_user_and_sets_cookies(pool: PgPool) {
    let app = test_app(pool);
    let token = google_token("sub-1", "Alice@Example.com", "Alice", true);
    let req = post_req("/api/auth/google", &json!({ "id_token": token }), None, None);
    let (status, headers, body) = send(&app, req).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["user"]["email"], "alice@example.com");
    assert_eq!(body["user"]["name"], "Alice");
    assert_eq!(body["user"]["wallet_address"], Value::Null);
    assert_eq!(body["actor"], Value::Null);
    assert_eq!(body["is_admin"], false);
    assert!(body["csrf_token"].as_str().unwrap().len() == 64);

    let cookies = parse_set_cookies(&headers);
    let sid_cookie = cookies.iter().find(|c| c.starts_with("sid=")).unwrap();
    assert!(sid_cookie.contains("HttpOnly"));
    assert!(sid_cookie.contains("SameSite=Lax"));
    assert!(sid_cookie.contains("Path=/"));
    let csrf_cookie = cookies.iter().find(|c| c.starts_with("csrf=")).unwrap();
    assert!(!csrf_cookie.contains("HttpOnly"));
    assert!(csrf_cookie.contains("SameSite=Lax"));
}

#[sqlx::test(migrations = "./migrations")]
async fn google_login_sets_secure_cookie_in_production_mode(pool: PgPool) {
    let config = Config {
        database_url: String::new(),
        google_client_id: TEST_CLIENT_ID.to_string(),
        google_jwks_url: "http://127.0.0.1:1/certs".to_string(),
        admin_email: TEST_ADMIN_EMAIL.to_string(),
        site_url: "http://localhost:5173".to_string(),
        chain_id: 31337,
        cookie_secure: true,
    };
    let state = AppState::new(pool, config);
    let google = backend::auth::google::GoogleVerifier::new(
        TEST_CLIENT_ID.to_string(),
        "http://127.0.0.1:1/certs".to_string(),
    )
    .with_rsa_key(TEST_KID, TEST_N, "AQAB");
    let app = build_router(AppState {
        pool: state.pool,
        config: state.config,
        google: std::sync::Arc::new(google),
    });
    let token = google_token("sub-secure", "secure@example.com", "Secure", true);
    let (status, headers, _) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": token }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let cookies = parse_set_cookies(&headers);
    assert!(cookies.iter().any(|c| c.starts_with("sid=") && c.contains("Secure")));
    assert!(cookies.iter().any(|c| c.starts_with("csrf=") && c.contains("Secure")));
}

#[sqlx::test(migrations = "./migrations")]
async fn google_login_same_account_returns_same_user(pool: PgPool) {
    let app = test_app(pool);
    let (a1, body1) = login(&app, "sub-same", "same@example.com", "Same").await;
    let (a2, body2) = login(&app, "sub-same", "same@example.com", "Same New Name").await;
    assert_eq!(body1["user"]["id"], body2["user"]["id"]);
    assert_eq!(body2["user"]["name"], "Same New Name");
    assert_ne!(a1.sid, a2.sid);
    // First session still works.
    let (status, _, me) = send(&app, get_req("/api/auth/me", Some(&a1))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["user"]["id"], body1["user"]["id"]);
}

#[sqlx::test(migrations = "./migrations")]
async fn google_login_rejects_invalid_tokens(pool: PgPool) {
    let app = test_app(pool);

    // Wrong audience.
    let bad_aud = google_token_with("s", "x@example.com", "X", true, "other-client", TEST_KID, now_ts() + 3600);
    let (status, _, body) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": bad_aud }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");

    // Expired.
    let expired = google_token_with("s", "x@example.com", "X", true, TEST_CLIENT_ID, TEST_KID, now_ts() - 3600);
    let (status, _, _) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": expired }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Email not verified.
    let unverified = google_token("s", "x@example.com", "X", false);
    let (status, _, body) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": unverified }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["message"], "email_not_verified");

    // Unknown signing key.
    let unknown_kid = google_token_with("s", "x@example.com", "X", true, TEST_CLIENT_ID, "other-kid", now_ts() + 3600);
    let (status, _, _) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": unknown_kid }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Tampered token.
    let mut tampered = google_token("s", "x@example.com", "X", true);
    tampered.push('x');
    let (status, _, _) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": tampered }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Empty token.
    let (status, _, _) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": "" }), None, None),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[sqlx::test(migrations = "./migrations")]
async fn me_requires_session_and_logout_ends_it(pool: PgPool) {
    let app = test_app(pool);
    let (status, _, _) = send(&app, get_req("/api/auth/me", None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (auth, body) = login(&app, "sub-me", "me@example.com", "Me").await;
    let (status, _, me) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["user"]["id"], body["user"]["id"]);
    assert_eq!(me["csrf_token"], auth.csrf);

    // Logout without CSRF token is refused and keeps the session.
    let (status, _, _) = send(&app, post_req("/api/auth/logout", &json!({}), Some(&auth), None)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _, _) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(status, StatusCode::OK);

    let (status, headers, _) = send(
        &app,
        post_req("/api/auth/logout", &json!({}), Some(&auth), Some(&auth.csrf)),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let cookies = parse_set_cookies(&headers);
    assert!(cookies.iter().any(|c| c.starts_with("sid=;") && c.contains("Max-Age=0")));

    let (status, _, _) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

// ---------------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn csrf_required_for_state_changes(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = login(&app, "sub-csrf", "csrf@example.com", "Csrf").await;
    let body = json!({ "role": "cooperative", "business_name": "Coop" });

    // No CSRF header.
    let (status, _, res) = send(&app, post_req("/api/onboarding", &body, Some(&auth), None)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "csrf_failed");

    // Wrong CSRF header.
    let (status, _, _) = send(
        &app,
        post_req("/api/onboarding", &body, Some(&auth), Some("wrong-token")),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Correct CSRF header passes CSRF (fails later for missing wallet).
    let (status, _, res) = send(
        &app,
        post_req("/api/onboarding", &body, Some(&auth), Some(&auth.csrf)),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "wallet_not_linked");
}

// ---------------------------------------------------------------------------
// Wallet linking
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn wallet_nonce_builds_eip4361_message_and_checks_address(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = login(&app, "sub-wn", "wn@example.com", "Wn").await;
    let key = test_key(1);
    let address = address_of(&key);

    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": "not-an-address" }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_address");

    let (status, _, _res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": "0x0000000000000000000000000000000000000000" }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": address }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    let message = res["message"].as_str().unwrap();
    assert!(message.starts_with("localhost:5173 wants you to sign in with your Ethereum account:\n"));
    assert!(message.contains("URI: http://localhost:5173"));
    assert!(message.contains("Version: 1"));
    assert!(message.contains("Chain ID: 31337"));
    assert!(message.contains(&format!("Nonce: {}", res["nonce"].as_str().unwrap())));
    assert!(message.contains("Issued At: "));
    assert!(message.contains("Expiration Time: "));
}

#[sqlx::test(migrations = "./migrations")]
async fn wallet_verify_rejects_bad_signatures_and_expired_nonce(pool: PgPool) {
    let app = test_app(pool.clone());
    let (auth, _) = login(&app, "sub-wv", "wv@example.com", "Wv").await;
    let key = test_key(2);
    let other_key = test_key(3);
    let address = address_of(&key);

    let (status, _, nonce_res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": address }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let message = nonce_res["message"].as_str().unwrap().to_string();

    // Signed by another key.
    let wrong_key_sig = sign_with_key(&other_key, &message);
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": wrong_key_sig }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_signature");

    // Signature over a different message.
    let other_msg_sig = sign_with_key(&key, "some other message");
    let (status, _, _) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": other_msg_sig }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Malformed signature.
    let (status, _, _) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": "0x1234" }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Garbage signature with correct length is refused.
    let garbage = format!("0x{}", "00".repeat(65));
    let (status, _, _) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": garbage }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Expire the nonce in the database.
    sqlx::query("UPDATE wallet_nonces SET expires_at = now() - interval '1 minute'")
        .execute(&pool)
        .await
        .unwrap();
    let good_sig = sign_with_key(&key, &message);
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": good_sig }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "nonce_missing_or_expired");

    // Still not linked.
    let (_, _, me) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(me["user"]["wallet_address"], Value::Null);
}

#[sqlx::test(migrations = "./migrations")]
async fn wallet_verify_links_wallet_once(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = login(&app, "sub-link", "link@example.com", "Link").await;
    let key = test_key(4);
    let address = address_of(&key);

    // A failed signature does not consume the nonce.
    let (_, _, nonce_res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": address }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    let message = nonce_res["message"].as_str().unwrap().to_string();
    let (status, _, _) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": sign_with_key(&test_key(9), &message) }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let sig = sign_with_key(&key, &message);
    let (status, _, body) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": sig }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["wallet_address"], address.as_str());

    let (_, _, me) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(me["user"]["wallet_address"], address.as_str());

    // Replay of the same signature is refused because the wallet is already linked.
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/verify",
            &json!({ "address": address, "signature": sig }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "wallet_already_linked");

    // Cannot link a second wallet.
    let other = address_of(&test_key(5));
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": other }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "wallet_already_linked");
}

#[sqlx::test(migrations = "./migrations")]
async fn wallet_one_wallet_one_account(pool: PgPool) {
    let app = test_app(pool);
    let key = test_key(6);
    let shared = address_of(&key);

    let (auth_a, _) = login(&app, "sub-a", "a@example.com", "A").await;
    let address = link_wallet(&app, &auth_a, &key).await;
    assert_eq!(address, shared);

    // A second account cannot request a nonce for a wallet already linked.
    let (auth_b, _) = login(&app, "sub-b", "b@example.com", "B").await;
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": shared }),
            Some(&auth_b),
            Some(&auth_b.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "wallet_taken");
}

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn onboarding_requires_linked_wallet(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = login(&app, "sub-ob0", "ob0@example.com", "Ob0").await;
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/onboarding",
            &json!({ "role": "cooperative", "business_name": "Coop" }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "wallet_not_linked");
}

#[sqlx::test(migrations = "./migrations")]
async fn onboarding_validation_and_single_request(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = login(&app, "sub-ob", "ob@example.com", "Ob").await;
    link_wallet(&app, &auth, &test_key(7)).await;

    for (role, name, expected_msg) in [
        ("admin", "Coop", "invalid_role"),
        ("cooperative", "   ", "invalid_business_name"),
        ("cooperative", &"x".repeat(121), "invalid_business_name"),
    ] {
        let (status, _, res) = send(
            &app,
            post_req(
                "/api/onboarding",
                &json!({ "role": role, "business_name": name }),
                Some(&auth),
                Some(&auth.csrf),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{res}");
        assert_eq!(res["message"], expected_msg);
    }

    let actor = apply_actor(&app, &auth, "cooperative", "  Coop Atlas  ").await;
    assert_eq!(actor["role"], "cooperative");
    assert_eq!(actor["business_name"], "Coop Atlas");
    assert_eq!(actor["status"], "pending");
    assert_eq!(actor["public_id"], Value::Null);

    let (_, _, me) = send(&app, get_req("/api/auth/me", Some(&auth))).await;
    assert_eq!(me["actor"]["id"], actor["id"]);

    // A second application is refused.
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/onboarding",
            &json!({ "role": "seller", "business_name": "Other" }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "already_applied");

    // Wallet is fixed once linked (and locked while the application is pending).
    let other = address_of(&test_key(8));
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/wallet/nonce",
            &json!({ "address": other }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "wallet_already_linked");
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn admin_routes_require_admin(pool: PgPool) {
    let app = test_app(pool);
    let (status, _, _) = send(&app, get_req("/api/admin/requests", None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (auth, _) = login(&app, "sub-normal", "user@example.com", "User").await;
    let (status, _, res) = send(&app, get_req("/api/admin/requests", Some(&auth))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "admin_only");

    let (_, _, actor) = pending_actor(
        &app,
        "sub-p1",
        "p1@example.com",
        "cooperative",
        "Coop One",
        &test_key(10),
    )
    .await;
    let id = actor["id"].as_i64().unwrap();
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/approve"),
            &json!({ "tx_hash": TX1 }),
            Some(&auth),
            Some(&auth.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[sqlx::test(migrations = "./migrations")]
async fn admin_login_is_admin(pool: PgPool) {
    let app = test_app(pool);
    let (_, body) = login(&app, "admin-sub", TEST_ADMIN_EMAIL, "Admin").await;
    assert_eq!(body["is_admin"], true);

    let (_, body) = login(&app, "not-admin-sub", "someone@example.com", "Someone").await;
    assert_eq!(body["is_admin"], false);
}

#[sqlx::test(migrations = "./migrations")]
async fn admin_approve_assigns_public_ids_and_validates_tx_hash(pool: PgPool) {
    let app = test_app(pool.clone());
    let (admin, _) = login(&app, "sub-admin", TEST_ADMIN_EMAIL, "Admin").await;

    let (_, _, coop1) = pending_actor(
        &app,
        "sub-c1",
        "c1@example.com",
        "cooperative",
        "Coop One",
        &test_key(11),
    )
    .await;
    let (_, _, coop2) = pending_actor(
        &app,
        "sub-c2",
        "c2@example.com",
        "cooperative",
        "Coop Two",
        &test_key(12),
    )
    .await;
    let (_, _, trn) = pending_actor(
        &app,
        "sub-t1",
        "t1@example.com",
        "transporter",
        "Trans One",
        &test_key(13),
    )
    .await;
    let (_, _, sel) = pending_actor(
        &app,
        "sub-s1",
        "s1@example.com",
        "seller",
        "Seller One",
        &test_key(14),
    )
    .await;

    // Pending list has all four, oldest first.
    let (status, _, list) = send(&app, get_req("/api/admin/requests", Some(&admin))).await;
    assert_eq!(status, StatusCode::OK, "{list}");
    assert_eq!(list["requests"].as_array().unwrap().len(), 4);
    assert_eq!(list["requests"][0]["email"], "c1@example.com");

    // Bad tx hash is refused.
    let c1_id = coop1["id"].as_i64().unwrap();
    for bad in ["", "0x1234", "notahash", &format!("0x{}", "g".repeat(64))] {
        let (status, _, res) = send(
            &app,
            post_req(
                &format!("/api/admin/requests/{c1_id}/approve"),
                &json!({ "tx_hash": bad }),
                Some(&admin),
                Some(&admin.csrf),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{res}");
        assert_eq!(res["message"], "invalid_tx_hash");
    }

    // Approve each role; public IDs count per role.
    let approvals = [
        (c1_id, TX1, "COOP-001"),
        (coop2["id"].as_i64().unwrap(), TX2, "COOP-002"),
        (trn["id"].as_i64().unwrap(), TX1, "TRN-001"),
        (sel["id"].as_i64().unwrap(), TX1, "SEL-001"),
    ];
    for (id, tx_hash, expected_id) in approvals {
        let (status, _, res) = send(
            &app,
            post_req(
                &format!("/api/admin/requests/{id}/approve"),
                &json!({ "tx_hash": tx_hash }),
                Some(&admin),
                Some(&admin.csrf),
            ),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "{res}");
        assert_eq!(res["status"], "approved");
        assert_eq!(res["public_id"], expected_id);
        assert_eq!(res["tx_hash"], tx_hash);
        assert!(res["reviewed_at"].is_string());
        assert!(res["reviewed_by"].is_string());
    }

    // Approving again is a conflict.
    let (status, _, res) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{c1_id}/approve"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "invalid_status");

    // Unknown request.
    let (status, _, res) = send(
        &app,
        post_req(
            "/api/admin/requests/9999/approve",
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(res["message"], "request_not_found");

    // Pending list is now empty; all list has four; approved list has four.
    let (_, _, list) = send(&app, get_req("/api/admin/requests", Some(&admin))).await;
    assert_eq!(list["requests"].as_array().unwrap().len(), 0);
    let (_, _, list) = send(&app, get_req("/api/admin/requests?status=all", Some(&admin))).await;
    assert_eq!(list["requests"].as_array().unwrap().len(), 4);
    let (status, _, _) = send(&app, get_req("/api/admin/requests?status=bogus", Some(&admin))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // The applicant sees the approval and public ID.
    let token = google_token("sub-c1", "c1@example.com", "Coop One", true);
    let (_, _, res) = send(
        &app,
        post_req("/api/auth/google", &json!({ "id_token": token }), None, None),
    )
    .await;
    assert_eq!(res["actor"]["status"], "approved");
    assert_eq!(res["actor"]["public_id"], "COOP-001");
}

#[sqlx::test(migrations = "./migrations")]
async fn admin_reject_and_suspend_rules(pool: PgPool) {
    let app = test_app(pool);
    let (admin, _) = login(&app, "sub-admin", TEST_ADMIN_EMAIL, "Admin").await;

    let (_, _, a) = pending_actor(
        &app,
        "sub-r1",
        "r1@example.com",
        "seller",
        "Reject Me",
        &test_key(15),
    )
    .await;
    let id = a["id"].as_i64().unwrap();

    // Cannot suspend a pending request.
    let (status, _, res) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/suspend"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "invalid_status");

    // Reason too long.
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/reject"),
            &json!({ "reason": "x".repeat(501) }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Reject with reason.
    let (status, _, res) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/reject"),
            &json!({ "reason": "  Missing documents  " }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert_eq!(res["status"], "rejected");
    assert_eq!(res["reject_reason"], "Missing documents");
    assert_eq!(res["public_id"], Value::Null);

    // A rejected request cannot be approved or suspended.
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/approve"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/suspend"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Rejecting twice is a conflict.
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{id}/reject"),
            &json!({}),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Public ID counter was not consumed by the rejection.
    let (_, _, s) = pending_actor(
        &app,
        "sub-s2",
        "s2@example.com",
        "seller",
        "Seller Two",
        &test_key(16),
    )
    .await;
    let (status, _, res) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{}/approve", s["id"].as_i64().unwrap()),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(res["public_id"], "SEL-001");

    // Suspend an approved request with a new transaction hash.
    let sid = s["id"].as_i64().unwrap();
    let (status, _, res) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{sid}/suspend"),
            &json!({ "tx_hash": TX2 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert_eq!(res["status"], "suspended");
    assert_eq!(res["public_id"], "SEL-001");
    assert_eq!(res["tx_hash"], TX2);

    // Suspending twice is a conflict; approving a suspended request is too.
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{sid}/suspend"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _, _) = send(
        &app,
        post_req(
            &format!("/api/admin/requests/{sid}/approve"),
            &json!({ "tx_hash": TX1 }),
            Some(&admin),
            Some(&admin.csrf),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}
