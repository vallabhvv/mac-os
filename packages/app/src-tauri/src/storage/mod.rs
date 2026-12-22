//! Local storage module
//!
//! Owns the app's SQLite database (channels, programs, VOD, TV calendar, ...)
//! and the background tasks that keep it fresh.

pub mod database;


use std::sync::Arc;
use tracing::info;

use crate::storage::database::AppDatabase;

/// Shared state for database operations
#[derive(Clone)]
pub struct DbState {
    pub db: Arc<AppDatabase>,
}

impl DbState {
    /// Open the database (connection pool + schema migrations).
    pub async fn new(app_handle: tauri::AppHandle) -> anyhow::Result<Self> {
        info!("Opening app database...");
        let db = Arc::new(AppDatabase::new(&app_handle)?);
        info!("App database initialized");
        Ok(Self { db })
    }

    /// Start background tasks that depend on the database.
    pub async fn start_background_tasks(&self) -> anyhow::Result<()> {
        // TVMaze 24h background sync (TV Calendar)
        let tvmaze_db = self.db.clone();
        tokio::spawn(async move {
            crate::tvmaze::run_background_sync(tvmaze_db).await;
        });
        info!("TVMaze background sync task started");
        Ok(())
    }
}

/// Initialize tracing output.
///
/// When debug_logging is false, SQLX and other verbose logs are suppressed
pub fn init_logging(debug_logging: bool) {
    use tracing_subscriber::{fmt, EnvFilter};

    let filter = if debug_logging {
        EnvFilter::new("debug")
    } else {
        EnvFilter::new("info,sqlx=warn")
    };

    let subscriber = fmt()
        .with_target(true)
        .with_level(true)
        .with_thread_ids(true)
        .with_file(true)
        .with_line_number(true)
        .with_env_filter(filter)
        .finish();

    let _ = tracing::subscriber::set_global_default(subscriber);
}
