//! App database operations
//!
//! Uses rusqlite with connection pooling (r2d2) for efficient concurrent access.
//! WAL mode is enabled for concurrent reads/writes with the frontend.

use anyhow::{Context, Result};
use r2d2::{Pool, PooledConnection, CustomizeConnection};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{params, OptionalExtension};
use tauri::Manager;
use tracing::{debug, info, warn};


/// Basic channel info for lookups
pub struct Channel {
    pub stream_id: String,
    pub name: String,
}

/// Sets busy_timeout on every new connection to prevent "database is locked" errors
/// when multiple sync operations write concurrently.
#[derive(Debug)]
struct BusyTimeoutCustomizer;

impl CustomizeConnection<rusqlite::Connection, rusqlite::Error> for BusyTimeoutCustomizer {
    fn on_acquire(&self, conn: &mut rusqlite::Connection) -> Result<(), rusqlite::Error> {
        // Wait up to 30 seconds for locks instead of immediately failing
        conn.busy_timeout(std::time::Duration::from_secs(30))?;
        Ok(())
    }
}

/// Database connection pool
#[derive(Clone)]
pub struct AppDatabase {
    pool: Pool<SqliteConnectionManager>,
}

impl AppDatabase {
    /// Initialize the database with connection pool
    pub fn new(app_handle: &tauri::AppHandle) -> Result<Self> {
        // Get database path from Tauri
        let app_data_dir = app_handle
            .path()
            .app_data_dir()
            .context("Failed to get app data directory")?;

        let db_path = app_data_dir.join("solapuristreams.db");

        info!("Initializing app database at: {:?}", db_path);

        // Ensure parent directory exists
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).context("Failed to create database directory")?;
        }

        // Create connection manager
        let manager = SqliteConnectionManager::file(&db_path);

        // Build connection pool with custom configuration
        let pool = Pool::builder()
            // Headroom for 10+ concurrent syncs, each of which holds a
            // connection during every insert batch plus transient delete/
            // meta-write connections — 15 starved under full sync (a
            // connection request would block for the 30s pool timeout and
            // fail the whole EPG parse).
            .max_size(32)
            .connection_timeout(std::time::Duration::from_secs(30))
            .connection_customizer(Box::new(BusyTimeoutCustomizer))
            .build(manager)
            .context("Failed to create database pool")?;

        // Initialize database schema and settings
        let db = Self { pool };
        db.initialize_schema()?;
        db.configure_wal_mode()?;

        info!("App database initialized successfully");
        Ok(db)
    }

    /// Get a connection from the pool
    pub fn get_conn(&self) -> Result<PooledConnection<SqliteConnectionManager>> {
        self.pool.get().context("Failed to get database connection")
    }

    /// Initialize database schema
    fn initialize_schema(&self) -> Result<()> {
        println!("[DB] initialize_schema starting...");
        let conn = self.get_conn()?;
        println!("[DB] Got connection, creating tables...");

        // Migration: Add airstamp column to tv_episodes for timezone-aware display
        println!("[DB] Checking for airstamp column migration...");
        let _ = conn.execute(
            "ALTER TABLE tv_episodes ADD COLUMN airstamp TEXT",
            [],
        ); // Ignore error if column already exists
        println!("[DB] airstamp migration check complete");

        // Migration: Add tvmaze_episode_id column to tv_episodes for episode detail lookups
        println!("[DB] Checking for tvmaze_episode_id column migration...");
        let _ = conn.execute(
            "ALTER TABLE tv_episodes ADD COLUMN tvmaze_episode_id INTEGER",
            [],
        ); // Ignore error if column already exists
        let _ = conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_tv_episodes_tvmaze_ep_id ON tv_episodes(tvmaze_episode_id)",
            [],
        );
        println!("[DB] tvmaze_episode_id migration check complete");

        // Migration: Add auto-add to watchlist columns to tv_favorites
        println!("[DB] Checking for auto-add watchlist columns migration...");
        let _ = conn.execute(
            "ALTER TABLE tv_favorites ADD COLUMN auto_add_to_watchlist INTEGER DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE tv_favorites ADD COLUMN watchlist_reminder_enabled INTEGER DEFAULT 1",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE tv_favorites ADD COLUMN watchlist_reminder_minutes INTEGER DEFAULT 5",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE tv_favorites ADD COLUMN watchlist_autoswitch_enabled INTEGER DEFAULT 0",
            [],
        );
        let _ = conn.execute(
            "ALTER TABLE tv_favorites ADD COLUMN watchlist_autoswitch_seconds INTEGER DEFAULT 30",
            [],
        );
        println!("[DB] auto-add watchlist columns migration check complete");

        // Migration: Create table to track episodes auto-added to watchlist (prevents duplicates on sync)
        println!("[DB] Creating tv_watchlist_added_episodes table...");
        conn.execute(
            "CREATE TABLE IF NOT EXISTS tv_watchlist_added_episodes (
                id                  INTEGER PRIMARY KEY AUTOINCREMENT,
                tvmaze_id           INTEGER NOT NULL,
                tvmaze_episode_id   INTEGER NOT NULL,
                added_at            TEXT DEFAULT (datetime('now')),
                UNIQUE(tvmaze_id, tvmaze_episode_id)
            )",
            [],
        )?;
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tv_watchlist_added ON tv_watchlist_added_episodes(tvmaze_id, tvmaze_episode_id)",
            [],
        )?;
        println!("[DB] tv_watchlist_added_episodes table ready");

        // TVMaze tables for TV Show Calendar feature
        println!("[DB] Creating TVMaze tables...");
        conn.execute(
            "CREATE TABLE IF NOT EXISTS tv_favorites (
                id                              INTEGER PRIMARY KEY AUTOINCREMENT,
                tvmaze_id                       INTEGER UNIQUE NOT NULL,
                show_name                       TEXT NOT NULL,
                show_image                      TEXT,
                channel_name                    TEXT,
                channel_id                      TEXT,
                status                          TEXT,
                last_synced                     TEXT,
                added_at                        TEXT DEFAULT (datetime('now')),
                auto_add_to_watchlist           INTEGER DEFAULT 0,
                watchlist_reminder_enabled      INTEGER DEFAULT 1,
                watchlist_reminder_minutes      INTEGER DEFAULT 5,
                watchlist_autoswitch_enabled    INTEGER DEFAULT 0,
                watchlist_autoswitch_seconds    INTEGER DEFAULT 30
            )",
            [],
        )?;

        conn.execute(
            "CREATE TABLE IF NOT EXISTS tv_episodes (
                id                  INTEGER PRIMARY KEY AUTOINCREMENT,
                tvmaze_id           INTEGER NOT NULL,
                tvmaze_episode_id   INTEGER UNIQUE,
                season              INTEGER,
                episode             INTEGER,
                episode_name        TEXT,
                airdate             TEXT,
                airtime             TEXT,
                airstamp            TEXT,
                runtime             INTEGER,
                FOREIGN KEY (tvmaze_id) REFERENCES tv_favorites(tvmaze_id)
            )",
            [],
        )?;

        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tv_episodes_tvmaze ON tv_episodes(tvmaze_id)",
            [],
        )?;

        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_tv_episodes_airdate ON tv_episodes(airdate)",
            [],
        )?;

        println!("[DB] Schema initialized successfully");
        debug!("Database schema initialized");
        Ok(())
    }

    /// Configure WAL mode for concurrent access and optimize for bulk operations
    fn configure_wal_mode(&self) -> Result<()> {
        println!("[DB] configure_wal_mode starting...");
        let conn = self.get_conn()?;
        println!("[DB] Got connection for WAL mode...");

        // Enable WAL mode for concurrent reads/writes
        // PRAGMA journal_mode returns the new mode, so we use query_row
        println!("[DB] Setting journal_mode to WAL...");
        let journal_mode: String =
            conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
        println!("[DB] journal_mode = {}", journal_mode);

        // Optimize for bulk insert performance on modern hardware
        // These are best-effort - if they fail, we still proceed
        println!("[DB] Setting performance pragmas (best effort)...");

        // Reduce fsync frequency for better write performance (safe with WAL)
        if let Err(e) = conn.execute("PRAGMA synchronous = NORMAL", []) {
            println!("[DB] Warning: Could not set synchronous = NORMAL: {}", e);
        }

        // Use memory for temp storage (faster than disk)
        if let Err(e) = conn.execute("PRAGMA temp_store = MEMORY", []) {
            println!("[DB] Warning: Could not set temp_store = MEMORY: {}", e);
        }

        // Larger cache size for better performance (64MB)
        if let Err(e) = conn.execute("PRAGMA cache_size = -64000", []) {
            println!("[DB] Warning: Could not set cache_size: {}", e);
        }

        // Allow WAL file to grow large before checkpointing
        if let Err(e) = conn.execute("PRAGMA wal_autocheckpoint = 10000", []) {
            println!("[DB] Warning: Could not set wal_autocheckpoint: {}", e);
        }

        info!("Database journal mode: {}, optimized for bulk operations", journal_mode);

        if journal_mode != "wal" {
            warn!("WAL mode not enabled, got: {}", journal_mode);
        }

        println!(
            "[DB] WAL mode configured successfully: {} (optimized for bulk inserts)",
            journal_mode
        );
        Ok(())
    }

    /// Checkpoint the WAL back into the main database file.
    ///
    /// Run on a clean close/exit so a large database doesn't leave behind a
    /// multi-GB WAL that must be recovered on the next launch (which can block
    /// startup and leave the window blank). TRUNCATE rewrites and empties the
    /// WAL; if another connection is mid-write it falls back to a PASSIVE
    /// checkpoint instead of failing.
    pub fn checkpoint(&self) -> Result<()> {
        let conn = self.get_conn()?;

        match conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
            Ok((
                row.get::<_, i64>(0)?, // busy: connections blocking the checkpoint
                row.get::<_, i64>(1)?, // log:  total WAL frames
                row.get::<_, i64>(2)?, // checkpointed: frames written back
            ))
        }) {
            Ok((busy, log, checkpointed)) => {
                if busy > 0 {
                    warn!(
                        "[DB] WAL checkpoint blocked by {} busy connection(s); WAL left intact (log={})",
                        busy, log
                    );
                } else if log > checkpointed {
                    warn!(
                        "[DB] WAL checkpoint partial (log={}, checkpointed={})",
                        log, checkpointed
                    );
                } else {
                    info!("[DB] WAL checkpoint complete (log={})", log);
                }
                Ok(())
            }
            Err(e) => {
                warn!("[DB] wal_checkpoint(TRUNCATE) failed ({}), retrying PASSIVE", e);
                conn.execute("PRAGMA wal_checkpoint(PASSIVE)", [])?;
                Ok(())
            }
        }
    }

    // TVMaze / TV Calendar methods

    pub fn tvmaze_add_favorite(
        &self,
        tvmaze_id: i64,
        show_name: &str,
        show_image: Option<&str>,
        channel_name: Option<&str>,
        channel_id: Option<&str>,
        status: Option<&str>,
    ) -> Result<()> {
        println!("[TVMaze DB] Adding favorite: id={}, name={}", tvmaze_id, show_name);
        let conn = self.get_conn()?;
        let rows = conn.execute(
            "INSERT OR IGNORE INTO tv_favorites
             (tvmaze_id, show_name, show_image, channel_name, channel_id, status, last_synced)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))",
            params![tvmaze_id, show_name, show_image, channel_name, channel_id, status],
        )?;
        println!("[TVMaze DB] Insert affected {} rows", rows);
        Ok(())
    }

    pub fn tvmaze_remove_favorite(&self, tvmaze_id: i64) -> Result<()> {
        let conn = self.get_conn()?;
        conn.execute("DELETE FROM tv_episodes WHERE tvmaze_id = ?1", params![tvmaze_id])?;
        conn.execute("DELETE FROM tv_favorites WHERE tvmaze_id = ?1", params![tvmaze_id])?;
        Ok(())
    }

    pub fn tvmaze_get_favorites(&self) -> Result<Vec<crate::tvmaze::TrackedShow>> {
        let conn = self.get_conn()?;
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM tv_favorites", [], |r| r.get(0))?;
        println!("[TVMaze DB] get_favorites: found {} favorites in DB", count);

        let mut stmt = conn.prepare(
            "SELECT tvmaze_id, show_name, show_image, channel_name, channel_id, status, last_synced,
                    auto_add_to_watchlist, watchlist_reminder_enabled, watchlist_reminder_minutes,
                    watchlist_autoswitch_enabled, watchlist_autoswitch_seconds
             FROM tv_favorites ORDER BY show_name ASC"
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(crate::tvmaze::TrackedShow {
                tvmaze_id:                      row.get(0)?,
                show_name:                      row.get(1)?,
                show_image:                     row.get(2)?,
                channel_name:                   row.get(3)?,
                channel_id:                     row.get(4)?,
                status:                         row.get(5)?,
                last_synced:                    row.get(6)?,
                auto_add_to_watchlist:          row.get::<_, Option<i64>>(7)?.unwrap_or(0) != 0,
                watchlist_reminder_enabled:     row.get::<_, Option<i64>>(8)?.unwrap_or(1) != 0,
                watchlist_reminder_minutes:     row.get::<_, Option<i64>>(9)?.unwrap_or(5) as i32,
                watchlist_autoswitch_enabled:   row.get::<_, Option<i64>>(10)?.unwrap_or(0) != 0,
                watchlist_autoswitch_seconds:   row.get::<_, Option<i64>>(11)?.unwrap_or(30) as i32,
            })
        })?;
        let result = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(anyhow::Error::from)?;
        println!("[TVMaze DB] get_favorites: returning {} shows", result.len());
        Ok(result)
    }

    pub fn tvmaze_upsert_episodes(
        &self,
        tvmaze_id: i64,
        episodes: &[crate::tvmaze::EpisodeRow],
    ) -> Result<()> {
        println!("[TVMaze DB] upsert_episodes: tvmaze_id={}, {} episodes", tvmaze_id, episodes.len());
        let conn = self.get_conn()?;
        let deleted = conn.execute("DELETE FROM tv_episodes WHERE tvmaze_id = ?1", params![tvmaze_id])?;
        println!("[TVMaze DB] upsert_episodes: deleted {} old episodes", deleted);
        for (i, ep) in episodes.iter().enumerate() {
            conn.execute(
                "INSERT INTO tv_episodes
                 (tvmaze_id, tvmaze_episode_id, season, episode, episode_name, airdate, airtime, airstamp, runtime)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![tvmaze_id, ep.tvmaze_episode_id, ep.season, ep.episode, ep.episode_name, ep.airdate, ep.airtime, ep.airstamp, ep.runtime],
            )?;
            if i < 3 {
                // Log first 3 episodes for debugging
                println!("[TVMaze DB] upsert_episodes: inserted ep {}: tvmaze_episode_id={} S{}E{} airdate={}",
                    i, ep.tvmaze_episode_id, ep.season.unwrap_or(-1), ep.episode.unwrap_or(-1), ep.airdate.as_deref().unwrap_or("NULL"));
            }
        }
        println!("[TVMaze DB] upsert_episodes: done");
        Ok(())
    }

    pub fn tvmaze_update_last_synced(&self, tvmaze_id: i64) -> Result<()> {
        let conn = self.get_conn()?;
        conn.execute(
            "UPDATE tv_favorites SET last_synced = datetime('now') WHERE tvmaze_id = ?1",
            params![tvmaze_id],
        )?;
        Ok(())
    }

    pub fn tvmaze_get_calendar_episodes(
        &self,
        month_prefix: &str,
    ) -> Result<Vec<crate::tvmaze::CalendarEpisode>> {
        let conn = self.get_conn()?;
        let like_pattern = format!("{}%", month_prefix);
        println!("[TVMaze DB] get_calendar_episodes: month_prefix={}, pattern={}", month_prefix, like_pattern);

        // Check all unique airdates in the database for debugging
        let mut date_stmt = conn.prepare("SELECT DISTINCT airdate FROM tv_episodes WHERE airdate IS NOT NULL ORDER BY airdate DESC LIMIT 20")?;
        let dates: Vec<String> = date_stmt.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
        println!("[TVMaze DB] Recent airdates in DB: {:?}", dates);

        // Check specifically for 2026 dates
        let mut future_stmt = conn.prepare("SELECT DISTINCT airdate FROM tv_episodes WHERE airdate LIKE '2026-%' ORDER BY airdate")?;
        let future_dates: Vec<String> = future_stmt.query_map([], |r| r.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
        println!("[TVMaze DB] 2026 airdates in DB: {:?}", future_dates);

        // Check specifically for Storage Wars (tvmaze_id=860) 2026 dates
        let mut sw_stmt = conn.prepare("SELECT season, episode, airdate FROM tv_episodes WHERE tvmaze_id=860 AND airdate LIKE '2026-%' ORDER BY airdate")?;
        let sw_rows = sw_stmt.query_map([], |r| {
            let season: i64 = r.get(0)?;
            let episode: i64 = r.get(1)?;
            let date: String = r.get(2)?;
            Ok((season, episode, date))
        })?.collect::<Result<Vec<_>, _>>()?;
        println!("[TVMaze DB] Storage Wars 2026 episodes: {:?}", sw_rows);

        // Check for data without the JOIN (raw episodes)
        let raw_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tv_episodes WHERE airdate LIKE ?1",
            params![like_pattern],
            |r| r.get(0)
        )?;
        println!("[TVMaze DB] Raw episode count (no join): {}", raw_count);

        // Check episode count
        let ep_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tv_episodes WHERE airdate LIKE ?1",
            params![like_pattern],
            |r| r.get(0)
        )?;
        println!("[TVMaze DB] get_calendar_episodes: found {} episodes matching pattern", ep_count);

        let mut stmt = conn.prepare(
            "SELECT e.tvmaze_episode_id, e.airdate, e.airtime, e.airstamp, e.episode_name, e.season, e.episode,
                    f.show_name, f.channel_name, f.show_image
             FROM tv_episodes e
             JOIN tv_favorites f ON f.tvmaze_id = e.tvmaze_id
             WHERE e.airdate LIKE ?1
             ORDER BY e.airdate ASC, e.airtime ASC"
        )?;
        let rows = stmt.query_map(params![like_pattern], |row| {
            Ok(crate::tvmaze::CalendarEpisode {
                tvmaze_episode_id: row.get(0)?,
                airdate:           row.get(1)?,
                airtime:           row.get(2)?,
                airstamp:          row.get(3)?,
                episode_name:      row.get(4)?,
                season:            row.get(5)?,
                episode:           row.get(6)?,
                show_name:         row.get(7)?,
                channel_name:      row.get(8)?,
                show_image:        row.get(9)?,
            })
        })?;
        let result = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(anyhow::Error::from)?;
        println!("[TVMaze DB] get_calendar_episodes: returning {} episodes", result.len());
        Ok(result)
    }

    pub fn tvmaze_get_running_shows(&self) -> Result<Vec<(i64, String)>> {
        let conn = self.get_conn()?;
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM tv_favorites WHERE status = 'Running'", [], |r| r.get(0))?;
        println!("[TVMaze DB] get_running_shows: found {} running shows", count);

        let mut stmt = conn.prepare(
            "SELECT tvmaze_id, show_name FROM tv_favorites WHERE status = 'Running'"
        )?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let result = rows.collect::<rusqlite::Result<Vec<_>>>().map_err(anyhow::Error::from)?;
        println!("[TVMaze DB] get_running_shows: returning {} shows", result.len());
        Ok(result)
    }

    pub fn tvmaze_update_channel(
        &self,
        tvmaze_id: i64,
        channel_id: Option<&str>,
        channel_name: Option<&str>,
    ) -> Result<()> {
        println!("[TVMaze DB] update_channel: tvmaze_id={}, channel_id={:?}, channel_name={:?}",
            tvmaze_id, channel_id, channel_name);
        let conn = self.get_conn()?;

        // First check if the show exists
        let exists: bool = conn.query_row(
            "SELECT 1 FROM tv_favorites WHERE tvmaze_id = ?1",
            params![tvmaze_id],
            |_row| Ok(true)
        ).optional()?.unwrap_or(false);
        println!("[TVMaze DB] update_channel: show exists={}", exists);

        if !exists {
            println!("[TVMaze DB] update_channel: ERROR - Show with tvmaze_id={} not found!", tvmaze_id);
            return Err(anyhow::anyhow!("Show not found in favorites"));
        }

        let rows_affected = conn.execute(
            "UPDATE tv_favorites SET channel_id = ?1, channel_name = ?2 WHERE tvmaze_id = ?3",
            params![channel_id, channel_name, tvmaze_id],
        )?;
        println!("[TVMaze DB] update_channel: done, rows_affected={}", rows_affected);

        if rows_affected == 0 {
            println!("[TVMaze DB] update_channel: WARNING - No rows were updated!");
        }

        Ok(())
    }

    pub fn tvmaze_update_watchlist_settings(
        &self,
        tvmaze_id: i64,
        auto_add: bool,
        reminder_enabled: bool,
        reminder_minutes: i32,
        autoswitch_enabled: bool,
        autoswitch_seconds: i32,
    ) -> Result<()> {
        println!("[TVMaze DB] update_watchlist_settings: tvmaze_id={}, auto_add={}",
            tvmaze_id, auto_add);
        let conn = self.get_conn()?;
        conn.execute(
            "UPDATE tv_favorites SET
                auto_add_to_watchlist = ?1,
                watchlist_reminder_enabled = ?2,
                watchlist_reminder_minutes = ?3,
                watchlist_autoswitch_enabled = ?4,
                watchlist_autoswitch_seconds = ?5
             WHERE tvmaze_id = ?6",
            params![
                auto_add as i64,
                reminder_enabled as i64,
                reminder_minutes,
                autoswitch_enabled as i64,
                autoswitch_seconds,
                tvmaze_id
            ],
        )?;
        println!("[TVMaze DB] update_watchlist_settings: done");
        Ok(())
    }

    /// Check if an episode has already been auto-added to watchlist
    pub fn tvmaze_is_episode_added_to_watchlist(&self, tvmaze_id: i64, tvmaze_episode_id: i64) -> Result<bool> {
        let conn = self.get_conn()?;
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tv_watchlist_added_episodes WHERE tvmaze_id = ?1 AND tvmaze_episode_id = ?2",
            params![tvmaze_id, tvmaze_episode_id],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    /// Mark an episode as auto-added to watchlist
    pub fn tvmaze_mark_episode_added_to_watchlist(&self, tvmaze_id: i64, tvmaze_episode_id: i64) -> Result<()> {
        let conn = self.get_conn()?;
        conn.execute(
            "INSERT OR IGNORE INTO tv_watchlist_added_episodes (tvmaze_id, tvmaze_episode_id) VALUES (?1, ?2)",
            params![tvmaze_id, tvmaze_episode_id],
        )?;
        Ok(())
    }

    /// Clear all tracked episodes for a show (when user clears watchlist)
    pub fn tvmaze_clear_show_added_episodes(&self, tvmaze_id: i64) -> Result<usize> {
        let conn = self.get_conn()?;
        let count = conn.execute(
            "DELETE FROM tv_watchlist_added_episodes WHERE tvmaze_id = ?1",
            params![tvmaze_id],
        )?;
        println!("[TVMaze DB] Cleared {} tracked episodes for show {}", count, tvmaze_id);
        Ok(count)
    }

    /// Get show's watchlist auto-add settings
    pub fn tvmaze_get_watchlist_settings(&self, tvmaze_id: i64) -> Result<Option<(bool, bool, i32, bool, i32)>> {
        let conn = self.get_conn()?;
        let result = conn.query_row(
            "SELECT auto_add_to_watchlist, watchlist_reminder_enabled, watchlist_reminder_minutes,
                    watchlist_autoswitch_enabled, watchlist_autoswitch_seconds
             FROM tv_favorites WHERE tvmaze_id = ?1",
            params![tvmaze_id],
            |row| {
                Ok((
                    row.get::<_, Option<i64>>(0)?.unwrap_or(0) != 0,
                    row.get::<_, Option<i64>>(1)?.unwrap_or(1) != 0,
                    row.get::<_, Option<i64>>(2)?.unwrap_or(5) as i32,
                    row.get::<_, Option<i64>>(3)?.unwrap_or(0) != 0,
                    row.get::<_, Option<i64>>(4)?.unwrap_or(30) as i32,
                ))
            },
        ).optional()?;
        Ok(result)
    }

    /// Get channel by stream_id
    pub fn get_channel_by_id(&self, stream_id: &str) -> Result<Option<Channel>> {
        let conn = self.get_conn()?;
        let channel = conn
            .query_row(
                "SELECT stream_id, name, alias FROM channels WHERE stream_id = ?1",
                params![stream_id],
                |row| {
                    let stream_id: String = row.get(0)?;
                    let name: String = row.get(1)?;
                    let alias: Option<String> = row.get(2)?;
                    Ok(Channel {
                        stream_id,
                        name: alias.filter(|s| !s.is_empty()).unwrap_or(name),
                    })
                },
            )
            .optional()?;
        Ok(channel)
    }

    /// Get show's assigned channel_id
    pub fn tvmaze_get_show_channel(&self, tvmaze_id: i64) -> Result<Option<String>> {
        let conn = self.get_conn()?;
        let channel_id: Option<String> = conn
            .query_row(
                "SELECT channel_id FROM tv_favorites WHERE tvmaze_id = ?1",
                params![tvmaze_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(channel_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Regression test for the EPG insert busy_timeout leak. r2d2's
    // on_acquire customizer only runs when a connection is first CREATED, so
    // a connection returned to the pool with busy_timeout=0 stays at 0 for
    // every later checkout. The EPG insert path (epg_streaming.rs) relies on
    // this when it deliberately sets busy_timeout=0 for honest lock timing,
    // and must restore 30s itself before returning the connection — if a
    // future change assumes the pool re-applies it, every other writer
    // (update_source_meta, deletes, channel upserts) starts failing
    // instantly with "database is locked" under contention.
    #[test]
    fn pooled_connection_keeps_busy_timeout_across_checkouts() {
        use tempfile::tempdir;

        let dir = tempdir().expect("tempdir");
        let manager = SqliteConnectionManager::file(dir.path().join("test.db"));
        let pool = Pool::builder()
            .max_size(2)
            .connection_customizer(Box::new(BusyTimeoutCustomizer))
            .build(manager)
            .expect("pool");

        // Fresh connection: customizer applies 30s.
        {
            let conn = pool.get().expect("first conn");
            let ms: i64 = conn
                .query_row("PRAGMA busy_timeout", [], |r| r.get(0))
                .expect("pragma");
            assert_eq!(ms, 30_000, "on_acquire must apply 30s to new connections");
        }

        // Simulate the EPG insert path poisoning the connection.
        {
            let conn = pool.get().expect("second conn");
            conn.busy_timeout(std::time::Duration::ZERO)
                .expect("set 0");
        }

        // On reuse the pool does NOT re-apply the customizer — the 0 persists.
        {
            let conn = pool.get().expect("reused conn");
            let ms: i64 = conn
                .query_row("PRAGMA busy_timeout", [], |r| r.get(0))
                .expect("pragma");
            assert_eq!(
                ms, 0,
                "r2d2 does not re-run on_acquire on reuse — a busy_timeout=0 set \
                 on a checked-out connection persists for all later users. The \
                 EPG insert path must restore 30s itself before returning."
            );
        }
    }
}
