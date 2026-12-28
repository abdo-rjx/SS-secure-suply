mod common;

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::connect_info::MockConnectInfo;
use axum::http::StatusCode;
use axum::Router;
use backend::chain::{CartonInfo, UnitInfo};
use backend::codes::{code_hash_hex, generate_code, normalize_code, CODE_LEN};
use backend::indexer::poll_once;
use backend::state::AppState;
use serde_json::{json, Value};
use sqlx::PgPool;

use common::{app_with_chain, app_with_config, tx_hash, MockChain, CHAIN_ID, OWNER};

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

async fn verify(app: &Router, code: &str) -> (StatusCode, Value) {
    let req = common::post_json("/api/verify", &json!({ "code": code }), None);
    let (status, _, body) = common::send(app, req).await;
    (status, body)
}

async fn count_rows(pool: &PgPool, table: &str) -> i64 {
    // Fixed test-only table names; never user input.
    let sql = match table {
        "alerts" => "SELECT count(*) FROM alerts",
        "chain_events" => "SELECT count(*) FROM chain_events",
        "unit_verifications" => "SELECT count(*) FROM unit_verifications",
        "used_tx_hashes" => "SELECT count(*) FROM used_tx_hashes",
        _ => panic!("unknown table"),
    };
    let (n,): (i64,) = sqlx::query_as(sql).fetch_one(pool).await.expect("count");
    n
}

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn verify_unknown_and_invalid_code(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool, chain);

    for bad in ["", "short", "91PB1X9SFP0WC2JEJBBHPQX3WG", "51PB1X9SFP0WC2JEJBBHPQX3WU"] {
        let (status, body) = verify(&app, bad).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "code {bad}: {body}");
        assert_eq!(body["message"], "invalid_code");
    }

    let (code, hash) = generate_code().unwrap();
    let (status, body) = verify(&app, &format!(" {} ", code.to_lowercase())).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"], "UNKNOWN");
    assert_eq!(body["suspicious"], false);
    assert_eq!(body["warning"], false);
    assert_eq!(body["anti_copy_alert"], false);
    assert_eq!(body["code_hash"], hash);
    assert_eq!(body["carton_id"], Value::Null);
    assert_eq!(body["history"].as_array().unwrap().len(), 0);
}

#[sqlx::test(migrations = "./migrations")]
async fn verify_precedence_public_names_no_email(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());

    let origin_wallet = hex_wallet(0xa1);
    let holder_wallet = hex_wallet(0xb2);
    let (_, coop_uid) = common::session_for(&pool, "u-coop", "coop@example.com").await;
    common::insert_actor(
        &pool,
        coop_uid,
        "cooperative",
        "Coop Atlas",
        &origin_wallet,
        Some("COOP-001"),
        "approved",
    )
    .await;
    let (_, seller_uid) = common::session_for(&pool, "u-seller", "seller@example.com").await;
    common::insert_actor(
        &pool,
        seller_uid,
        "seller",
        "Seller Atlas",
        &holder_wallet,
        Some("SEL-001"),
        "approved",
    )
    .await;

    let cases = [
        ("CANCELLED", 5u8, true, true),
        ("BLOCKED", 4, true, true),
        ("NOT_ACTIVATED", 0, false, true),
        ("SOLD", 0, true, true),
        ("ORIGINAL", 0, true, false),
    ];
    let mut codes = Vec::new();
    for (i, (name, state, activated, sold)) in cases.iter().enumerate() {
        let (code, hash) = generate_code().unwrap();
        let carton_id = 10 + i as u64;
        chain.set_unit(&hash, unit(carton_id, &holder_wallet, true, *sold));
        chain.set_carton(carton(carton_id, &origin_wallet, &holder_wallet, *state, *activated));
        let (status, body) = verify(&app, &code).await;
        assert_eq!(status, StatusCode::OK, "{name}: {body}");
        assert_eq!(body["result"], *name);
        assert_eq!(body["suspicious"], *name == "NOT_ACTIVATED");
        assert_eq!(body["carton_id"], carton_id.to_string());
        assert_eq!(body["origin"]["business_name"], "Coop Atlas");
        assert_eq!(body["origin"]["public_id"], "COOP-001");
        assert_eq!(body["origin"]["role"], "cooperative");
        assert_eq!(body["holder"]["business_name"], "Seller Atlas");
        assert_eq!(body["holder"]["public_id"], "SEL-001");
        assert_eq!(body["holder"]["wallet_address"], holder_wallet);
        let text = body.to_string();
        assert!(!text.contains("example.com"), "email leaked: {text}");
        assert!(!text.contains('@'), "email leaked: {text}");
        codes.push(code);
    }

    // Unit with exists = false -> UNKNOWN, even with matching carton data.
    let (code, hash) = generate_code().unwrap();
    chain.set_unit(&hash, unit(10, &holder_wallet, false, false));
    let (status, body) = verify(&app, &code).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["result"], "UNKNOWN");
    assert_eq!(body["carton_id"], Value::Null);
    let (_unknown, _) = (code, hash);
    let _ = codes;
}

#[sqlx::test(migrations = "./migrations")]
async fn verify_reads_contract_state_when_indexer_is_late(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let state = common::state_with_config(pool.clone(), chain.clone(), common::test_config());
    let app = backend::app::build_router(state.clone());

    let origin_wallet = hex_wallet(0xc3);
    let holder_wallet = hex_wallet(0xd4);
    let (_, uid) = common::session_for(&pool, "u-holder", "holder@example.com").await;
    common::insert_actor(
        &pool,
        uid,
        "seller",
        "Holder Shop",
        &holder_wallet,
        Some("SEL-002"),
        "approved",
    )
    .await;

    let (code, hash) = generate_code().unwrap();
    chain.set_unit(&hash, unit(7, &holder_wallet, true, false));
    chain.set_carton(carton(7, &origin_wallet, &holder_wallet, 0, true));

    // Indexer has not run yet: no indexed events, but the result still comes from the contract.
    let (status, body) = verify(&app, &code).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"], "ORIGINAL");
    assert_eq!(body["history"].as_array().unwrap().len(), 0);
    assert_eq!(body["holder"]["business_name"], "Holder Shop");

    // Chain events exist at blocks 5 and 3; after one poll the history is ordered by block.
    chain.push_log(common::history_log(
        5,
        &tx_hash(71),
        0,
        "CARTON_OPENED",
        &holder_wallet,
        7,
        0,
        &common::zero_code_hash(),
        &[],
    ));
    chain.push_log(common::history_log(
        3,
        &tx_hash(70),
        0,
        "CARTON_CREATED",
        &origin_wallet,
        7,
        0,
        &common::zero_code_hash(),
        &[],
    ));
    chain.set_latest(5);
    let inserted = poll_once(&state).await.expect("poll");
    assert_eq!(inserted, 2);

    let (status, body) = verify(&app, &code).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    // Verification still reads the current state from the contract.
    assert_eq!(body["result"], "ORIGINAL");
    let history = body["history"].as_array().unwrap();
    assert_eq!(history.len(), 2);
    assert_eq!(history[0]["action"], "CARTON_CREATED");
    assert_eq!(history[0]["block_number"], 3);
    assert_eq!(history[1]["action"], "CARTON_OPENED");
    assert_eq!(history[1]["block_number"], 5);
    assert_eq!(history[0]["tx_hash"], tx_hash(70));

    // Indexer late: the contract says SOLD, no new event is indexed yet -> SOLD.
    chain.set_unit(&hash, unit(7, &holder_wallet, true, true));
    let (status, body) = verify(&app, &code).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"], "SOLD");
}

#[sqlx::test(migrations = "./migrations")]
async fn verify_history_keeps_carton_events_and_only_own_unit_events(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let state = common::state_with_config(pool.clone(), chain.clone(), common::test_config());
    let app = backend::app::build_router(state.clone());
    let origin_wallet = hex_wallet(0x81);
    let holder_wallet = hex_wallet(0x82);
    let (code_a, hash_a) = generate_code().unwrap();
    let (code_b, hash_b) = generate_code().unwrap();
    chain.set_unit(&hash_a, unit(40, &holder_wallet, true, false));
    chain.set_unit(&hash_b, unit(40, &holder_wallet, true, true));
    chain.set_carton(carton(40, &origin_wallet, &holder_wallet, 3, true));
    chain.push_log(common::history_log(
        1,
        &tx_hash(120),
        0,
        "CARTON_CREATED",
        &origin_wallet,
        40,
        0,
        &common::zero_code_hash(),
        &[],
    ));
    chain.push_log(common::history_log(
        2,
        &tx_hash(121),
        0,
        "CARTON_OPENED",
        &holder_wallet,
        40,
        0,
        &common::zero_code_hash(),
        &[],
    ));
    chain.push_log(common::history_log(
        3,
        &tx_hash(122),
        0,
        "UNIT_SOLD",
        &holder_wallet,
        40,
        0,
        &hash_b,
        &[],
    ));
    chain.set_latest(3);
    assert_eq!(poll_once(&state).await.expect("poll"), 3);

    // Unit A is unsold: its history must not show the sale of its sibling unit B.
    let (status, body) = verify(&app, &code_a).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"], "ORIGINAL");
    let actions_a: Vec<&str> = body["history"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["action"].as_str().unwrap())
        .collect();
    assert_eq!(
        actions_a,
        vec!["CARTON_CREATED", "CARTON_OPENED"],
        "history of unit A must not include unit B sale: {body}"
    );

    // Unit B is sold: its own sale is shown after the carton events.
    let (status, body) = verify(&app, &code_b).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"], "SOLD");
    let actions_b: Vec<&str> = body["history"]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| h["action"].as_str().unwrap())
        .collect();
    assert_eq!(
        actions_b,
        vec!["CARTON_CREATED", "CARTON_OPENED", "UNIT_SOLD"]
    );
}

#[sqlx::test(migrations = "./migrations")]
async fn verify_rate_limit_returns_429(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        verify_rate_limit: 2,
        ..common::test_config()
    };
    let app = app_with_config(pool, chain, config)
        .layer(MockConnectInfo(SocketAddr::from(([10, 0, 0, 7], 12345))));
    let (code, _) = generate_code().unwrap();

    for _ in 0..2 {
        let (status, body) = verify(&app, &code).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["result"], "UNKNOWN");
    }
    let (status, body) = verify(&app, &code).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{body}");
    assert_eq!(body["error"], "too_many_requests");
    assert_eq!(body["message"], "rate_limited");
}

#[sqlx::test(migrations = "./migrations")]
async fn anti_copy_thresholds_create_alerts(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        verify_sold_threshold: 3,
        verify_any_threshold: 5,
        verify_rate_limit: 100,
        ..common::test_config()
    };
    let app = app_with_config(pool.clone(), chain.clone(), config);
    let origin_wallet = hex_wallet(0xe5);
    let holder_wallet = hex_wallet(0xf6);

    let (sold_code, sold_hash) = generate_code().unwrap();
    chain.set_unit(&sold_hash, unit(21, &holder_wallet, true, true));
    chain.set_carton(carton(21, &origin_wallet, &holder_wallet, 3, true));

    // Sold unit: more than 3 verifications -> warning + sold_threshold alert.
    for i in 1..=3 {
        let (status, body) = verify(&app, &sold_code).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["result"], "SOLD");
        assert_eq!(body["warning"], false, "verification {i}");
        assert_eq!(body["anti_copy_alert"], false, "verification {i}");
    }
    let (status, body) = verify(&app, &sold_code).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["warning"], true);
    assert_eq!(body["anti_copy_alert"], true);
    let alerts: Vec<(String, Option<i64>, Option<String>, String)> = sqlx::query_as(
        "SELECT code_hash, carton_id, cooperative_address, kind FROM alerts ORDER BY id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0].0, sold_hash);
    assert_eq!(alerts[0].1, Some(21));
    assert_eq!(alerts[0].2.as_deref(), Some(origin_wallet.as_str()));
    assert_eq!(alerts[0].3, "sold_threshold");

    // Not sold unit: no alert up to 5 verifications, then any_threshold alert.
    let (plain_code, plain_hash) = generate_code().unwrap();
    chain.set_unit(&plain_hash, unit(22, &holder_wallet, true, false));
    chain.set_carton(carton(22, &origin_wallet, &holder_wallet, 3, true));
    for i in 1..=5 {
        let (status, body) = verify(&app, &plain_code).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        assert_eq!(body["result"], "ORIGINAL");
        assert_eq!(body["warning"], false, "verification {i}");
    }
    let (status, body) = verify(&app, &plain_code).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["warning"], true);
    assert_eq!(body["anti_copy_alert"], true);
    let (any_count,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM alerts WHERE kind = 'any_threshold'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(any_count, 1);
    let (sold_alert_count,): (i64,) =
        sqlx::query_as("SELECT count(*) FROM alerts WHERE kind = 'sold_threshold'")
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(sold_alert_count, 1, "alert rows are not duplicated");
}

// ---------------------------------------------------------------------------
// Code generation
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn codes_generate_rules(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain);

    // Signed out.
    let req = common::post_json("/api/codes/generate", &json!({ "count": 1 }), None);
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{body}");

    // Signed in, no actor request.
    let (no_actor, _) = common::session_for(&pool, "u-noactor", "noactor@example.com").await;
    let req = common::post_json("/api/codes/generate", &json!({ "count": 1 }), Some(&no_actor));
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "actor_required");

    // Pending cooperative.
    let (pending, pending_uid) =
        common::session_for(&pool, "u-pending", "pending@example.com").await;
    common::insert_actor(
        &pool,
        pending_uid,
        "cooperative",
        "Pending Coop",
        &hex_wallet(0x31),
        None,
        "pending",
    )
    .await;
    let req = common::post_json("/api/codes/generate", &json!({ "count": 1 }), Some(&pending));
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "cooperative_only");

    // Approved seller cannot generate unit codes.
    let (seller, seller_uid) = common::session_for(&pool, "u-seller", "seller@example.com").await;
    common::insert_actor(
        &pool,
        seller_uid,
        "seller",
        "Seller Co",
        &hex_wallet(0x32),
        Some("SEL-001"),
        "approved",
    )
    .await;
    let req = common::post_json("/api/codes/generate", &json!({ "count": 1 }), Some(&seller));
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "{body}");
    assert_eq!(body["message"], "cooperative_only");

    // Approved cooperative.
    let (coop, coop_uid) = common::session_for(&pool, "u-coop", "coop@example.com").await;
    common::insert_actor(
        &pool,
        coop_uid,
        "cooperative",
        "Coop Co",
        &hex_wallet(0x33),
        Some("COOP-001"),
        "approved",
    )
    .await;
    for bad in [0u32, 11] {
        let req = common::post_json("/api/codes/generate", &json!({ "count": bad }), Some(&coop));
        let (status, _, body) = common::send(&app, req).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
        assert_eq!(body["message"], "invalid_count");
    }
    let req = common::post_json("/api/codes/generate", &json!({ "count": 4 }), Some(&coop));
    let (status, _, body) = common::send(&app, req).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let codes = body["codes"].as_array().unwrap();
    let hashes = body["hashes"].as_array().unwrap();
    assert_eq!(codes.len(), 4);
    assert_eq!(hashes.len(), 4);
    for (i, code_val) in codes.iter().enumerate() {
        let code = code_val.as_str().unwrap();
        assert_eq!(code.len(), CODE_LEN);
        assert_eq!(normalize_code(code).unwrap(), *code);
        assert_eq!(hashes[i].as_str().unwrap(), code_hash_hex(code));
        for j in (i + 1)..codes.len() {
            assert_ne!(code, codes[j].as_str().unwrap());
            assert_ne!(hashes[i], hashes[j]);
        }
    }
    // Codes are returned once and never stored in any table.
    assert_eq!(count_rows(&pool, "alerts").await, 0);
    assert_eq!(count_rows(&pool, "chain_events").await, 0);
    assert_eq!(count_rows(&pool, "unit_verifications").await, 0);
    assert_eq!(count_rows(&pool, "used_tx_hashes").await, 0);
}

// ---------------------------------------------------------------------------
// Admin transaction verification
// ---------------------------------------------------------------------------

const OTHER_CONTRACT: &str = "0x3333333333333333333333333333333333333333";

async fn setup_pending_seller(
    pool: &PgPool,
    sub: &str,
    wallet: &str,
) -> i64 {
    let (_, user_id) = common::session_for(pool, sub, &format!("{sub}@example.com")).await;
    let id = common::insert_actor(pool, user_id, "seller", "Seller One", wallet, None, "pending")
        .await;
    id
}

async fn approve_req(
    app: &Router,
    admin: &common::Auth,
    id: i64,
    tx: &str,
) -> (StatusCode, Value) {
    let req = common::post_json(
        &format!("/api/admin/requests/{id}/approve"),
        &json!({ "tx_hash": tx }),
        Some(admin),
    );
    let (status, _, body) = common::send(app, req).await;
    (status, body)
}

#[sqlx::test(migrations = "./migrations")]
async fn admin_tx_verification_failures(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());
    let (admin, _) = common::session_for(&pool, "admin-sub", common::TEST_ADMIN_EMAIL).await;
    let wallet = hex_wallet(0x51);
    let id = setup_pending_seller(&pool, "app-fail", &wallet).await;

    // Unknown transaction.
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(90)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_not_found");

    // Wrong chain id.
    chain.set_chain_id(1);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(97)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "chain_id_mismatch");
    chain.set_chain_id(CHAIN_ID);

    // Failed transaction.
    chain.add_raw_tx(&tx_hash(91), false, OWNER, common::CONTRACT, vec![]);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(91)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_failed");

    // Wrong contract.
    chain.add_raw_tx(&tx_hash(92), true, OWNER, OTHER_CONTRACT, vec![]);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(92)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_wrong_contract");

    // Not sent by the contract owner.
    let log = common::history_log(
        1,
        &tx_hash(93),
        0,
        "ACTOR_SET",
        OWNER,
        0,
        0,
        &common::zero_code_hash(),
        &common::actor_payload(&wallet, 3),
    );
    chain.add_raw_tx(&tx_hash(93), true, &hex_wallet(0x99), common::CONTRACT, vec![log]);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(93)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_not_contract_owner");

    // Event for another wallet.
    chain.add_actor_tx(&tx_hash(94), "ACTOR_SET", &hex_wallet(0x52), 3);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(94)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // Event with another role (transporter instead of seller).
    chain.add_actor_tx(&tx_hash(95), "ACTOR_SET", &wallet, 2);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(95)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // Event with another action (removal instead of grant).
    chain.add_actor_tx(&tx_hash(96), "ACTOR_REMOVED", &wallet, 3);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(96)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // History log emitted by another contract address.
    let mut other_log = common::history_log(
        1,
        &tx_hash(98),
        0,
        "ACTOR_SET",
        OWNER,
        0,
        0,
        &common::zero_code_hash(),
        &common::actor_payload(&wallet, 3),
    );
    other_log.address = OTHER_CONTRACT.to_string();
    chain.add_raw_tx(&tx_hash(98), true, OWNER, common::CONTRACT, vec![other_log]);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(98)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // The request is still pending after all the failures.
    let (status_field,): (String,) =
        sqlx::query_as("SELECT status FROM actor_requests WHERE id = $1")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(status_field, "pending");
    assert_eq!(count_rows(&pool, "used_tx_hashes").await, 0);

    // Correct transaction is accepted.
    chain.add_actor_tx(&tx_hash(97), "ACTOR_SET", &wallet, 3);
    let (status, body) = approve_req(&app, &admin, id, &tx_hash(97)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["status"], "approved");
    assert_eq!(body["tx_hash"], tx_hash(97));
    assert_eq!(count_rows(&pool, "used_tx_hashes").await, 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn admin_suspend_reactivate_same_role_and_hash_reuse(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let app = app_with_chain(pool.clone(), chain.clone());
    let (admin, _) = common::session_for(&pool, "admin-sub", common::TEST_ADMIN_EMAIL).await;
    let wallet = hex_wallet(0x61);
    let id = setup_pending_seller(&pool, "app-reactivate", &wallet).await;

    // Approve.
    let approve_tx = tx_hash(100);
    chain.add_actor_tx(&approve_tx, "ACTOR_SET", &wallet, 3);
    let (status, body) = approve_req(&app, &admin, id, &approve_tx).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["public_id"], "SEL-001");

    let suspend = |tx: String| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let req = common::post_json(
                &format!("/api/admin/requests/{id}/suspend"),
                &json!({ "tx_hash": tx }),
                Some(&admin),
            );
            let (status, _, body) = common::send(&app, req).await;
            (status, body)
        }
    };
    let reactivate = |tx: String| {
        let app = app.clone();
        let admin = admin.clone();
        async move {
            let req = common::post_json(
                &format!("/api/admin/requests/{id}/reactivate"),
                &json!({ "tx_hash": tx }),
                Some(&admin),
            );
            let (status, _, body) = common::send(&app, req).await;
            (status, body)
        }
    };

    // Suspend with a removal event for another role -> mismatch.
    chain.add_actor_tx(&tx_hash(101), "ACTOR_REMOVED", &wallet, 1);
    let (status, body) = suspend(tx_hash(101)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // Suspend with the correct removal event.
    let suspend_tx = tx_hash(102);
    chain.add_actor_tx(&suspend_tx, "ACTOR_REMOVED", &wallet, 3);
    let (status, body) = suspend(suspend_tx.clone()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["status"], "suspended");
    assert_eq!(body["public_id"], "SEL-001");

    // Reusing the approval transaction hash is refused.
    let (status, body) = reactivate(approve_tx.clone()).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "tx_hash_already_used");

    // Reactivate with a removal event (wrong action) -> mismatch.
    chain.add_actor_tx(&tx_hash(103), "ACTOR_REMOVED", &wallet, 3);
    let (status, body) = reactivate(tx_hash(103)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // Reactivate with a grant event for another role -> mismatch (same role only).
    chain.add_actor_tx(&tx_hash(104), "ACTOR_SET", &wallet, 1);
    let (status, body) = reactivate(tx_hash(104)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    assert_eq!(body["message"], "tx_mismatch");

    // Reactivate with a grant event for the same wallet and same role.
    let reactivate_tx = tx_hash(105);
    chain.add_actor_tx(&reactivate_tx, "ACTOR_SET", &wallet, 3);
    let (status, body) = reactivate(reactivate_tx.clone()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["status"], "approved");
    assert_eq!(body["role"], "seller");
    assert_eq!(body["public_id"], "SEL-001");
    assert_eq!(body["tx_hash"], reactivate_tx);

    // Reactivating an approved actor is a conflict.
    chain.add_actor_tx(&tx_hash(106), "ACTOR_SET", &wallet, 3);
    let (status, body) = reactivate(tx_hash(106)).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "invalid_status");

    // Suspending again with the removal transaction already used -> hash reuse.
    chain.add_actor_tx(&tx_hash(107), "ACTOR_REMOVED", &wallet, 3);
    let (status, body) = suspend(suspend_tx).await;
    assert_eq!(status, StatusCode::CONFLICT, "{body}");
    assert_eq!(body["message"], "tx_hash_already_used");

    // The used hash check happens before the status change: still approved.
    let (status_field,): (String,) =
        sqlx::query_as("SELECT status FROM actor_requests WHERE id = $1")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
    assert_eq!(status_field, "approved");
    assert_eq!(count_rows(&pool, "used_tx_hashes").await, 3);
}

// ---------------------------------------------------------------------------
// Indexer
// ---------------------------------------------------------------------------

#[sqlx::test(migrations = "./migrations")]
async fn indexer_restart_duplicates_and_missed_blocks(pool: PgPool) {
    let chain = Arc::new(MockChain::new());
    let config = backend::config::Config {
        indexer_batch_size: 3,
        ..common::test_config()
    };
    let state: AppState =
        common::state_with_config(pool.clone(), chain.clone(), config);
    let origin_wallet = hex_wallet(0x71);

    let push = |block: u64, tx: String| {
        chain.push_log(common::history_log(
            block,
            &tx,
            0,
            "CARTON_CREATED",
            &origin_wallet,
            30,
            0,
            &common::zero_code_hash(),
            &[],
        ));
    };
    chain.set_latest(2);
    push(1, tx_hash(1));
    push(2, tx_hash(2));
    let inserted = poll_once(&state).await.expect("first poll");
    assert_eq!(inserted, 2);
    let (last,): (i64,) = sqlx::query_as("SELECT last_block FROM indexer_state WHERE id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(last, 2);
    assert_eq!(count_rows(&pool, "chain_events").await, 2);

    // New blocks arrive (4, 7, 12); batching reads them in chunks of 3 blocks.
    chain.set_latest(12);
    push(4, tx_hash(4));
    push(7, tx_hash(7));
    push(12, tx_hash(9));
    let inserted = poll_once(&state).await.expect("second poll");
    assert_eq!(inserted, 3);
    let (last,): (i64,) = sqlx::query_as("SELECT last_block FROM indexer_state WHERE id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(last, 12);
    assert_eq!(count_rows(&pool, "chain_events").await, 5);

    // Restart in the middle: saved cursor is stale and block 3 was never read.
    sqlx::query("UPDATE indexer_state SET last_block = 2 WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    push(3, tx_hash(3));
    let inserted = poll_once(&state).await.expect("resume poll");
    assert_eq!(inserted, 1, "old blocks are deduplicated, missed block 3 is added");
    assert_eq!(count_rows(&pool, "chain_events").await, 6);
    let (last,): (i64,) = sqlx::query_as("SELECT last_block FROM indexer_state WHERE id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(last, 12);

    // Poll again with no new blocks: nothing changes.
    let inserted = poll_once(&state).await.expect("idle poll");
    assert_eq!(inserted, 0);
    assert_eq!(count_rows(&pool, "chain_events").await, 6);

    // Full replay from the start (cursor -1): duplicates are ignored.
    sqlx::query("UPDATE indexer_state SET last_block = -1 WHERE id = 1")
        .execute(&pool)
        .await
        .unwrap();
    let inserted = poll_once(&state).await.expect("replay poll");
    assert_eq!(inserted, 0);
    assert_eq!(count_rows(&pool, "chain_events").await, 6);
    let (last,): (i64,) = sqlx::query_as("SELECT last_block FROM indexer_state WHERE id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(last, 12);
}
