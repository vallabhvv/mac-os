//! Locates the FFmpeg binary (bundled sidecar first, then PATH).

use anyhow::Result;
use std::path::PathBuf;

/// Find FFmpeg binary
pub fn find_ffmpeg(app_handle: &tauri::AppHandle) -> Result<PathBuf> {
    use tauri::Manager;

    // First try to resolve as a sidecar (bundled external binary)
    // Sidecars are placed in the same directory as the main executable
    if let Ok(exe_dir) = std::env::current_exe() {
        if let Some(dir) = exe_dir.parent() {
            let sidecar_name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
            let sidecar_path = dir.join(sidecar_name);
            if sidecar_path.exists() {
                return Ok(sidecar_path);
            }

            // Also check for platform-specific names (tauri bundles with target triple)
            #[cfg(target_os = "windows")]
            let platform_ffmpeg = dir.join("ffmpeg-x86_64-pc-windows-msvc.exe");
            #[cfg(target_os = "macos")]
            let platform_ffmpeg = dir.join("ffmpeg-x86_64-apple-darwin");
            #[cfg(target_os = "linux")]
            let platform_ffmpeg = dir.join("ffmpeg-x86_64-unknown-linux-gnu");

            if platform_ffmpeg.exists() {
                return Ok(platform_ffmpeg);
            }
        }
    }

    // Try bundled FFmpeg in resources (legacy path)
    if let Ok(resource_dir) = app_handle.path().resource_dir() {
        #[cfg(target_os = "windows")]
        let bundled = resource_dir.join("bin").join("ffmpeg-x86_64-pc-windows-msvc.exe");
        #[cfg(target_os = "macos")]
        let bundled = resource_dir.join("bin").join("ffmpeg-x86_64-apple-darwin");
        #[cfg(target_os = "linux")]
        let bundled = resource_dir.join("bin").join("ffmpeg-x86_64-unknown-linux-gnu");

        if bundled.exists() {
            return Ok(bundled);
        }
    }

    // Try development path
    #[cfg(debug_assertions)]
    {
        let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("bin")
            .join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" });
        if dev_path.exists() {
            return Ok(dev_path);
        }
    }

    // Fallback to system FFmpeg on PATH
    let ffmpeg = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    if let Ok(path) = which::which(ffmpeg) {
        return Ok(path);
    }

    Err(anyhow::anyhow!(
        "FFmpeg not found. Please install FFmpeg or ensure it's bundled with the app."
    ))
}
