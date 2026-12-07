//! Stream database and FFmpeg resolver module
//!
//! Provides SQLite state initialization (`DvrDatabase`) used across channel sync,
//! EPG streaming, TVMaze calendar tracking, and bundled FFmpeg discovery.

pub mod database;
pub mod models;

use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::RwLock;
use tracing::{error, info};
use tracing_subscriber;

use crate::dvr::database::DvrDatabase;

/// Information about the currently playing stream
#[derive(Clone, Debug, Default)]
pub struct PlayingStream {
    pub source_id: Option<String>,
    pub channel_id: Option<String>,
    pub channel_name: Option<String>,
    pub stream_url: Option<String>,
    pub is_playing: bool,
}

/// Shared application database state
#[derive(Clone)]
pub struct DvrState {
    pub db: Arc<DvrDatabase>,
    pub playing_stream: Arc<RwLock<PlayingStream>>,
}

unsafe impl Send for DvrState {}
unsafe impl Sync for DvrState {}

impl DvrState {
    /// Initialize the SQLite database state
    pub async fn new(app_handle: tauri::AppHandle) -> anyhow::Result<Self> {
        info!("Initializing database state...");

        let db = match DvrDatabase::new(&app_handle) {
            Ok(db) => Arc::new(db),
            Err(e) => {
                error!("Failed to create DvrDatabase: {}", e);
                return Err(e);
            }
        };

        let tvmaze_db = db.clone();
        tokio::spawn(async move {
            crate::tvmaze::run_background_sync(tvmaze_db).await;
        });

        Ok(Self {
            db,
            playing_stream: Arc::new(RwLock::new(PlayingStream::default())),
        })
    }

    pub async fn set_playing_stream(&self, stream: PlayingStream) {
        let mut playing = self.playing_stream.write().await;
        *playing = stream;
    }

    pub async fn get_playing_stream(&self) -> PlayingStream {
        self.playing_stream.read().await.clone()
    }
}

/// Resolve the bundled or system FFmpeg binary across Windows, macOS (Apple Silicon & Intel), and Linux.
pub fn find_ffmpeg(app_handle: &tauri::AppHandle) -> anyhow::Result<PathBuf> {
    use tauri::Manager;

    #[cfg(target_os = "windows")]
    let sidecar_names: &[&str] = &[
        "ffmpeg.exe",
        "ffmpeg-x86_64-pc-windows-msvc.exe",
        "ffmpeg-aarch64-pc-windows-msvc.exe",
    ];
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    let sidecar_names: &[&str] = &["ffmpeg-aarch64-apple-darwin", "ffmpeg"];
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    let sidecar_names: &[&str] = &["ffmpeg-x86_64-apple-darwin", "ffmpeg"];
    #[cfg(target_os = "linux")]
    let sidecar_names: &[&str] = &[
        "ffmpeg-x86_64-unknown-linux-gnu",
        "ffmpeg-aarch64-unknown-linux-gnu",
        "ffmpeg",
    ];
    #[cfg(not(any(
        target_os = "windows",
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        target_os = "linux"
    )))]
    let sidecar_names: &[&str] = &["ffmpeg"];

    // 1. Check executable directory (Tauri sidecars sit next to the main binary)
    if let Ok(exe_dir) = std::env::current_exe() {
        if let Some(dir) = exe_dir.parent() {
            for name in sidecar_names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Ok(candidate);
                }
            }
        }
    }

    // 2. Check bundled resources/bin fallback
    if let Ok(resource_dir) = app_handle.path().resource_dir() {
        let bin_dir = resource_dir.join("bin");
        for name in sidecar_names {
            let candidate = bin_dir.join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    // 3. Check development path inside src-tauri/bin
    #[cfg(debug_assertions)]
    {
        let dev_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("bin");
        for name in sidecar_names {
            let candidate = dev_bin.join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    // 4. Fallback to system PATH and standard Homebrew locations on macOS
    let ffmpeg = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    if let Ok(path) = which::which(ffmpeg) {
        return Ok(path);
    }

    #[cfg(target_os = "macos")]
    {
        for p in ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"] {
            let candidate = PathBuf::from(p);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }

    Err(anyhow::anyhow!(
        "FFmpeg not found. Please install FFmpeg or ensure it's bundled with the app."
    ))
}

/// Initialize tracing logging for backend operations.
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
