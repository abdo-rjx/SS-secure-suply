use std::net::SocketAddr;

use axum::extract::connect_info::MockConnectInfo;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::{header, HeaderName, HeaderValue, Method};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::auth::session::{cookie_value, csrf_matches, load_session_user, COOKIE_SID, CSRF_HEADER};
use crate::error::AppError;
use crate::routes::{actors, admin, auth, codes, customer, onboarding, products, verify, wallet};
use crate::state::AppState;

pub async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok" }))
}

/// CSRF protection: every state-changing request with a session must send
/// `X-CSRF-Token` equal to the token stored in that session. The Google login
/// route is the only state-changing route without a session yet.
pub async fn csrf_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let mutating = matches!(
        *req.method(),
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    );
    if mutating && req.uri().path() != "/api/auth/google" {
        if let Some(token) = cookie_value(req.headers(), COOKIE_SID) {
            if let Some(current) = load_session_user(&state.pool, &token).await? {
                let provided = req
                    .headers()
                    .get(CSRF_HEADER)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("");
                if !csrf_matches(provided, &current.csrf_token) {
                    return Err(AppError::forbidden("csrf_failed"));
                }
            }
        }
    }
    Ok(next.run(req).await)
}

/// Rate limit for the public routes, per client IP. `POST /api/verify` and the
/// public `POST /api/reports` (anonymous write + chain reads) each have their own
/// bucket and share the configured `VERIFY_RATE_LIMIT` value.
pub async fn verify_rate_limit(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let path = req.uri().path();
    if req.method() == Method::POST && (path == "/api/verify" || path == "/api/reports") {
        let ip = req
            .extensions()
            .get::<ConnectInfo<SocketAddr>>()
            .map(|c| c.0.ip().to_string())
            .or_else(|| {
                req.extensions()
                    .get::<MockConnectInfo<SocketAddr>>()
                    .map(|c| c.0.ip().to_string())
            })
            .unwrap_or_else(|| "unknown".to_string());
        let key = if path == "/api/reports" {
            format!("reports:{ip}")
        } else {
            ip
        };
        state
            .rate_limiter
            .check(&key, state.config.verify_rate_limit)?;
    }
    Ok(next.run(req).await)
}

pub fn build_router(state: AppState) -> Router {
    let origin = state
        .config
        .site_url
        .trim_end_matches('/')
        .parse::<HeaderValue>()
        .expect("SITE_URL must be a valid header value");
    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::exact(origin))
        .allow_credentials(true)
        .allow_methods([Method::GET, Method::POST])
        .allow_headers([header::CONTENT_TYPE, HeaderName::from_static(CSRF_HEADER)]);

    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/google", post(auth::google_login))
        .route("/api/auth/me", get(auth::me))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/wallet/nonce", post(wallet::nonce))
        .route("/api/wallet/verify", post(wallet::verify))
        .route("/api/onboarding", post(onboarding::apply))
        .route("/api/codes/generate", post(codes::generate))
        .route("/api/products", post(products::create).get(products::list))
        .route("/api/products/{hash}", get(products::get))
        .route("/api/actors", get(actors::list))
        .route("/api/verify", post(verify::verify))
        .route(
            "/api/customer/saved",
            post(customer::save_product).get(customer::list_saved),
        )
        .route("/api/reports", post(customer::create_report))
        .route("/api/cooperative/reports", get(customer::cooperative_reports))
        .route("/api/cooperative/alerts", get(customer::cooperative_alerts))
        .route("/api/admin/requests", get(admin::list))
        .route("/api/admin/requests/{id}/approve", post(admin::approve))
        .route("/api/admin/requests/{id}/reject", post(admin::reject))
        .route("/api/admin/requests/{id}/suspend", post(admin::suspend))
        .route("/api/admin/requests/{id}/reactivate", post(admin::reactivate))
        .layer(middleware::from_fn_with_state(state.clone(), verify_rate_limit))
        .layer(middleware::from_fn_with_state(state.clone(), csrf_middleware))
        .layer(cors)
        .with_state(state)
}

// Silence unused import warning when IntoResponse is used by callers of this module.
#[allow(dead_code)]
fn _assert_into_response<T: IntoResponse>() {}
