use backend::app::build_router;
use backend::config::Config;
use backend::state::AppState;
use sqlx::postgres::PgPoolOptions;

#[tokio::main]
async fn main() {
    // Load .env for local development if it exists. Real environment variables win.
    let _ = dotenvy::dotenv();

    if let Err(err) = run().await {
        eprintln!("fatal: {err}");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), String> {
    let config = Config::from_env()?;
    let port: u16 = match std::env::var("PORT") {
        Ok(v) if !v.trim().is_empty() => v
            .trim()
            .parse()
            .map_err(|_| "PORT must be a number".to_string())?,
        _ => 8080,
    };

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(std::time::Duration::from_secs(5))
        .connect(&config.database_url)
        .await
        .map_err(|e| format!("cannot connect to database: {e}"))?;

    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .map_err(|e| format!("migration failed: {e}"))?;

    let state = AppState::new(pool, config);
    let indexer_state = state.clone();
    tokio::spawn(async move {
        backend::indexer::run_loop(indexer_state).await;
    });

    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|e| format!("cannot bind 127.0.0.1:{port}: {e}"))?;
    eprintln!("backend listening on http://127.0.0.1:{port}");
    axum::serve(
        listener,
        build_router(state).into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await
    .map_err(|e| format!("server error: {e}"))
}
