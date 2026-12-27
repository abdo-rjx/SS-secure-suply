use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub google_sub: Option<String>,
    pub email: String,
    pub name: Option<String>,
    pub wallet_address: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserView {
    pub id: Uuid,
    pub email: String,
    pub name: Option<String>,
    pub wallet_address: Option<String>,
    pub created_at: DateTime<Utc>,
}

impl From<UserRow> for UserView {
    fn from(u: UserRow) -> Self {
        Self {
            id: u.id,
            email: u.email,
            name: u.name,
            wallet_address: u.wallet_address,
            created_at: u.created_at,
        }
    }
}

#[derive(Debug, Clone, FromRow, Serialize)]
pub struct ActorRow {
    pub id: i64,
    pub user_id: Uuid,
    pub role: String,
    pub business_name: String,
    pub wallet_address: String,
    pub status: String,
    pub public_id: Option<String>,
    pub reject_reason: Option<String>,
    pub tx_hash: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub reviewed_by: Option<Uuid>,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminActorView {
    pub id: i64,
    pub user_id: Uuid,
    pub email: String,
    pub role: String,
    pub business_name: String,
    pub wallet_address: String,
    pub status: String,
    pub public_id: Option<String>,
    pub reject_reason: Option<String>,
    pub tx_hash: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub reviewed_by: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct GoogleLoginRequest {
    pub id_token: String,
}

#[derive(Debug, Deserialize)]
pub struct SignupRequest {
    pub name: String,
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct MeResponse {
    pub user: UserView,
    pub actor: Option<ActorRow>,
    pub is_admin: bool,
    pub csrf_token: String,
}

#[derive(Debug, Deserialize)]
pub struct WalletNonceRequest {
    pub address: String,
}

#[derive(Debug, Serialize)]
pub struct WalletNonceResponse {
    pub address: String,
    pub nonce: String,
    pub message: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct WalletVerifyRequest {
    pub address: String,
    pub signature: String,
}

#[derive(Debug, Deserialize)]
pub struct OnboardingRequest {
    pub role: String,
    pub business_name: String,
}

#[derive(Debug, Deserialize)]
pub struct TxHashRequest {
    pub tx_hash: String,
}

#[derive(Debug, Deserialize)]
pub struct RejectRequest {
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AdminListQuery {
    pub status: Option<String>,
}
