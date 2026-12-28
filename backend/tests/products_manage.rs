// Product management by a cooperative: edit, delete (unused only), archive and
// restore (used products), with owner-only, CSRF and pending-carton checks.
mod common;

use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use axum::Router;
use backend::chain::CartonInfo;
use backend::routes::products::content_hash;
use serde_json::{json, Value};
use sqlx::PgPool;

const COOP_WALLET: &str = "0x00000000000000000000000000000000000000a2";
const OTHER_WALLET: &str = "0x00000000000000000000000000000000000000b2";

fn test_app(pool: PgPool) -> (Router, Arc<common::MockChain>) {
    let chain = Arc::new(common::MockChain::new());
    (
        common::app_with_chain(pool, chain.clone()),
        chain,
    )
}

fn req(
    method: &str,
    path: &str,
    body: Option<&Value>,
    auth: Option<&common::Auth>,
    csrf: bool,
) -> Request<Body> {
    let mut b = Request::builder().method(method).uri(path);
    if body.is_some() {
        b = b.header("content-type", "application/json");
    }
    if let Some(a) = auth {
        b = b.header("cookie", a.cookie_header());
        if csrf {
            b = b.header("x-csrf-token", &a.csrf);
        }
    }
    b.body(match body {
        Some(v) => Body::from(serde_json::to_vec(v).unwrap()),
        None => Body::empty(),
    })
    .unwrap()
}

async fn approved_coop(
    pool: &PgPool,
    sub: &str,
    email: &str,
    wallet: &str,
    name: &str,
    public_id: &str,
) -> common::Auth {
    let (auth, user_id) = common::session_for(pool, sub, email).await;
    common::insert_actor(
        pool, user_id, "cooperative", name, wallet, Some(public_id), "approved",
    )
    .await;
    auth
}

async fn create_sheet(app: &Router, auth: &common::Auth, name: &str) -> Value {
    let body = json!({ "name": name, "description": "desc", "origin": "Essaouira" });
    let (status, _, sheet) =
        common::send(app, common::post_json("/api/products", &body, Some(auth))).await;
    assert_eq!(status, StatusCode::CREATED, "{sheet}");
    sheet
}

fn carton_for(id: u64, product_hash: &str, owner: &str) -> CartonInfo {
    CartonInfo {
        id,
        product_hash: product_hash.to_string(),
        origin: owner.to_string(),
        owner: owner.to_string(),
        state: 0,
        activated: false,
    }
}

#[sqlx::test(migrations = "./migrations")]
async fn product_management_requires_owner_and_csrf(pool: PgPool) {
    let (app, _chain) = test_app(pool.clone());
    let owner = approved_coop(
        &pool, "sub-m1", "m1@example.com", COOP_WALLET, "Coop A", "COOP-001",
    )
    .await;
    let other = approved_coop(
        &pool, "sub-m2", "m2@example.com", OTHER_WALLET, "Coop B", "COOP-002",
    )
    .await;
    let (seller, seller_id) = common::session_for(&pool, "sub-m3", "m3@example.com").await;
    common::insert_actor(
        &pool,
        seller_id,
        "seller",
        "Seller",
        "0x00000000000000000000000000000000000000c2",
        Some("SEL-001"),
        "approved",
    )
    .await;

    let sheet = create_sheet(&app, &owner, "Huile d'argan").await;
    let id = sheet["id"].as_i64().unwrap();
    let edit = json!({ "name": "Huile modifiée", "description": "desc", "origin": "Essaouira" });

    // No session.
    let (status, _, _) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), None, false),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _, _) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, None, false),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Approved seller: cooperative only.
    let (status, _, res) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), Some(&seller), true),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "cooperative_only");

    // Another cooperative: owner only, for edit, delete, archive and restore.
    let (status, _, res) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), Some(&other), true),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "product_not_owner");
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&other), true),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "product_not_owner");
    let (status, _, res) = common::send(
        &app,
        req(
            "POST",
            &format!("/api/products/{id}/archive"),
            Some(&json!({})),
            Some(&other),
            true,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "product_not_owner");
    let (status, _, res) = common::send(
        &app,
        req(
            "POST",
            &format!("/api/products/{id}/restore"),
            Some(&json!({})),
            Some(&other),
            true,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "product_not_owner");

    // Owner without CSRF token: refused.
    let (status, _, res) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), Some(&owner), false),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "csrf_failed");
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), false),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(res["message"], "csrf_failed");

    // The sheet is untouched.
    let (status, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(listed["products"][0]["name"], "Huile d'argan");
    let _ = seller;
}

#[sqlx::test(migrations = "./migrations")]
async fn unused_product_is_edited_in_place_and_really_deleted(pool: PgPool) {
    let (app, _chain) = test_app(pool.clone());
    let owner = approved_coop(
        &pool, "sub-u1", "u1@example.com", COOP_WALLET, "Coop A", "COOP-001",
    )
    .await;
    let sheet = create_sheet(&app, &owner, "Huile d'argan").await;
    let id = sheet["id"].as_i64().unwrap();
    let old_hash = sheet["content_hash"].as_str().unwrap().to_string();
    assert_eq!(sheet["used"], false);

    // Edit an unused sheet: same row, new content and new hash.
    let edit = json!({
        "name": "Huile d'argan bio",
        "description": "Nouvelle description",
        "origin": "Essaouira"
    });
    let (status, _, updated) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{updated}");
    assert_eq!(updated["id"], sheet["id"]);
    assert_eq!(updated["name"], "Huile d'argan bio");
    let new_hash = content_hash("Huile d'argan bio", "Nouvelle description", "Essaouira");
    assert_eq!(updated["content_hash"], new_hash.as_str());
    assert_ne!(new_hash, old_hash);

    let (status, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(listed["products"].as_array().unwrap().len(), 1);
    let (status, _, _) =
        common::send(&app, req("GET", &format!("/api/products/{old_hash}"), None, None, false)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, found) =
        common::send(&app, req("GET", &format!("/api/products/{new_hash}"), None, None, false)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(found["name"], "Huile d'argan bio");

    // Validation still applies on edit.
    let bad = json!({ "name": "  ", "description": "x", "origin": "y" });
    let (status, _, res) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&bad), Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(res["message"], "invalid_name");

    // Real delete of an unused sheet.
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert_eq!(res["deleted"], true);
    let (status, _, _) =
        common::send(&app, req("GET", &format!("/api/products/{new_hash}"), None, None, false)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(listed["products"].as_array().unwrap().len(), 0);
    // Deleting again: not found.
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(res["message"], "product_not_found");
}

#[sqlx::test(migrations = "./migrations")]
async fn used_product_refuses_delete_and_can_be_archived_and_restored(pool: PgPool) {
    let (app, chain) = test_app(pool.clone());
    let owner = approved_coop(
        &pool, "sub-a1", "a1@example.com", COOP_WALLET, "Coop A", "COOP-001",
    )
    .await;
    let sheet = create_sheet(&app, &owner, "Huile d'argan").await;
    let id = sheet["id"].as_i64().unwrap();
    let hash = sheet["content_hash"].as_str().unwrap().to_string();
    chain.set_carton(carton_for(1, &hash, COOP_WALLET));

    // Listed as used.
    let (_, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(listed["products"][0]["used"], true);

    // Delete refused: used by a carton.
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{res}");
    assert_eq!(res["message"], "product_in_use");

    // Archive: hidden from the default list (new carton creation) ...
    let (status, _, archived) = common::send(
        &app,
        req(
            "POST",
            &format!("/api/products/{id}/archive"),
            Some(&json!({})),
            Some(&owner),
            true,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{archived}");
    assert!(archived["archived_at"].is_string());

    let (_, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(listed["products"].as_array().unwrap().len(), 0);

    // ... still listed with include_archived ...
    let (_, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}&include_archived=1"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(listed["products"].as_array().unwrap().len(), 1);
    assert!(listed["products"][0]["archived_at"].is_string());

    // ... and still resolvable by hash for verification and history.
    let (status, _, found) =
        common::send(&app, req("GET", &format!("/api/products/{hash}"), None, None, false)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(found["name"], "Huile d'argan");
    assert!(found["archived_at"].is_string());

    // Delete still refused while archived (it is still used).
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "product_in_use");

    // Restore: visible again for new cartons.
    let (status, _, restored) = common::send(
        &app,
        req(
            "POST",
            &format!("/api/products/{id}/restore"),
            Some(&json!({})),
            Some(&owner),
            true,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{restored}");
    assert!(restored["archived_at"].is_null());
    let (_, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(listed["products"].as_array().unwrap().len(), 1);
}

#[sqlx::test(migrations = "./migrations")]
async fn editing_a_used_product_creates_a_new_version_and_archives_the_old_one(pool: PgPool) {
    let (app, chain) = test_app(pool.clone());
    let owner = approved_coop(
        &pool, "sub-v1", "v1@example.com", COOP_WALLET, "Coop A", "COOP-001",
    )
    .await;
    let sheet = create_sheet(&app, &owner, "Huile d'argan").await;
    let old_id = sheet["id"].as_i64().unwrap();
    let old_hash = sheet["content_hash"].as_str().unwrap().to_string();
    chain.set_carton(carton_for(1, &old_hash, COOP_WALLET));

    let edit = json!({
        "name": "Huile d'argan premium",
        "description": "desc",
        "origin": "Essaouira"
    });
    let (status, _, new_sheet) = common::send(
        &app,
        req("PUT", &format!("/api/products/{old_id}"), Some(&edit), Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{new_sheet}");
    let new_hash = content_hash("Huile d'argan premium", "desc", "Essaouira");
    assert_eq!(new_sheet["content_hash"], new_hash.as_str());
    assert_ne!(new_sheet["id"], sheet["id"]);
    assert!(new_sheet["archived_at"].is_null());
    assert_eq!(new_sheet["used"], false);

    // Old cartons still resolve to the old version for verification and history.
    let (status, _, old_found) =
        common::send(&app, req("GET", &format!("/api/products/{old_hash}"), None, None, false)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(old_found["name"], "Huile d'argan");
    assert!(old_found["archived_at"].is_string());

    // Default list hides the archived old version and shows the new one.
    let (_, _, listed) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}"),
            None,
            None,
            false,
        ),
    )
    .await;
    let arr = listed["products"].as_array().unwrap();
    assert_eq!(arr.len(), 1);
    assert_eq!(arr[0]["name"], "Huile d'argan premium");
    let (_, _, all) = common::send(
        &app,
        req(
            "GET",
            &format!("/api/products?cooperative={COOP_WALLET}&include_archived=1"),
            None,
            None,
            false,
        ),
    )
    .await;
    assert_eq!(all["products"].as_array().unwrap().len(), 2);
}

#[sqlx::test(migrations = "./migrations")]
async fn delete_is_refused_while_a_carton_creation_is_pending(pool: PgPool) {
    let (app, _chain) = test_app(pool.clone());
    let owner = approved_coop(
        &pool, "sub-p1", "p1@example.com", COOP_WALLET, "Coop A", "COOP-001",
    )
    .await;
    let sheet = create_sheet(&app, &owner, "Produit en cours").await;
    let id = sheet["id"].as_i64().unwrap();
    let hash = sheet["content_hash"].as_str().unwrap().to_string();

    // Generating codes for this product marks a carton creation as pending.
    let (status, _, gen) = common::send(
        &app,
        common::post_json(
            "/api/codes/generate",
            &json!({ "count": 2, "product_hash": hash }),
            Some(&owner),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{gen}");
    assert_eq!(gen["codes"].as_array().unwrap().len(), 2);

    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{res}");
    assert_eq!(res["message"], "carton_creation_pending");

    // Editing in place is refused too while the creation is pending.
    let edit = json!({ "name": "Autre nom", "description": "desc", "origin": "Essaouira" });
    let (status, _, res) = common::send(
        &app,
        req("PUT", &format!("/api/products/{id}"), Some(&edit), Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "carton_creation_pending");

    // Archiving stays possible, and deleting is still refused.
    let (status, _, _) = common::send(
        &app,
        req(
            "POST",
            &format!("/api/products/{id}/archive"),
            Some(&json!({})),
            Some(&owner),
            true,
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(res["message"], "carton_creation_pending");

    // Once the pending creation has expired, delete works.
    sqlx::query("UPDATE pending_carton_creations SET expires_at = now() - interval '1 minute'")
        .execute(&pool)
        .await
        .unwrap();
    let (status, _, res) = common::send(
        &app,
        req("DELETE", &format!("/api/products/{id}"), None, Some(&owner), true),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{res}");
    assert_eq!(res["deleted"], true);
}
