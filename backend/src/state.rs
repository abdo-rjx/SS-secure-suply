use std::sync::Arc;

use sqlx::PgPool;

use crate::auth::google::GoogleVerifier;
use crate::config::Config;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: Arc<Config>,
    pub google: Arc<GoogleVerifier>,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config) -> Self {
        let google = GoogleVerifier::new(
            config.google_client_id.clone(),
            config.google_jwks_url.clone(),
        );
        Self {
            pool,
            config: Arc::new(config),
            google: Arc::new(google),
        }
    }
}
