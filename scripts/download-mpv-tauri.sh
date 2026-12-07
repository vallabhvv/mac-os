#!/bin/bash
# Download or stage mpv + yt-dlp binaries for Tauri sidecar bundling.
# Run this script from the repository root.

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TAURI_BIN_DIR="$REPO_ROOT/packages/app/src-tauri/bin"

mkdir -p "$TAURI_BIN_DIR"

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  MINGW*|MSYS*|CYGWIN*|Windows_NT)
    echo "Downloading mpv for Windows (Tauri Sidecar)..."
    TARGET="x86_64-pc-windows-msvc"

    MPV_URL=$(curl -s https://api.github.com/repos/shinchiro/mpv-winbuild-cmake/releases/latest \
      | grep "browser_download_url.*mpv-x86_64.*.7z" \
      | head -n 1 \
      | cut -d '"' -f 4)

    if [ -z "$MPV_URL" ]; then
      echo "Failed to find MPV download URL from GitHub API"
      exit 1
    fi

    echo "URL: $MPV_URL"
    TEMP_DIR=$(mktemp -d)
    curl -L -o "$TEMP_DIR/mpv.7z" "$MPV_URL"
    7z x "$TEMP_DIR/mpv.7z" -o"$TEMP_DIR/mpv-extract" -y

    cp "$TEMP_DIR/mpv-extract/mpv.exe" "$TAURI_BIN_DIR/mpv-$TARGET.exe"
    cp "$TEMP_DIR/mpv-extract/"*.dll "$TAURI_BIN_DIR/" 2>/dev/null || true
    cp "$TEMP_DIR/mpv-extract/yt-dlp.exe" "$TAURI_BIN_DIR/" 2>/dev/null || true
    cp "$TEMP_DIR/mpv-extract/youtube-dl.exe" "$TAURI_BIN_DIR/" 2>/dev/null || true

    echo "Downloading Vulkan runtime loader (vulkan-1.dll)..."
    VULKAN_RT_URL="https://sdk.lunarg.com/sdk/download/latest/windows/vulkan-runtime-components.zip"
    curl -fsSL -o "$TEMP_DIR/vulkan-runtime.zip" "$VULKAN_RT_URL"
    7z e -r "$TEMP_DIR/vulkan-runtime.zip" -o"$TEMP_DIR/vulkan-extract" "*/x64/vulkan-1.dll" "VulkanRT-License.txt" -y
    cp "$TEMP_DIR/vulkan-extract/vulkan-1.dll" "$TAURI_BIN_DIR/vulkan-1.dll"
    cp "$TEMP_DIR/vulkan-extract/VulkanRT-License.txt" "$TAURI_BIN_DIR/VulkanRT-License.txt" 2>/dev/null || true
    rm -rf "$TEMP_DIR"

    echo "Downloading yt-dlp for Windows..."
    YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    curl -L -o "$TAURI_BIN_DIR/yt-dlp-$TARGET.exe" "$YTDLP_URL" || echo "Warning: Failed to download yt-dlp"
    echo "mpv for Windows (Tauri) setup at $TAURI_BIN_DIR/mpv-$TARGET.exe"
    ;;

  Darwin)
    # Respect TAURI_ENV_TARGET_TRIPLE when cross-staging, otherwise detect host arch.
    if [ -n "${TAURI_ENV_TARGET_TRIPLE:-}" ]; then
      TARGET="$TAURI_ENV_TARGET_TRIPLE"
    elif [ "$ARCH" = "arm64" ]; then
      TARGET="aarch64-apple-darwin"
    else
      TARGET="x86_64-apple-darwin"
    fi

    echo "Staging macOS mpv sidecar for target $TARGET..."

    # Prefer Homebrew mpv matching the runner architecture so bundle-macos-dylibs.sh
    # can collect and rewrite its exact dylib dependency tree alongside libmpv.
    BREW_MPV=""
    if command -v mpv >/dev/null 2>&1; then
      BREW_MPV="$(command -v mpv)"
    elif [ "$TARGET" = "aarch64-apple-darwin" ] && [ -x "/opt/homebrew/bin/mpv" ]; then
      BREW_MPV="/opt/homebrew/bin/mpv"
    elif [ "$TARGET" = "x86_64-apple-darwin" ] && [ -x "/usr/local/bin/mpv" ]; then
      BREW_MPV="/usr/local/bin/mpv"
    fi

    if [ -n "$BREW_MPV" ]; then
      cp -L "$BREW_MPV" "$TAURI_BIN_DIR/mpv-$TARGET"
      chmod +x "$TAURI_BIN_DIR/mpv-$TARGET"
      echo "Copied Homebrew mpv from $BREW_MPV -> $TAURI_BIN_DIR/mpv-$TARGET"
    else
      echo "Error: mpv not found in PATH or Homebrew prefix. Install via 'brew install mpv'."
      exit 1
    fi

    echo "Downloading yt-dlp for macOS ($TARGET)..."
    YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos"
    if curl -fsSL -o "$TAURI_BIN_DIR/yt-dlp-$TARGET" "$YTDLP_URL"; then
      chmod +x "$TAURI_BIN_DIR/yt-dlp-$TARGET"
      echo "Downloaded yt-dlp -> $TAURI_BIN_DIR/yt-dlp-$TARGET"
    elif command -v yt-dlp >/dev/null 2>&1; then
      cp -L "$(command -v yt-dlp)" "$TAURI_BIN_DIR/yt-dlp-$TARGET"
      chmod +x "$TAURI_BIN_DIR/yt-dlp-$TARGET"
      echo "Copied system yt-dlp -> $TAURI_BIN_DIR/yt-dlp-$TARGET"
    else
      echo "Error: Failed to download or locate yt-dlp for macOS"
      exit 1
    fi
    ;;

  Linux)
    echo "Setting up mpv for Linux..."
    TARGET="x86_64-unknown-linux-gnu"

    if command -v mpv >/dev/null 2>&1; then
      echo "Using system mpv: $(command -v mpv)"
      cat > "$TAURI_BIN_DIR/mpv-$TARGET" << 'EOF'
#!/bin/bash
exec mpv "$@"
EOF
      chmod +x "$TAURI_BIN_DIR/mpv-$TARGET"
    else
      echo "Warning: mpv not found on PATH. Creating fallback wrapper..."
      cat > "$TAURI_BIN_DIR/mpv-$TARGET" << 'EOF'
#!/bin/bash
if command -v mpv >/dev/null 2>&1; then
  exec mpv "$@"
else
  echo "Error: mpv is not installed. Please install mpv via your package manager." >&2
  exit 1
fi
EOF
      chmod +x "$TAURI_BIN_DIR/mpv-$TARGET"
    fi

    YTDLP_URL="https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux"
    curl -L -o "$TAURI_BIN_DIR/yt-dlp-$TARGET" "$YTDLP_URL" && chmod +x "$TAURI_BIN_DIR/yt-dlp-$TARGET" || true
    ;;

  *)
    echo "Unsupported OS: $OS"
    exit 1
    ;;
esac
