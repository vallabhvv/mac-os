#!/bin/bash
# Installs the app from its DMG, starts it with a saved playlist, plays a generated
# test stream and checks it stays up. Screenshots and logs land in the evidence folder.
# CI only: it replaces /Applications/Solapuri Streams.app and the app's saved data.
#
# Usage: macos-launch-test.sh <new.dmg> <evidence-dir> [previous-release.dmg]
# With a previous release, it runs first so the new version starts on its data.
set -uo pipefail

NEW_DMG="${1:?new dmg}"
OUT="${2:?evidence dir}"
OLD_DMG="${3:-}"

[ -n "${CI:-}" ] || { echo "Refusing to run outside CI: it wipes the app's data." >&2; exit 1; }

APP="/Applications/Solapuri Streams.app"
ID="solapuristreams.iptv18.top"
DATA="$HOME/Library/Application Support/$ID"
LOGS="$HOME/Library/Logs/$ID"
CRASHES="$HOME/Library/Logs/DiagnosticReports"
PORT=8099
FAILED=0

mkdir -p "$OUT" "$CRASHES"
OUT="$(cd "$OUT" && pwd)"
WORK="$(mktemp -d)"
trap 'kill $(jobs -p) 2>/dev/null' EXIT

pass() { echo "PASS  $1" | tee -a "$OUT/result.txt"; }
fail() { echo "FAIL  $1" | tee -a "$OUT/result.txt"; FAILED=1; }
note() { echo "note  $1" | tee -a "$OUT/result.txt"; }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi; }
shot() { screencapture -x "$OUT/$1.png" || note "screenshot $1 failed"; }

main_exe() { /usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$APP/Contents/Info.plist"; }
app_pid() { pgrep -f "$APP/Contents/MacOS/$(main_exe)" | head -1; }
window_count() { osascript -e "tell application \"System Events\" to count windows of (first process whose unix id is $(app_pid))" 2>&1; }
ui() { osascript -e "tell application \"System Events\" to tell (first process whose unix id is $(app_pid)) to $1" 2>&1; }
# The F shortcut must work without a click first: into full screen and back out.
check_keyboard() {
  local full
  ui 'keystroke "f"' >/dev/null; sleep 6
  full="$(ui 'get value of attribute "AXFullScreen" of window 1')"
  if [ "$full" = "true" ]; then pass "$1"; else fail "$1 ($full)"; return; fi
  ui 'keystroke "f"' >/dev/null; sleep 6
  full="$(ui 'get value of attribute "AXFullScreen" of window 1')"
  if [ "$full" = "false" ]; then pass "$1: and back"; else fail "$1: and back ($full)"; fi
}

# Reads the playback clock on screen 12 times, about 0.3 s apart. It may only go forward.
check_clock() {
  osascript -l JavaScript - "$(app_pid)" > "$OUT/clock.txt" 2>&1 <<'JS' &
function run([pid]) {
  const app = Application('System Events').processes.whose({ unixId: Number(pid) })[0];
  const clock = /^(\d+:)?\d?\d:\d\d$/;
  const read = (e) => { try { return e.role() === 'AXStaticText' ? String(e.value()) : ''; } catch (_) { return ''; } };
  const found = app.windows[0].entireContents().filter((e) => clock.test(read(e)));
  const rows = found.map(() => []);
  for (let i = 0; i < 12; i++) { found.forEach((e, n) => rows[n].push(read(e))); delay(0.3); }
  return rows.map((r) => r.join(' ')).join('\n');
}
JS
  local reader=$!
  for _ in $(seq 1 60); do kill -0 "$reader" 2>/dev/null || break; sleep 1; done
  kill "$reader" 2>/dev/null
  note "clocks on screen: $(tr '\n' '|' < "$OUT/clock.txt")"
  python3 - "$OUT/clock.txt" <<'PY'
import sys
secs = lambda t: sum(int(p) * 60 ** i for i, p in enumerate(reversed(t.split(":"))))
rows = []
for line in open(sys.argv[1]):
    try: rows.append([secs(t) for t in line.split()])
    except ValueError: pass
moving = [r for r in rows if len(set(r)) > 1]
sys.exit(2 if not moving else any(b < a for r in moving for a, b in zip(r, r[1:])))
PY
  case $? in
    0) pass "$1" ;;
    1) fail "$1" ;;
    *) note "$1: no moving clock could be read" ;;
  esac
}

install_dmg() {
  local mnt="$WORK/mnt"
  mkdir -p "$mnt"
  hdiutil attach "$1" -nobrowse -readonly -mountpoint "$mnt" >/dev/null || return 1
  rm -rf "$APP"
  cp -R "$mnt/Solapuri Streams.app" /Applications/
  hdiutil detach "$mnt" >/dev/null
}

quit_app() {
  osascript -e "tell application id \"$ID\" to quit" >/dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -z "$(app_pid)" ] && return 0; sleep 1; done
  sample "$(app_pid)" 2 -file "$OUT/stuck-on-quit.txt" >/dev/null 2>&1 || true
  pkill -9 -f "$APP/Contents/MacOS/" || true
  return 1
}

sw_vers | tee "$OUT/result.txt"

# --- test stream, made with the app's own ffmpeg ---------------------------------
install_dmg "$NEW_DMG" || { fail "install from the DMG"; exit 1; }
pass "install from the DMG"
MACOS="$APP/Contents/MacOS"
check "code signature is intact" codesign --verify --deep --strict "$APP"
check "bundled ffmpeg runs" "$MACOS/ffmpeg" -version
check "bundled yt-dlp runs" "$MACOS/yt-dlp" --version
check "bundled mpv runs" "$MACOS/mpv" --version

mkdir -p "$WORK/www"
# 1 fps: CI Macs have no GPU and need about 0.25 s to draw one frame on the main thread,
# so faster video would starve the rest of the app there. Macs with a GPU are not affected.
"$MACOS/ffmpeg" -v error -f lavfi -i testsrc2=size=1280x720:rate=1 -f lavfi -i sine=frequency=440 \
  -t 180 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -f mpegts "$WORK/www/test.ts" \
  || fail "ffmpeg makes the test stream"
printf '#EXTM3U\n#EXTINF:-1 group-title="Test",Test Channel\nhttp://127.0.0.1:%s/test.ts\n' "$PORT" > "$WORK/www/list.m3u"
# Like "python3 -m http.server", but it also logs the User-Agent.
cat > "$WORK/server.py" <<'PY'
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class Handler(SimpleHTTPRequestHandler):
    def log_request(self, code="-", size="-"):
        self.log_message('"%s" %s UA=%s;', self.requestline, code, self.headers.get("User-Agent"))

ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), partial(Handler, directory=sys.argv[2])).serve_forever()
PY
python3 -u "$WORK/server.py" "$PORT" "$WORK/www" >> "$OUT/http.log" 2>&1 &
sleep 2
check "bundled mpv plays the stream" "$MACOS/mpv" --no-config --vo=null --ao=null --frames=5 "http://127.0.0.1:$PORT/test.ts"
: > "$OUT/http.log"

# Newest macOS each bundled file needs: the app cannot run on anything older.
for f in "$MACOS"/* "$APP/Contents/Frameworks"/*.dylib; do
  printf '%s %s\n' "$(vtool -show-build "$f" 2>/dev/null | awk '/minos|version [0-9]/{print $2; exit}')" "$(basename "$f")"
done | sort -V > "$OUT/minimum-macos.txt"
note "highest minimum macOS in the bundle: $(tail -1 "$OUT/minimum-macos.txt")"

# --- saved data: one playlist, reopen the last channel ---------------------------
rm -rf "$DATA" "$LOGS"
mkdir -p "$DATA"
cat > "$DATA/.settings.dat" <<JSON
{
  "sources": [{"id": "ci", "name": "CI playlist", "type": "m3u", "url": "http://127.0.0.1:$PORT/list.m3u", "enabled": true}],
  "settings": {
    "rememberLastChannels": true,
    "reopenLastOnStartup": true,
    "minimizeToTray": true,
    "launchOnStartup": true,
    "launchToTrayOnStartup": true,
    "savedLayoutState": {
      "layout": "main",
      "mainChannel": {"channelName": "Test Channel", "channelUrl": "http://127.0.0.1:$PORT/test.ts", "sourceName": "ci"},
      "slots": []
    }
  }
}
JSON

# --- previous release first, so the new one upgrades real data --------------------
if [ -n "$OLD_DMG" ]; then
  if install_dmg "$OLD_DMG"; then
    open "$APP"
    sleep 25
    if [ -n "$(app_pid)" ]; then note "previous release starts here"; else note "previous release does NOT start here"; fi
    shot "0-previous-release"
    quit_app || true
    cp -R "$LOGS" "$OUT/logs-previous" 2>/dev/null || true
    rm -rf "$LOGS"
    # Close the "cannot be opened" alert, it would cover the next screenshots.
    pkill -f UserNotificationCenter || true
  fi
  install_dmg "$NEW_DMG" || fail "install over the previous release"
  : > "$OUT/http.log"
fi
find "$CRASHES" -type f -delete

# --- the new version --------------------------------------------------------------
open "$APP" || fail "open the app"
sleep 30
top -l 2 -n 6 -stats pid,command,cpu | tail -7 > "$OUT/cpu.txt"
CPU=$(awk '/solapuri/{print int($3)}' "$OUT/cpu.txt")
if [ "${CPU:-100}" -lt 60 ]; then pass "processor use while playing: $CPU%"; else fail "processor use while playing: ${CPU:-unknown}%"; fi
shot "1-started"
if [ -n "$(app_pid)" ]; then pass "app is running after 30 s"; else fail "app is running after 30 s"; fi
note "windows on screen: $(window_count)"

LOG="$(find "$LOGS" -name '*.log' 2>/dev/null | head -1)"
has_log() { grep -q "$1" "$LOG"; }
AGENT="$HOME/Library/LaunchAgents/$ID.plist"
check "open at login is registered" plutil -lint "$AGENT"
check "open at login starts this app in the menu bar" grep -q "<string>$APP/Contents/MacOS/$(main_exe)</string><string>--startup-tray</string>" "$AGENT"
check "interface is scaled to the screen" has_log "Interface zoom"
check "database opened" has_log "Database ready"
check "video engine started" has_log "libmpv initialized successfully"
check "video engine started only once" test "$(grep -c "libmpv initialized successfully" "$LOG")" = "1"
check "video surface attached to the window" has_log "macOS render installed OK"
check "saved channel started playing" grep -q "GET /test.ts" "$OUT/http.log"
VERSION="$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$APP/Contents/Info.plist")"
check "the player says it is Mac | CI playlist | SolapuriStreams v$VERSION" grep -q "GET /test.ts.*UA=Mac | CI playlist | SolapuriStreams v$VERSION;" "$OUT/http.log"

# What the app stored, to see how far the playlist sync got.
DB="$(find "$DATA" -name '*.db' | head -1)"
# Loaded by this version, or by the previous one and kept through the update.
check "playlist channel is there" test "$(sqlite3 -readonly "$DB" 'select count(*) from channels')" = "1"
{
  echo "database: $DB"
  sqlite3 -readonly "$DB" "pragma user_version"
  for t in channels categories sourcesMeta; do
    echo "== $t"; sqlite3 -readonly -header "$DB" "select count(*) from $t; select * from $t limit 3;" 2>&1
  done
  echo "== settings"; cat "$DATA/.settings.dat"
} > "$OUT/stored-data.txt"

note "close What's New: $(ui 'key code 53')"
sleep 2
shot "1-whats-new-closed"
check_clock "playback position only moves forward"

# Window behaviour (needs Accessibility, which CI images grant; otherwise just noted).
note "resize: $(ui 'set size of window 1 to {900, 600}')"
sleep 4
shot "2-resized"
note "full screen: $(ui 'set value of attribute "AXFullScreen" of window 1 to true')"
sleep 6
shot "3-full-screen"
note "leave full screen: $(ui 'set value of attribute "AXFullScreen" of window 1 to false')"
sleep 6
check_keyboard "keyboard works after full screen"
# The button only exists once the full-screen animation has finished.
for _ in $(seq 1 20); do
  CLOSED="$(ui 'click (first button of window 1 whose subrole is "AXCloseButton")')"
  case "$CLOSED" in *error*) sleep 1 ;; *) break ;; esac
done
note "close button: $CLOSED"
sleep 3
if [ "$(window_count)" = "0" ]; then pass "close button hides the window"; else fail "close button hides the window"; fi
if [ -n "$(app_pid)" ]; then pass "app stays running when closed to the menu bar"; else fail "app stays running when closed to the menu bar"; fi
open "$APP"
sleep 4
if [ "$(window_count)" = "1" ]; then pass "Dock click brings the window back"; else fail "Dock click brings the window back"; fi
shot "4-reopened"

if [ -n "$(app_pid)" ]; then pass "app is still running at the end"; else fail "app is still running at the end"; fi
if quit_app; then pass "app quits cleanly"; else fail "app quits cleanly"; fi

# Second start: settings and channels from the first one are still there.
open "$APP"
sleep 20
shot "5-second-start"
HEIGHT=$(ui "get item 2 of (get size of window 1)")
if [ "$HEIGHT" -gt 500 ] 2>/dev/null; then pass "window reopens at a normal size ($HEIGHT high)"; else fail "window reopens at a normal size ($HEIGHT high)"; fi
LEFT=$(ui "get item 1 of (get position of window 1)")
if [ "$LEFT" -ge 0 ] 2>/dev/null; then pass "window reopens on the screen (left edge at $LEFT)"; else fail "window reopens on the screen (left edge at $LEFT)"; fi
if [ -n "$(app_pid)" ]; then pass "app starts a second time"; else fail "app starts a second time"; fi
if [ "$(sqlite3 -readonly "$DB" 'select count(*) from channels')" = "1" ]; then pass "channels are stored"; else fail "channels are stored"; fi
if quit_app; then pass "app quits cleanly again"; else fail "app quits cleanly again"; fi
cp -R "$LOGS" "$OUT/logs" 2>/dev/null || true

# A new user: empty database, one playlist, nothing playing.
rm -rf "$DATA" "$LOGS"
mkdir -p "$DATA"
echo "{\"sources\": [{\"id\": \"ci\", \"name\": \"CI playlist\", \"type\": \"m3u\", \"url\": \"http://127.0.0.1:$PORT/list.m3u\", \"enabled\": true}], \"settings\": {}}" > "$DATA/.settings.dat"
BEFORE=$(grep -c "GET /list.m3u" "$OUT/http.log")
open "$APP"
for SECONDS_WAITED in $(seq 1 45); do
  [ "$(grep -c "GET /list.m3u" "$OUT/http.log")" -gt "$BEFORE" ] && break
  sleep 1
done
sleep 5
shot "6-new-user"
check "the playlist is fetched as Mac | CI playlist | SolapuriStreams v$VERSION" grep -q "GET /list.m3u.*UA=Mac | CI playlist | SolapuriStreams v$VERSION;" "$OUT/http.log"
if [ "$(sqlite3 -readonly "$DB" 'select count(*) from channels')" = "1" ]; then pass "new user: playlist loaded after ${SECONDS_WAITED}s"; else fail "new user: playlist loaded within 45 s"; fi
# To look at the layout: these pages show the title bar and lists, the ones above do not.
check_keyboard "keyboard works right after opening"
note "open Live TV: $(ui 'keystroke "l"')"
sleep 4
shot "7-live-tv"
note "open Settings: $(ui 'keystroke ","')"
sleep 4
shot "8-settings"
if quit_app; then pass "new user: app quits cleanly"; else fail "new user: app quits cleanly"; fi
sleep 5
cp -R "$LOGS" "$OUT/logs-new-user" 2>/dev/null || true
if ls "$CRASHES" | grep -qi solapuri; then
  cp "$CRASHES"/*olapuri* "$OUT/"
  fail "no crash reports"
else
  pass "no crash reports"
fi

echo "=== app log ==="
[ -n "$LOG" ] && tail -80 "$LOG"
exit "$FAILED"
