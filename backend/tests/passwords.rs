use axum::body::Body;
use axum::http::{HeaderMap, Request, StatusCode};
use axum::Router;
use backend::app::build_router;
use backend::passwords::hash_password;
use serde_json::{json, Value};
use sqlx::PgPool;
use tower::ServiceExt;

mod common;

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

fn parse_cookies(headers: &HeaderMap) -> (String, String) {
    let mut sid = None;
    let mut csrf = None;
    for value in headers.get_all("set-cookie") {
        let raw = value.to_str().unwrap();
        if let Some(rest) = raw.strip_prefix("sid=") {
            sid = Some(rest.split(';').next().unwrap().to_string());
        }
        if let Some(rest) = raw.strip_prefix("csrf=") {
            csrf = Some(rest.split(';').next().unwrap().to_string());
        }
    }
    (sid.expect("sid cookie"), csrf.expect("csrf cookie"))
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

fn post(path: &str, body: &Value, auth: Option<&Auth>) -> Request<Body> {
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

fn get(path: &str, auth: Option<&Auth>) -> Request<Body> {
    let mut b = Request::builder().method("GET").uri(path);
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
    }
    b.body(Body::empty()).unwrap()
}

fn test_app(pool: PgPool) -> Router {
    let chain = std::sync::Arc::new(common::MockChain::new());
    build_router(common::state_with_config(pool, chain, common::test_config()))
}

async fn signup(app: &Router, name: &str, email: &str, password: &str) -> (Auth, Value) {
    let (status, headers, body) = send(
        app,
        post(
            "/api/auth/signup",
            &json!({ "name": name, "email": email, "password": password }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "signup failed: {body}");
    let (sid, csrf) = parse_cookies(&headers);
    assert_eq!(csrf, body["csrf_token"].as_str().unwrap());
    (Auth { sid, csrf }, body)
}

async fn password_login(app: &Router, email: &str, password: &str) -> (StatusCode, HeaderMap, Value) {
    send(
        app,
        post(
            "/api/auth/login",
            &json!({ "email": email, "password": password }),
            None,
        ),
    )
    .await
}

fn google_token(sub: &str, email: &str, name: &str) -> String {
    use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let mut header = Header::new(Algorithm::RS256);
    header.kid = Some(common::TEST_KID.to_string());
    let claims = json!({
        "iss": "https://accounts.google.com",
        "aud": common::TEST_CLIENT_ID,
        "sub": sub,
        "email": email,
        "email_verified": true,
        "name": name,
        "iat": now,
        "exp": now + 3600,
    });
    let key = EncodingKey::from_rsa_pem(TEST_RSA_PEM.as_bytes()).expect("test RSA key");
    encode(&header, &claims, &key).expect("sign test token")
}

// ---------------------------------------------------------------------------
// Sign-up, Argon2id, login, generic error
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn signup_creates_client_with_argon2id_and_login_works(pool: PgPool) {
    let app = test_app(pool.clone());
    let password = "motdepasse-solide-1";
    let (auth, body) = signup(&app, "Salma Test", "Salma.Test@Example.com", password).await;
    assert_eq!(body["user"]["email"], "salma.test@example.com");
    assert_eq!(body["user"]["name"], "Salma Test");
    assert_eq!(body["is_admin"], false);
    assert_eq!(body["actor"], Value::Null);
    assert_eq!(body["csrf_token"].as_str().unwrap().len(), 64);
    assert!(body.get("password_hash").is_none());
    assert!(body["user"].get("password_hash").is_none());

    // Stored hash is Argon2id and not the password.
    let (stored, google_sub): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT password_hash, google_sub FROM users WHERE email = $1")
            .bind("salma.test@example.com")
            .fetch_one(&pool)
            .await
            .unwrap();
    let stored = stored.expect("password hash stored");
    assert!(stored.starts_with("$argon2id$"), "hash was {stored}");
    assert!(!stored.contains(password));
    assert_eq!(google_sub, None, "password account must not have a google_sub");

    // The signup session works and has CSRF.
    let (status, _, me) = send(&app, get("/api/auth/me", Some(&auth))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me["user"]["email"], "salma.test@example.com");

    // Login with the password works and gives a new session.
    let (status, headers, body2) = password_login(&app, "salma.test@example.com", password).await;
    assert_eq!(status, StatusCode::OK, "{body2}");
    let (sid, csrf) = parse_cookies(&headers);
    assert_ne!(sid, auth.sid);
    let login_auth = Auth { sid, csrf };
    let (status, _, me2) = send(&app, get("/api/auth/me", Some(&login_auth))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(me2["user"]["id"], body["user"]["id"]);
}

#[sqlx::test(migrations = "./migrations")]
async fn wrong_password_and_unknown_email_give_the_same_generic_error(pool: PgPool) {
    let app = test_app(pool);
    signup(&app, "Client Un", "client1@example.com", "bon-mot-de-passe-1").await;

    let (status_wrong, _, body_wrong) =
        password_login(&app, "client1@example.com", "mauvais-mot-de-passe").await;
    let (status_unknown, _, body_unknown) =
        password_login(&app, "personne@example.com", "bon-mot-de-passe-1").await;
    let (status_empty, _, body_empty) = password_login(&app, "client1@example.com", "").await;

    assert_eq!(status_wrong, StatusCode::UNAUTHORIZED);
    assert_eq!(status_unknown, StatusCode::UNAUTHORIZED);
    assert_eq!(status_empty, StatusCode::UNAUTHORIZED);
    assert_eq!(body_wrong["message"], "invalid_credentials");
    assert_eq!(body_unknown["message"], "invalid_credentials");
    assert_eq!(body_empty["message"], "invalid_credentials");
    assert_eq!(body_wrong, body_unknown, "error must not reveal which part is wrong");
    // No session cookie is set on failure.
    let (_, headers, _) = password_login(&app, "client1@example.com", "mauvais").await;
    assert!(headers.get("set-cookie").is_none());
}

#[sqlx::test(migrations = "./migrations")]
async fn signup_validation_rules(pool: PgPool) {
    let app = test_app(pool);
    for (body, expected) in [
        (json!({ "name": "A", "email": "a@example.com", "password": "123456789" }), "invalid_password"),
        (json!({ "name": "   ", "email": "a@example.com", "password": "1234567890" }), "invalid_user_name"),
        (json!({ "name": "A", "email": "not-an-email", "password": "1234567890" }), "invalid_email"),
    ] {
        let (status, _, res) = send(&app, post("/api/auth/signup", &body, None)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{res}");
        assert_eq!(res["message"], expected);
    }
}

// ---------------------------------------------------------------------------
// Duplicate email and no automatic merge with Google
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn duplicate_email_is_refused(pool: PgPool) {
    let app = test_app(pool.clone());
    signup(&app, "Premier", "dup@example.com", "mot-de-passe-123").await;

    let (status, headers, body) = send(
        &app,
        post(
            "/api/auth/signup",
            &json!({ "name": "Second", "email": "DUP@example.com", "password": "autre-mot-de-passe" }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "email_already_registered");
    assert!(headers.get("set-cookie").is_none());
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM users WHERE email = $1")
        .bind("dup@example.com")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn password_and_google_accounts_are_never_merged(pool: PgPool) {
    let app = test_app(pool.clone());

    // Google account first: password sign-up with the same email is refused.
    let (status, _, _) = send(
        &app,
        post(
            "/api/auth/google",
            &json!({ "id_token": google_token("sub-g1", "google1@example.com", "Google Un") }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "google login failed");

    let (status, _, body) = send(
        &app,
        post(
            "/api/auth/signup",
            &json!({ "name": "Meme Email", "email": "google1@example.com", "password": "mot-de-passe-123" }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "email_used_by_google");
    let (google_sub, password_hash): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT google_sub, password_hash FROM users WHERE email = $1")
            .bind("google1@example.com")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(google_sub.as_deref(), Some("sub-g1"));
    assert_eq!(password_hash, None, "no password may be added by sign-up");

    // Password account first: Google login with the same email is refused.
    signup(&app, "Compte Mot De Passe", "pw1@example.com", "mot-de-passe-123").await;
    let (status, _, body) = send(
        &app,
        post(
            "/api/auth/google",
            &json!({ "id_token": google_token("sub-g2", "pw1@example.com", "Google Deux") }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "account_exists_with_password");
    let (google_sub, password_hash): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT google_sub, password_hash FROM users WHERE email = $1")
            .bind("pw1@example.com")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(google_sub, None, "Google must not be attached automatically");
    assert!(password_hash.is_some());
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM users WHERE email = $1")
        .bind("pw1@example.com")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 1);
}

// ---------------------------------------------------------------------------
// Admin security
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn signup_with_admin_email_is_refused(pool: PgPool) {
    let app = test_app(pool.clone());
    for email in [common::TEST_ADMIN_EMAIL, "ADMIN@EXAMPLE.COM"] {
        let (status, headers, body) = send(
            &app,
            post(
                "/api/auth/signup",
                &json!({ "name": "Faux Admin", "email": email, "password": "mot-de-passe-123" }),
                None,
            ),
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
        assert_eq!(body["message"], "admin_signup_forbidden");
        assert!(headers.get("set-cookie").is_none());
    }
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count, 0, "no admin account may be created through sign-up");
}

#[sqlx::test(migrations = "./migrations")]
async fn terminal_admin_password_login_is_admin(pool: PgPool) {
    let app = test_app(pool.clone());
    // Same row shape as `manage create-admin`: password hash, no google_sub.
    let hash = hash_password("admin-mot-de-passe-1").unwrap();
    let (user_id,): (uuid::Uuid,) = sqlx::query_as(
        "INSERT INTO users (google_sub, email, name, password_hash) \
         VALUES (NULL, $1, 'Administrateur', $2) RETURNING id",
    )
    .bind(common::TEST_ADMIN_EMAIL)
    .bind(&hash)
    .fetch_one(&pool)
    .await
    .unwrap();
    let (google_sub,): (Option<String>,) =
        sqlx::query_as("SELECT google_sub FROM users WHERE id = $1")
            .bind(user_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(google_sub, None);

    let (status, _, body) =
        password_login(&app, common::TEST_ADMIN_EMAIL, "admin-mot-de-passe-1").await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["is_admin"], true);
    let (headers_status, headers, _) = send(
        &app,
        post(
            "/api/auth/login",
            &json!({ "email": common::TEST_ADMIN_EMAIL, "password": "admin-mot-de-passe-1" }),
            None,
        ),
    )
    .await;
    assert_eq!(headers_status, StatusCode::OK);
    let (sid, csrf) = parse_cookies(&headers);
    let auth = Auth { sid, csrf };
    let (status, _, list) = send(&app, get("/api/admin/requests", Some(&auth))).await;
    assert_eq!(status, StatusCode::OK, "{list}");
}

// ---------------------------------------------------------------------------
// Rate limit
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn login_and_signup_are_rate_limited(pool: PgPool) {
    let chain = std::sync::Arc::new(common::MockChain::new());
    let config = backend::config::Config {
        auth_rate_limit: 2,
        ..common::test_config()
    };
    let app = build_router(common::state_with_config(pool, chain, config));

    // Login bucket: 2 attempts allowed, the 3rd is refused even with good credentials.
    signup(&app, "Client Limite", "limite@example.com", "mot-de-passe-123").await;
    // Signup consumed the signup bucket (1 of 2), not the login bucket.
    let (s1, _, _) = password_login(&app, "limite@example.com", "mauvais-1").await;
    let (s2, _, _) = password_login(&app, "limite@example.com", "mauvais-2").await;
    let (s3, _, b3) = password_login(&app, "limite@example.com", "mot-de-passe-123").await;
    assert_eq!(s1, StatusCode::UNAUTHORIZED);
    assert_eq!(s2, StatusCode::UNAUTHORIZED);
    assert_eq!(s3, StatusCode::TOO_MANY_REQUESTS, "{b3}");
    assert_eq!(b3["message"], "rate_limited");

    // Signup bucket is separate: one more signup is allowed, the next is refused.
    let (s4, _, b4) = send(
        &app,
        post(
            "/api/auth/signup",
            &json!({ "name": "Client Deux", "email": "limite2@example.com", "password": "mot-de-passe-123" }),
            None,
        ),
    )
    .await;
    assert_eq!(s4, StatusCode::CREATED, "{b4}");
    let (s5, _, b5) = send(
        &app,
        post(
            "/api/auth/signup",
            &json!({ "name": "Client Trois", "email": "limite3@example.com", "password": "mot-de-passe-123" }),
            None,
        ),
    )
    .await;
    assert_eq!(s5, StatusCode::TOO_MANY_REQUESTS, "{b5}");
    assert_eq!(b5["message"], "rate_limited");
}

// ---------------------------------------------------------------------------
// A simple client cannot call actor or admin routes
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn client_cannot_call_actor_or_admin_routes(pool: PgPool) {
    let app = test_app(pool);
    let (auth, _) = signup(&app, "Simple Client", "simple@example.com", "mot-de-passe-123").await;

    let (status, _, body) = send(
        &app,
        post("/api/codes/generate", &json!({ "count": 1 }), Some(&auth)),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "actor_required");

    let (status, _, body) = send(
        &app,
        post(
            "/api/products",
            &json!({ "name": "Huile", "description": "Test", "origin": "Essaouira" }),
            Some(&auth),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "actor_required");

    let (status, _, body) = send(
        &app,
        get("/api/cooperative/reports", Some(&auth)),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");

    let (status, _, body) = send(&app, get("/api/admin/requests", Some(&auth))).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "admin_only");

    let (status, _, body) = send(
        &app,
        post(
            "/api/admin/requests/1/approve",
            &json!({ "tx_hash": common::tx_hash(1) }),
            Some(&auth),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "admin_only");

    // CSRF still applies to a password session: same cookie, no CSRF header.
    let no_csrf = Request::builder()
        .method("POST")
        .uri("/api/auth/logout")
        .header("content-type", "application/json")
        .header("cookie", auth.cookie_header())
        .body(Body::from("{}"))
        .unwrap();
    let (status, _, body) = send(&app, no_csrf).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "csrf_failed");
}

// ---------------------------------------------------------------------------
// Google is optional
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn google_can_be_disabled_and_password_login_still_works(pool: PgPool) {
    let chain = std::sync::Arc::new(common::MockChain::new());
    let config = backend::config::Config {
        google_client_id: String::new(),
        ..common::test_config()
    };
    let app = build_router(common::state_with_config(pool, chain, config));

    let (status, _, body) = send(
        &app,
        post(
            "/api/auth/google",
            &json!({ "id_token": google_token("sub-x", "x@example.com", "X") }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "google_not_configured");

    signup(&app, "Sans Google", "sansgoogle@example.com", "mot-de-passe-123").await;
    let (status, _, body) =
        password_login(&app, "sansgoogle@example.com", "mot-de-passe-123").await;
    assert_eq!(status, StatusCode::OK, "{body}");
}
