use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use backend::app::build_router;
use backend::routes::products::content_hash;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::sync::Arc;

mod common;

fn test_app(pool: PgPool) -> Router {
    let chain = Arc::new(common::MockChain::new());
    build_router(common::state_with_config(pool, chain, common::test_config()))
}

fn get_req(path: &str, auth: Option<&common::Auth>) -> Request<Body> {
    let mut b = Request::builder().method("GET").uri(path);
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
    }
    b.body(Body::empty()).unwrap()
}

#[sqlx::test(migrations = "./migrations")]
async fn product_sheet_requires_approved_cooperative(pool: PgPool) {
    let app = test_app(pool.clone());

    // No session.
    let (status, _, _) = common::send(
        &app,
        common::post_json(
            "/api/products",
            &json!({ "name": "Huile", "description": "Argan", "origin": "Essaouira" }),
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Signed in without actor.
    let (auth, _) = common::session_for(&pool, "sub-p0", "p0@example.com").await;
    let (status, _, res) = common::send(
        &app,
        common::post_json(
            "/api/products",
            &json!({ "name": "Huile", "description": "Argan", "origin": "Essaouira" }),
            Some(&auth),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "actor_required");

    // Approved seller cannot create products.
    let (seller_auth, seller_id) =
        common::session_for(&pool, "sub-p1", "p1@example.com").await;
    common::insert_actor(
        &pool,
        seller_id,
        "seller",
        "Seller",
        "0x00000000000000000000000000000000000000a1",
        Some("SEL-001"),
        "approved",
    )
    .await;
    let (status, _, res) = common::send(
        &app,
        common::post_json(
            "/api/products",
            &json!({ "name": "Huile", "description": "Argan", "origin": "Essaouira" }),
            Some(&seller_auth),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "cooperative_only");
}

#[sqlx::test(migrations = "./migrations")]
async fn product_sheet_create_is_content_addressed_and_public(pool: PgPool) {
    let app = test_app(pool.clone());
    let (auth, user_id) = common::session_for(&pool, "sub-p2", "p2@example.com").await;
    common::insert_actor(
        &pool,
        user_id,
        "cooperative",
        "Coop Atlas",
        "0x00000000000000000000000000000000000000a2",
        Some("COOP-001"),
        "approved",
    )
    .await;

    let body = json!({
        "name": "  Huile d'argan  ",
        "description": "  Premiere pression  ",
        "origin": "  Essaouira  "
    });
    let (status, _, sheet) =
        common::send(&app, common::post_json("/api/products", &body, Some(&auth))).await;
    assert_eq!(status, StatusCode::CREATED, "{sheet}");
    let expected = content_hash("Huile d'argan", "Premiere pression", "Essaouira");
    assert_eq!(sheet["content_hash"], expected.as_str());
    assert_eq!(sheet["name"], "Huile d'argan");
    assert_eq!(sheet["origin"], "Essaouira");

    // Same content again returns the same row with 200, no duplicate.
    let (status, _, again) =
        common::send(&app, common::post_json("/api/products", &body, Some(&auth))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(again["id"], sheet["id"]);

    // Changed content gives a new hash (new version), old sheet stays.
    let changed = json!({
        "name": "Huile d'argan",
        "description": "Deuxieme pression",
        "origin": "Essaouira"
    });
    let (status, _, v2) =
        common::send(&app, common::post_json("/api/products", &changed, Some(&auth))).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_ne!(v2["content_hash"], sheet["content_hash"]);

    // Public list for this cooperative shows both versions, newest first.
    let (status, _, listed) = common::send(
        &app,
        get_req(
            "/api/products?cooperative=0x00000000000000000000000000000000000000a2",
            None,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{listed}");
    assert_eq!(listed["products"].as_array().unwrap().len(), 2);
    let (status, _, res) = common::send(&app, get_req("/api/products?cooperative=nope", None)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_address");

    // Public lookup needs no session.
    let (status, _, found) =
        common::send(&app, get_req(&format!("/api/products/{expected}"), None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(found["name"], "Huile d'argan");

    // Invalid hash and unknown hash.
    let (status, _, res) = common::send(&app, get_req("/api/products/0x1234", None)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_hash");
    let unknown = format!("0x{}", "ab".repeat(32));
    let (status, _, res) =
        common::send(&app, get_req(&format!("/api/products/{unknown}"), None)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(res["message"], "product_not_found");
}

#[sqlx::test(migrations = "./migrations")]
async fn product_sheet_validation(pool: PgPool) {
    let app = test_app(pool.clone());
    let (auth, user_id) = common::session_for(&pool, "sub-p3", "p3@example.com").await;
    common::insert_actor(
        &pool,
        user_id,
        "cooperative",
        "Coop",
        "0x00000000000000000000000000000000000000a3",
        Some("COOP-002"),
        "approved",
    )
    .await;

    for (body, expected) in [
        (json!({ "name": "  ", "description": "x", "origin": "y" }), "invalid_name"),
        (json!({ "name": "x".repeat(121), "description": "x", "origin": "y" }), "invalid_name"),
        (json!({ "name": "n", "description": "x".repeat(2001), "origin": "y" }), "invalid_description"),
        (json!({ "name": "n", "description": "x", "origin": " " }), "invalid_origin"),
        (json!({ "name": "n", "description": "x", "origin": "y".repeat(121) }), "invalid_origin"),
    ] {
        let (status, _, res) =
            common::send(&app, common::post_json("/api/products", &body, Some(&auth))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{res}");
        assert_eq!(res["message"], expected);
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn actors_list_is_public_and_hides_emails(pool: PgPool) {
    let app = test_app(pool.clone());

    let (coop_auth, coop_id) = common::session_for(&pool, "sub-a1", "coop@example.com").await;
    common::insert_actor(
        &pool,
        coop_id,
        "cooperative",
        "Coop Atlas",
        "0x00000000000000000000000000000000000000b1",
        Some("COOP-001"),
        "approved",
    )
    .await;

    let (_, trn_id) = common::session_for(&pool, "sub-a2", "trn@example.com").await;
    common::insert_actor(
        &pool,
        trn_id,
        "transporter",
        "Trans Sahara",
        "0x00000000000000000000000000000000000000b2",
        Some("TRN-001"),
        "approved",
    )
    .await;

    let (_, pending_id) = common::session_for(&pool, "sub-a3", "pending@example.com").await;
    common::insert_actor(
        &pool,
        pending_id,
        "seller",
        "Pending Seller",
        "0x00000000000000000000000000000000000000b3",
        None,
        "pending",
    )
    .await;

    let (_, rejected_id) = common::session_for(&pool, "sub-a4", "rejected@example.com").await;
    common::insert_actor(
        &pool,
        rejected_id,
        "seller",
        "Rejected Seller",
        "0x00000000000000000000000000000000000000b4",
        None,
        "rejected",
    )
    .await;

    let (status, _, body) = common::send(&app, get_req("/api/actors", None)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let actors = body["actors"].as_array().unwrap();
    assert_eq!(actors.len(), 2);
    assert!(actors.iter().all(|a| a.get("email").is_none()));
    assert_eq!(actors[0]["public_id"], "COOP-001");
    assert_eq!(actors[1]["public_id"], "TRN-001");

    // Role filter.
    let (status, _, body) = common::send(&app, get_req("/api/actors?role=transporter", None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["actors"].as_array().unwrap().len(), 1);
    assert_eq!(body["actors"][0]["business_name"], "Trans Sahara");

    let (status, _, res) = common::send(&app, get_req("/api/actors?role=boss", None)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_role");

    // Unused variable silence.
    let _ = coop_auth;
}
