// Terminal account management. No web route can create an admin account or
// reset a password.
//
//   manage create-admin --email <email> [--name <name>] --password-stdin
//   manage reset-password --email <email> --password-stdin
//
// The password is read from stdin (the shell scripts ask for it with a hidden
// prompt). It is hashed with Argon2id, never printed and never logged.
use std::io::Read;

use backend::passwords::{hash_password, normalize_email, normalize_user_name};
use sqlx::postgres::PgPoolOptions;

fn die(msg: &str) -> ! {
    eprintln!("ERROR: {msg}");
    std::process::exit(1);
}

fn read_password_stdin() -> String {
    let mut buf = String::new();
    if let Err(err) = std::io::stdin().read_to_string(&mut buf) {
        die(&format!("cannot read password from stdin: {err}"));
    }
    buf.trim_end_matches(['\r', '\n']).to_string()
}

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || args[0] == "-h" || args[0] == "--help" {
        eprintln!("Usage: manage <create-admin|reset-password> --email <email> [--name <name>] --password-stdin");
        std::process::exit(if args.is_empty() { 1 } else { 0 });
    }
    let command = args[0].clone();
    let mut email: Option<String> = None;
    let mut name: Option<String> = None;
    let mut password_stdin = false;
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--email" => {
                i += 1;
                email = args.get(i).cloned();
            }
            "--name" => {
                i += 1;
                name = args.get(i).cloned();
            }
            "--password-stdin" => password_stdin = true,
            other => die(&format!("unknown argument: {other}")),
        }
        i += 1;
    }
    if !password_stdin {
        die("--password-stdin is required (use scripts/create-admin.sh or scripts/reset-password.sh)");
    }
    let raw_email = email.unwrap_or_else(|| die("--email is required"));
    let email = match normalize_email(&raw_email) {
        Ok(v) => v,
        Err(_) => die("invalid email address"),
    };
    let password = read_password_stdin();
    if password.chars().count() < backend::passwords::MIN_PASSWORD_CHARS {
        die(&format!(
            "password must contain at least {} characters",
            backend::passwords::MIN_PASSWORD_CHARS
        ));
    }
    if password.len() > backend::passwords::MAX_PASSWORD_BYTES {
        die("password is too long");
    }

    let database_url = std::env::var("DATABASE_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| die("DATABASE_URL is not set"));
    let pool = PgPoolOptions::new()
        .max_connections(2)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect(&database_url)
        .await
        .unwrap_or_else(|e| die(&format!("cannot connect to database: {e}")));
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .unwrap_or_else(|e| die(&format!("migration failed: {e}")));

    match command.as_str() {
        "create-admin" => {
            let display_name = normalize_user_name(name.as_deref().unwrap_or("Administrateur"))
                .unwrap_or_else(|_| "Administrateur".to_string());
            let existing: Option<(Option<String>, Option<String>)> = sqlx::query_as(
                "SELECT google_sub, password_hash FROM users WHERE email = $1",
            )
            .bind(&email)
            .fetch_optional(&pool)
            .await
            .unwrap_or_else(|e| die(&format!("database error: {e}")));
            if let Some((google_sub, password_hash)) = existing {
                if password_hash.is_some() {
                    die(&format!(
                        "an account already exists for {email}. Use scripts/reset-password.sh to change its password."
                    ));
                }
                if google_sub.is_some() {
                    die(&format!(
                        "{email} is already a Google account. Sign in with Google; do not merge accounts."
                    ));
                }
            }
            let hash = match hash_password(&password) {
                Ok(h) => h,
                Err(_) => die("password hashing failed"),
            };
            sqlx::query(
                "INSERT INTO users (google_sub, email, name, password_hash) VALUES (NULL, $1, $2, $3)",
            )
            .bind(&email)
            .bind(&display_name)
            .bind(&hash)
            .execute(&pool)
            .await
            .unwrap_or_else(|e| die(&format!("insert failed: {e}")));
            println!("Admin account created for {email} (Argon2id password).");
        }
        "reset-password" => {
            let existing: Option<(uuid::Uuid, Option<String>, Option<String>)> = sqlx::query_as(
                "SELECT id, google_sub, password_hash FROM users WHERE email = $1",
            )
            .bind(&email)
            .fetch_optional(&pool)
            .await
            .unwrap_or_else(|e| die(&format!("database error: {e}")));
            let Some((user_id, google_sub, password_hash)) = existing else {
                die(&format!("no account found for {email}"));
            };
            if google_sub.is_some() && password_hash.is_none() {
                die(&format!(
                    "{email} is a Google-only account; there is no password to reset and accounts are never merged."
                ));
            }
            let hash = match hash_password(&password) {
                Ok(h) => h,
                Err(_) => die("password hashing failed"),
            };
            let mut tx = pool
                .begin()
                .await
                .unwrap_or_else(|e| die(&format!("database error: {e}")));
            sqlx::query("UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2")
                .bind(&hash)
                .bind(user_id)
                .execute(&mut *tx)
                .await
                .unwrap_or_else(|e| die(&format!("update failed: {e}")));
            // All existing sessions are ended after a password reset.
            sqlx::query("DELETE FROM sessions WHERE user_id = $1")
                .bind(user_id)
                .execute(&mut *tx)
                .await
                .unwrap_or_else(|e| die(&format!("database error: {e}")));
            tx.commit()
                .await
                .unwrap_or_else(|e| die(&format!("commit failed: {e}")));
            println!("Password reset for {email}. Existing sessions were signed out.");
        }
        other => die(&format!("unknown command: {other}")),
    }
}

