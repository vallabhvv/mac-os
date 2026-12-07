#!/bin/bash
# Recursively bundle non-system macOS dylib dependencies (libmpv, mpv, ffmpeg, etc.)
# into <App>.app/Contents/Frameworks, rewrite install names to @rpath/<lib>, and
# apply mandatory inside-out ad-hoc code signing for free macOS distribution.
#
# Compatible with macOS stock Bash 3.2.

set -euo pipefail

APP_PATH="${1:?Usage: bundle-macos-dylibs.sh <path/to/App.app> [path/to/Entitlements.plist]}"
ENTITLEMENTS="${2:-}"

if [ ! -d "$APP_PATH/Contents/MacOS" ]; then
  echo "Error: '$APP_PATH' does not look like a valid .app bundle." >&2
  exit 1
fi

MACOS_DIR="$APP_PATH/Contents/MacOS"
FW_DIR="$APP_PATH/Contents/Frameworks"
mkdir -p "$FW_DIR"

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT
QUEUE_FILE="$WORK_DIR/queue.txt"
SEEN_FILE="$WORK_DIR/seen.txt"
SEARCH_DIRS_FILE="$WORK_DIR/search_dirs.txt"
: > "$QUEUE_FILE"
: > "$SEEN_FILE"
: > "$SEARCH_DIRS_FILE"

# Collect Homebrew & local library search directories
add_search_dir() {
  if [ -n "$1" ] && [ -d "$1" ]; then
    echo "$1" >> "$SEARCH_DIRS_FILE"
  fi
}

if command -v brew >/dev/null 2>&1; then
  BREW_PREFIX="$(brew --prefix)"
  add_search_dir "$BREW_PREFIX/lib"
  add_search_dir "$(brew --prefix mpv 2>/dev/null || true)/lib"
  add_search_dir "$(brew --prefix ffmpeg 2>/dev/null || true)/lib"
  add_search_dir "$(brew --prefix libass 2>/dev/null || true)/lib"
fi
add_search_dir "/opt/homebrew/lib"
add_search_dir "/usr/local/lib"
add_search_dir "$FW_DIR"

find_dylib_source() {
  local raw_ref="$1"
  if [ -f "$raw_ref" ]; then
    echo "$raw_ref"
    return 0
  fi
  local base
  base="$(basename "$raw_ref")"
  while IFS= read -r dir; do
    [ -z "$dir" ] && continue
    if [ -f "$dir/$base" ]; then
      echo "$dir/$base"
      return 0
    fi
  done < "$SEARCH_DIRS_FILE"
  return 1
}

is_macho() {
  file "$1" 2>/dev/null | grep -q "Mach-O"
}

ensure_rpaths() {
  local bin="$1"
  local existing
  existing=$(otool -l "$bin" 2>/dev/null | awk '/cmd LC_RPATH/{f=1} f && /path /{print $2; f=0}')
  if ! printf '%s\n' "$existing" | grep -Fxq "@executable_path/../Frameworks"; then
    install_name_tool -add_rpath "@executable_path/../Frameworks" "$bin" 2>/dev/null || true
  fi
  if ! printf '%s\n' "$existing" | grep -Fxq "@loader_path/../Frameworks"; then
    install_name_tool -add_rpath "@loader_path/../Frameworks" "$bin" 2>/dev/null || true
  fi
}

# Seed queue with all Mach-O binaries in Contents/MacOS and any pre-existing dylibs in Contents/Frameworks
for f in "$MACOS_DIR"/*; do
  [ -f "$f" ] || continue
  if is_macho "$f"; then
    chmod 755 "$f"
    ensure_rpaths "$f"
    echo "$f" >> "$QUEUE_FILE"
  fi
done

for f in "$FW_DIR"/*.dylib; do
  [ -f "$f" ] || continue
  if is_macho "$f"; then
    chmod 755 "$f"
    ensure_rpaths "$f"
    echo "$f" >> "$QUEUE_FILE"
  fi
done

# Breadth-first traversal over QUEUE_FILE
while [ -s "$QUEUE_FILE" ]; do
  CURRENT="$(head -n 1 "$QUEUE_FILE")"
  tail -n +2 "$QUEUE_FILE" > "$QUEUE_FILE.tmp"
  mv "$QUEUE_FILE.tmp" "$QUEUE_FILE"

  [ -z "$CURRENT" ] && continue
  if grep -Fxq "$CURRENT" "$SEEN_FILE"; then
    continue
  fi
  echo "$CURRENT" >> "$SEEN_FILE"

  SELF_BASE="$(basename "$CURRENT")"
  DEPS=$(otool -L "$CURRENT" 2>/dev/null | tail -n +2 | awk '{print $1}')

  for DEP in $DEPS; do
    [ -z "$DEP" ] && continue

    # Skip Apple system libraries and dyld cache libs
    case "$DEP" in
      /System/*|/usr/lib/*|@executable_path/*|@loader_path/*)
        continue
        ;;
    esac

    DEP_BASE="$(basename "$DEP")"
    # Skip self-reference install name
    if [ "$DEP_BASE" = "$SELF_BASE" ] && [ "$DEP" = "@rpath/$DEP_BASE" ]; then
      continue
    fi

    # Resolve non-system or @rpath references against bundled Frameworks or Homebrew
    DEST_DYLIB="$FW_DIR/$DEP_BASE"
    if [ ! -f "$DEST_DYLIB" ]; then
      if SRC_DYLIB=$(find_dylib_source "$DEP"); then
        cp -L "$SRC_DYLIB" "$DEST_DYLIB"
        chmod 755 "$DEST_DYLIB"
        install_name_tool -id "@rpath/$DEP_BASE" "$DEST_DYLIB"
        ensure_rpaths "$DEST_DYLIB"
        echo "$DEST_DYLIB" >> "$QUEUE_FILE"
      else
        # System-optional or already @rpath missing locally: only fail on explicit Homebrew paths
        case "$DEP" in
          /opt/homebrew/*|/usr/local/opt/*|/usr/local/Cellar/*)
            echo "Error: Could not resolve non-system dependency '$DEP' needed by '$CURRENT'" >&2
            exit 1
            ;;
        esac
        continue
      fi
    fi

    if [ "$DEP" != "@rpath/$DEP_BASE" ]; then
      install_name_tool -change "$DEP" "@rpath/$DEP_BASE" "$CURRENT"
    fi
  done
done

echo "=== Verifying zero Homebrew/local absolute paths remain ==="
LEAKS=0
for f in "$MACOS_DIR"/* "$FW_DIR"/*.dylib; do
  [ -f "$f" ] || continue
  is_macho "$f" || continue
  BAD=$(otool -L "$f" | grep -E '(/opt/homebrew/|/usr/local/opt/|/usr/local/Cellar/)' || true)
  if [ -n "$BAD" ]; then
    echo "ERROR: Unrewritten dependency in $f:" >&2
    echo "$BAD" >&2
    LEAKS=1
  fi
done
if [ "$LEAKS" -ne 0 ]; then
  exit 1
fi
echo "Verified $(find "$FW_DIR" -maxdepth 1 -name '*.dylib' | wc -l | tr -d ' ') bundled dylib(s) cleanly."

echo "=== Stripping xattrs and ad-hoc signing inside-out ==="
xattr -cr "$APP_PATH"

for dylib in "$FW_DIR"/*.dylib; do
  [ -f "$dylib" ] || continue
  codesign --force --sign - "$dylib"
done

for bin in "$MACOS_DIR"/*; do
  [ -f "$bin" ] || continue
  is_macho "$bin" || continue
  codesign --force --sign - "$bin"
done

if [ -n "$ENTITLEMENTS" ] && [ -f "$ENTITLEMENTS" ]; then
  codesign --force --deep --sign - --entitlements "$ENTITLEMENTS" "$APP_PATH"
else
  codesign --force --deep --sign - "$APP_PATH"
fi

codesign --verify --deep --strict --verbose=2 "$APP_PATH"
echo "Ad-hoc signature verified for $APP_PATH"
