pub mod app;
pub mod auth {
    pub mod google;
    pub mod session;
}
pub mod config;
pub mod error;
pub mod models;
pub mod routes {
    pub mod admin;
    pub mod auth;
    pub mod onboarding;
    pub mod wallet;
}
pub mod state;
pub mod wallet_msg;
