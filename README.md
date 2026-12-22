# Solapuri Streams for macOS

Desktop IPTV player for Apple Silicon Macs built on [Tauri v2](https://tauri.app) and [mpv](https://mpv.io).

Website: https://solapuristreams.iptv18.top

## Features

- **M3U, Xtream Codes & Stalker portals** — multiple sources and EPG sources
- **Grid-style EPG** with an integrated preview window, 3-column view and transparent overlay guide
- **Catch-up & time-shift** on supported channels
- **Automatic stream fallback** and failover groups (auto-cluster duplicate channels)
- **Playlist editor** — build custom playlists from your sources
- **Channel stream probe / IPTV checker** — health checks with resolution, FPS and bitrate badges
- **Movies & Series** with TMDB metadata, watch progress, favorites and playlists
- **Local library** — add local movie/series folders matched with TMDB metadata
- **Downloads** — download movies and episodes for offline playback
- **TV Calendar** — track shows and upcoming episodes
- **Multiview & picture-in-picture**
- **Cast to TV** on supported devices on your local network
- **Subtitles** — OpenSubtitles and SubSource search inside the player
- **24 UI languages**, themes and fully customizable keyboard shortcuts
- **In-app updates**

## Building from Source

### Prerequisites

- An Apple Silicon Mac with the Xcode command line tools
- Node.js 20+ and pnpm 9 (the project pins `9.1.0` via `packageManager`)
- Rust (latest stable) via [rustup](https://rustup.rs/)
- `brew install mpv ffmpeg pkg-config`

### Steps

Releases are built by the `Release macOS App` workflow (`.github/workflows/release-tauri.yml`): it builds the app,
bundles the media libraries, makes the DMG and update files, and starts the app on several macOS versions
(`scripts/macos-launch-test.sh`). Run it by hand to test; push a `vX.Y.Z` tag to publish.

## Data & File Locations

| What | Location |
| --- | --- |
| Settings and database | `~/Library/Application Support/solapuristreams.iptv18.top/` |
| Logs | `~/Library/Logs/solapuristreams.iptv18.top/` |

## Disclaimer

Solapuri Streams is a media player only. It does not provide, host or distribute any channels, playlists or subscriptions. All content and sources are configured by the user, who is responsible for complying with the laws that apply to them.

Metadata is provided by third-party services (TMDB, TVMaze). Solapuri Streams does not claim ownership of this metadata.

## Third-party components

- [Tauri](https://tauri.app) — desktop application framework
- [mpv](https://mpv.io) — video playback engine
- [FFmpeg](https://ffmpeg.org) — stream probing and downloads
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — trailer playback
- [TMDB](https://www.themoviedb.org) and [TVMaze](https://www.tvmaze.com) — metadata
- [OpenSubtitles](https://www.opensubtitles.com) and [SubSource](https://www.subsource.net) — subtitles
- [RatingPosterDB](https://ratingposterdb.com) — rating badges on posters

## License

[GNU Affero General Public License v3.0](./LICENSE)
