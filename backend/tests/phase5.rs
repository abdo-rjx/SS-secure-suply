mod common;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::connect_info::MockConnectInfo;
use axum::http::{Request, StatusCode};
use axum::Router;
use backend::chain::{CartonInfo, UnitInfo};
use backend::codes::{code_hash_hex, generate_code};
use serde_json::{json, Value};
use sqlx::PgPool;

use common::{app_with_chain, app_with_config, tx_hash, MockChain};

fn hex_wallet(n: u8) -> String {
    format!("0x{}", format!("{:02x}", n).repeat(20))
}

fn unit(carton_id: u64, owner: &str, exists: bool, sold: bool) -> UnitInfo {
    UnitInfo {
        carton_id,
        owner: owner.to_string(),
        exists,
        sold,
        offered_to: "0x0000000000000000000000000000000000000000".to_string(),
    }
}

fn carton(id: u64, origin: &str, owner: &str, state: u8, activated: bool) -> CartonInfo {
    CartonInfo {
        id,
        product_hash: String::new(),
        origin: origin.to_string(),
        owner: owner.to_string(),
        state,
        activated,
    }
}

fn get_req(path: &str, auth: Option<&common::Auth>) -> Request<Body> {
    let mut b = Request::builder().method("GET").uri(path);
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
    }
    b.body(Body::empty()).unwrap()
}

async fn verify(app: &Router, code: &str, scan_id: Option<&str>) -> (StatusCode, Value) {
    let mut body = json!({ "code": code });
    if let Some(id) = scan_id {
        body["scan_id"] = json!(id);
    }
    let (status, _, body) = common::send(app, common::post_json("/api/verify", &body, None)).await;
    (status, body)
}

async fn counts(pool: &PgPool, code_hash: &str) -> (i64, i64) {
    let (verifications,): (i64,) =
        sqlx::query_as("SELECT coalesce(sum(count), 0)::bigint FROM unit_verifications WHERE code_hash = $1")
            .bind(code_hash)
            .fetch_one(pool)
            .await
            .unwrap();
    let (scans,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM verification_scans WHERE code_hash = $1")
            .bind(code_hash)
            .fetch_one(pool)
            .await
            .unwrap();
    (verifications, scans)
}

#[sqlx::test(migrations = "./migrations")]
async fn page_refresh_with_same_scan_id_is_not_counted(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        verify_sold_threshold: 1,
        verify_any_threshold: 2,
        verify_rate_limit: 100,
        ..common::test_config()
    };
    let app = app_with_config(pool.clone(), chain.clone(), config);
    let origin = hex_wallet(0xa1);
    let holder = hex_wallet(0xb2);

    let code = "51PB1X9SFP0WC2JEJBBHPQX3WG";
    let hash = code_hash_hex(code);
    chain.set_unit(&hash, unit(31, &holder, true, true));
    chain.set_carton(carton(31, &origin, &holder, 3, true));

    // One scan, then 4 page refreshes with the same scan_id.
    for _ in 0..5 {
        let (status, body) = verify(&app, code, Some("scan-1")).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["result"], "SOLD");
        // Threshold 1: count 1 is not more than 1 -> no warning.
        assert_eq!(body["warning"], false, "{body}");
        assert_eq!(body["anti_copy_alert"], false, "{body}");
    }
    assert_eq!(counts(&pool, &hash).await, (1, 1), "refreshes must not count");

    // A second real scan increments the count and triggers the alert.
    let (status, body) = verify(&app, code, Some("scan-2")).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["warning"], true);
    assert_eq!(body["anti_copy_alert"], true);
    assert_eq!(counts(&pool, &hash).await, (2, 2));

    let (alerts,): (i64,) = sqlx::query_as("SELECT count(*) FROM alerts").fetch_one(&pool).await.unwrap();
    assert_eq!(alerts, 1);

    // Invalid scan ids are refused and not counted.
    for bad in ["", "   ", "a b", &"x".repeat(101), "line\nbreak"] {
        let (status, body) = verify(&app, code, Some(bad)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "scan id {bad:?}: {body}");
        assert_eq!(body["message"], "invalid_scan_id");
    }
    assert_eq!(counts(&pool, &hash).await, (2, 2));

    // Requests without a scan_id keep the old behaviour (count each call).
    let (status, body) = verify(&app, code, None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["warning"], true);
    assert_eq!(counts(&pool, &hash).await, (3, 2));
}

#[sqlx::test(migrations = "./migrations")]
async fn no_raw_unit_code_is_stored_or_returned(pool: PgPool) {
    use sha2::{Digest, Sha256};

    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());
    let origin = hex_wallet(0xa1);
    let holder = hex_wallet(0xb2);

    let code = "51PB1X9SFP0WC2JEJBBHPQX3WG";
    let hash = code_hash_hex(code);
    chain.set_unit(&hash, unit(71, &holder, true, false));
    chain.set_carton(carton(71, &origin, &holder, 3, true));

    // The client scan id is stored only as a SHA-256 hash. Use a scan id that
    // contains the raw code to prove the database does not keep it.
    let scan_id = format!("scan-{code}");
    let (status, body) = verify(&app, code, Some(&scan_id)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!body.to_string().contains(code), "verify response leaked raw code: {body}");

    let expected_scan_hash = hex::encode(Sha256::digest(scan_id.as_bytes()));
    let (stored_scan, stored_code_hash): (String, String) =
        sqlx::query_as("SELECT scan_id, code_hash FROM verification_scans")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(stored_scan, expected_scan_hash);
    assert_ne!(stored_scan, scan_id);
    assert_eq!(stored_code_hash, hash);

    // Saved product and report: responses and rows contain only the hash.
    let (customer, _) = common::session_for(&pool, "sub-cust", "cust@example.com").await;
    let (status, _, saved) = common::send(
        &app,
        common::post_json("/api/customer/saved", &json!({ "code_hash": hash }), Some(&customer)),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    assert!(!saved.to_string().contains(code), "saved response leaked raw code: {saved}");
    let (status, _, report) = common::send(
        &app,
        common::post_json("/api/reports", &json!({ "code_hash": hash }), None),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{report}");
    assert!(!report.to_string().contains(code), "report response leaked raw code: {report}");

    // Trigger an alert, then scan every text column of all Phase 5 tables.
    let config = backend::config::Config {
        verify_sold_threshold: 0,
        verify_any_threshold: 0,
        verify_rate_limit: 100,
        ..common::test_config()
    };
    let app2 = app_with_config(pool.clone(), chain.clone(), config);
    let (status, body) = verify(&app2, code, Some("scan-alert")).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["warning"], true);

    // Build the LIKE pattern from the code characters (no wildcard in Crockford Base32).
    let pattern = format!("%{code}%");
    let checks = [
        ("SELECT count(*) FROM verification_scans WHERE code_hash LIKE $1 OR scan_id LIKE $1", "verification_scans"),
        ("SELECT count(*) FROM saved_products WHERE code_hash LIKE $1 OR coalesce(carton_id::text, '') LIKE $1", "saved_products"),
        ("SELECT count(*) FROM reports WHERE code_hash LIKE $1 OR message LIKE $1 OR coalesce(cooperative_address, '') LIKE $1", "reports"),
        ("SELECT count(*) FROM alerts WHERE code_hash LIKE $1 OR coalesce(cooperative_address, '') LIKE $1", "alerts"),
        ("SELECT count(*) FROM unit_verifications WHERE code_hash LIKE $1", "unit_verifications"),
    ];
    for (sql, table) in checks {
        let (found,): (i64,) = sqlx::query_as(sql).bind(&pattern).fetch_one(&pool).await.unwrap();
        assert_eq!(found, 0, "raw unit code found in {table}");
    }

    // Low-level check: the raw code does not appear in any text column of these tables.
    let raw_rows: i64 = sqlx::query_scalar(
        "SELECT (
            SELECT count(*) FROM verification_scans WHERE code_hash = $1 OR scan_id = $1
         ) + (
            SELECT count(*) FROM saved_products WHERE code_hash = $1
         ) + (
            SELECT count(*) FROM reports WHERE code_hash = $1 OR message = $1
         ) + (
            SELECT count(*) FROM alerts WHERE code_hash = $1
         ) + (
            SELECT count(*) FROM unit_verifications WHERE code_hash = $1
         )",
    )
    .bind(code)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(raw_rows, 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn saved_products_need_login_and_existing_code(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());
    let origin = hex_wallet(0xc3);
    let holder = hex_wallet(0xd4);

    let code = "51PB1X9SFP0WC2JEJBBHPQX3WG";
    let hash = code_hash_hex(code);
    let unknown = format!("0x{}", "ab".repeat(32));

    // Signed out.
    let (status, _, body) = common::send(
        &app,
        common::post_json("/api/customer/saved", &json!({ "code_hash": hash }), None),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");
    let (status, _, _) = common::send(&app, get_req("/api/customer/saved", None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (customer, _) = common::session_for(&pool, "sub-cust", "cust@example.com").await;

    // Invalid hash and code that does not exist on chain.
    for (payload, expected) in [
        (json!({ "code_hash": "0x1234" }), "invalid_hash"),
        (json!({ "code_hash": unknown }), "code_not_found"),
    ] {
        let (status, _, body) =
            common::send(&app, common::post_json("/api/customer/saved", &payload, Some(&customer)))
                .await;
        assert_eq!(status, if expected == "invalid_hash" { StatusCode::BAD_REQUEST } else { StatusCode::NOT_FOUND }, "{body}");
        assert_eq!(body["message"], expected);
    }

    // Existing unit: first save is 201, second save is idempotent (same row).
    chain.set_unit(&hash, unit(41, &holder, true, false));
    chain.set_carton(carton(41, &origin, &holder, 3, true));
    let (status, _, first) = common::send(
        &app,
        common::post_json("/api/customer/saved", &json!({ "code_hash": hash }), Some(&customer)),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{first}");
    assert_eq!(first["code_hash"], hash.as_str());
    assert_eq!(first["carton_id"], 41);
    let (status, _, second) = common::send(
        &app,
        common::post_json("/api/customer/saved", &json!({ "code_hash": &hash.to_uppercase() }), Some(&customer)),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{second}");
    assert_eq!(second["id"], first["id"], "saving the same product must not duplicate");

    let (status, _, listed) =
        common::send(&app, get_req("/api/customer/saved", Some(&customer))).await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    let items = listed["items"].as_array().unwrap();
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["carton_id"], 41);

    // Another user has an empty list.
    let (other, _) = common::session_for(&pool, "sub-other", "other@example.com").await;
    let (status, _, listed) = common::send(&app, get_req("/api/customer/saved", Some(&other))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(listed["items"].as_array().unwrap().len(), 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn reports_work_anonymously_or_logged_in_and_coop_sees_own_only(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());
    let coop_wallet = hex_wallet(0xe5);
    let coop2_wallet = hex_wallet(0xe6);
    let holder = hex_wallet(0xf6);

    let (coop, coop_uid) = common::session_for(&pool, "sub-coop", "coop@example.com").await;
    common::insert_actor(&pool, coop_uid, "cooperative", "Coop A", &coop_wallet, Some("COOP-001"), "approved").await;
    let (coop2, coop2_uid) = common::session_for(&pool, "sub-coop2", "coop2@example.com").await;
    common::insert_actor(&pool, coop2_uid, "cooperative", "Coop B", &coop2_wallet, Some("COOP-002"), "approved").await;
    let (seller, seller_uid) = common::session_for(&pool, "sub-seller", "seller@example.com").await;
    common::insert_actor(&pool, seller_uid, "seller", "Seller", &holder, Some("SEL-001"), "approved").await;
    let (customer, customer_uid) = common::session_for(&pool, "sub-cust", "cust@example.com").await;

    let code = "51PB1X9SFP0WC2JEJBBHPQX3WG";
    let hash = code_hash_hex(code);
    chain.set_unit(&hash, unit(51, &holder, true, false));
    chain.set_carton(carton(51, &coop_wallet, &holder, 3, true));

    let other_hash = format!("0x{}", "cd".repeat(32));
    chain.set_unit(&other_hash, unit(52, &holder, true, false));
    chain.set_carton(carton(52, &coop2_wallet, &holder, 3, true));

    // Anonymous report about Coop A's carton.
    let (status, _, body) = common::send(
        &app,
        common::post_json("/api/reports", &json!({ "code_hash": hash, "message": "  odeur bizarre  " }), None),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let anon_id = body["id"].as_i64().unwrap();

    // Logged-in report about Coop A's carton, without message.
    let (status, _, body) = common::send(
        &app,
        common::post_json("/api/reports", &json!({ "code_hash": hash }), Some(&customer)),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");

    // Report about Coop B's carton.
    let (status, _, body) = common::send(
        &app,
        common::post_json("/api/reports", &json!({ "code_hash": other_hash, "message": "copie" }), None),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");

    // Report about a code that is not on chain: accepted, not linked to a cooperative.
    let (status, _, body) = common::send(
        &app,
        common::post_json(
            "/api/reports",
            &json!({ "code_hash": format!("0x{}", "ef".repeat(32)), "message": "faux code" }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let (_, carton_col, coop_col): (Option<i64>, Option<i64>, Option<String>) =
        sqlx::query_as("SELECT id, carton_id, cooperative_address FROM reports WHERE id = $1")
            .bind(body["id"].as_i64().unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(carton_col, None);
    assert_eq!(coop_col, None);

    // DB checks: anonymous has no user, logged-in report is linked to the customer.
    let (user_col, carton_col, coop_col, msg): (Option<uuid::Uuid>, Option<i64>, Option<String>, String) =
        sqlx::query_as("SELECT user_id, carton_id, cooperative_address, message FROM reports WHERE id = $1")
            .bind(anon_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(user_col, None);
    assert_eq!(carton_col, Some(51));
    assert_eq!(coop_col.as_deref(), Some(coop_wallet.as_str()));
    assert_eq!(msg, "odeur bizarre");
    let (logged_users,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM reports WHERE user_id = $1")
            .bind(customer_uid)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(logged_users, 1);

    // Validation.
    for (payload, expected) in [
        (json!({ "code_hash": "nope" }), "invalid_hash"),
        (json!({ "code_hash": hash, "message": "x".repeat(501) }), "invalid_message"),
    ] {
        let (status, _, body) =
            common::send(&app, common::post_json("/api/reports", &payload, None)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(body["message"], expected);
    }

    // Only the approved cooperative can read its reports.
    let (status, _, _) = common::send(&app, get_req("/api/cooperative/reports", None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, body) = common::send(&app, get_req("/api/cooperative/reports", Some(&seller))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["message"], "cooperative_only");
    let (status, _, body) = common::send(&app, get_req("/api/cooperative/reports", Some(&customer))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["message"], "actor_required");

    let (status, _, body) = common::send(&app, get_req("/api/cooperative/reports", Some(&coop))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let reports = body["reports"].as_array().unwrap();
    assert_eq!(reports.len(), 2, "Coop A sees only its own reports: {body}");
    assert!(reports.iter().all(|r| r["carton_id"] == 51));
    let text = body.to_string();
    assert!(!text.contains("example.com"), "email leaked: {text}");
    assert!(!text.contains("user_id"), "reporter identity leaked: {text}");

    let (status, _, body) = common::send(&app, get_req("/api/cooperative/reports", Some(&coop2))).await;
    assert_eq!(status, StatusCode::OK);
    let reports = body["reports"].as_array().unwrap();
    assert_eq!(reports.len(), 1);
    assert_eq!(reports[0]["carton_id"], 52);
}

#[sqlx::test(migrations = "./migrations")]
async fn cooperative_sees_own_alerts(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        verify_sold_threshold: 1,
        verify_any_threshold: 10,
        verify_rate_limit: 100,
        ..common::test_config()
    };
    let app = app_with_config(pool.clone(), chain.clone(), config);
    let coop_wallet = hex_wallet(0x11);
    let coop2_wallet = hex_wallet(0x12);
    let holder = hex_wallet(0x13);

    let (coop, coop_uid) = common::session_for(&pool, "sub-coop", "coop@example.com").await;
    common::insert_actor(&pool, coop_uid, "cooperative", "Coop A", &coop_wallet, Some("COOP-001"), "approved").await;
    let (coop2, coop2_uid) = common::session_for(&pool, "sub-coop2", "coop2@example.com").await;
    common::insert_actor(&pool, coop2_uid, "cooperative", "Coop B", &coop2_wallet, Some("COOP-002"), "approved").await;

    let code = "51PB1X9SFP0WC2JEJBBHPQX3WG";
    let hash = code_hash_hex(code);
    chain.set_unit(&hash, unit(61, &holder, true, true));
    chain.set_carton(carton(61, &coop_wallet, &holder, 3, true));
    let other = code_hash_hex("51PB1X9SFP0WC2JEJBBHPQX3WH");
    chain.set_unit(&other, unit(62, &holder, true, true));
    chain.set_carton(carton(62, &coop2_wallet, &holder, 3, true));

    for (c, s1, s2) in [
        (code, "s1", "s2"),
        ("51PB1X9SFP0WC2JEJBBHPQX3WH", "t1", "t2"),
    ] {
        let (status, body) = verify(&app, c, Some(s1)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["warning"], false, "first scan: {body}");
        let (status, body) = verify(&app, c, Some(s2)).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["warning"], true, "second scan: {body}");
    }

    let (status, _, _) = common::send(&app, get_req("/api/cooperative/alerts", None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _, body) = common::send(&app, get_req("/api/cooperative/alerts", Some(&coop))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let alerts = body["alerts"].as_array().unwrap();
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0]["carton_id"], 61);
    assert_eq!(alerts[0]["kind"], "sold_threshold");
    assert_eq!(alerts[0]["code_hash"], hash.as_str());

    let (status, _, body) = common::send(&app, get_req("/api/cooperative/alerts", Some(&coop2))).await;
    assert_eq!(status, StatusCode::OK);
    let alerts = body["alerts"].as_array().unwrap();
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0]["carton_id"], 62);

    // Unused helper silence.
    let _ = tx_hash(1);
}

#[sqlx::test(migrations = "./migrations")]
async fn public_reports_are_rate_limited(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        verify_rate_limit: 2,
        ..common::test_config()
    };
    let app = app_with_config(pool.clone(), chain, config)
        .layer(MockConnectInfo(SocketAddr::from(([10, 0, 0, 9], 12345))));
    let hash = code_hash_hex(&generate_code().unwrap().0);
    for i in 0..2 {
        let req = common::post_json(
            "/api/reports",
            &json!({ "code_hash": hash, "message": format!("signalement {i}") }),
            None,
        );
        let (status, _, body) = common::send(&app, req).await;
        assert_eq!(status, StatusCode::CREATED, "{body}");
    }
    let req = common::post_json(
        "/api/reports",
        &json!({ "code_hash": hash, "message": "trop de signalements" }),
        None,
    );
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{body}");
    assert_eq!(body["message"], "rate_limited");
}
