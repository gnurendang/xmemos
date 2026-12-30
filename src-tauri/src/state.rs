// Copyright (C) 2026 Xmemos Contributors
//
// This file is part of Xmemos.
//
// Xmemos is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Xmemos is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with Xmemos. If not, see https://www.gnu.org/licenses/.
//
// SPDX-License-Identifier: AGPL-3.0-or-later

use std::collections::HashMap;
use std::fs;
use std::time::{Duration, Instant};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;

use crate::error::{AppError, AppResult};
use crate::store::db::{open_local_db, open_memos_db};


/// In-memory brute-force rate limiter for local PIN and password verification.
/// Locks out after 5 consecutive failures with exponential backoff (15s..300s) and resets on success.
#[derive(Default)]
pub struct AuthRateLimiter {
    entries: HashMap<String, (u32, Option<Instant>)>,
}

impl AuthRateLimiter {
    pub fn check_allowed(&mut self, key: &str) -> AppResult<()> {
        let now = Instant::now();
        if let Some((_, Some(until))) = self.entries.get(key) {
            if now < *until {
                let wait_secs = until.saturating_duration_since(now).as_secs().max(1);
                return Err(AppError::Unauthorized(format!(
                    "Too many failed attempts. Please try again in {wait_secs}s."
                )));
            }
        }
        Ok(())
    }

    pub fn record_failure(&mut self, key: &str) {
        let entry = self.entries.entry(key.to_string()).or_insert((0, None));
        entry.0 = entry.0.saturating_add(1);
        if entry.0 >= 5 {
            let exp = (entry.0 - 5).min(5);
            let secs = (15_u64.saturating_mul(1_u64 << exp)).min(300);
            entry.1 = Some(Instant::now() + Duration::from_secs(secs));
        }
    }

    pub fn clear(&mut self, key: &str) {
        self.entries.remove(key);
    }
}

pub struct AppState {
    pub memos_db_path: PathBuf,
    pub local_db_path: PathBuf,
    pub media_root: PathBuf,
    pub cache_dir: PathBuf,
    pub app_version: String,
    pub memos_conn: Mutex<Option<Connection>>,
    pub local_conn: Mutex<Connection>,
    pub active_user_id: Mutex<Option<i64>>,
    pub sticky_launch_only: AtomicBool,
    pub auth_rate_limiter: Mutex<AuthRateLimiter>,
    #[cfg(desktop)]
    pub main_window_state: Mutex<crate::service::window_state::MainWindowState>,
}

impl AppState {
    pub fn initialize(
        db_dir: PathBuf,
        media_root: PathBuf,
        cache_dir: PathBuf,
        app_version: String,
    ) -> AppResult<Self> {
        fs::create_dir_all(&db_dir)?;

        let memos_db_path = db_dir.join("memos_prod.db");
        let local_db_path = db_dir.join("xmemos_local.db");

        let memos_conn = open_memos_db(&memos_db_path)?;
        let local_conn = open_local_db(&local_db_path)?;

        // Restore last active user session from xmemos_local.db if still valid in memos_prod.db
        let restored_user_id: Option<i64> = local_conn
            .query_row(
                "SELECT active_user_id FROM local_session WHERE id = 1",
                [],
                |row| row.get(0),
            )
            .ok()
            .flatten()
            .and_then(|uid: i64| {
                let exists: i64 = memos_conn
                    .query_row(
                        "SELECT COUNT(1) FROM user WHERE id = ?1 AND row_status = 'NORMAL'",
                        [uid],
                        |r| r.get(0),
                    )
                    .unwrap_or(0);
                if exists > 0 {
                    Some(uid)
                } else {
                    None
                }
            });

        #[cfg(desktop)]
        let main_window_state = crate::service::window_state::load_main_window_state(&local_conn);

        Ok(Self {
            memos_db_path,
            local_db_path,
            media_root,
            cache_dir,
            app_version,
            memos_conn: Mutex::new(Some(memos_conn)),
            local_conn: Mutex::new(local_conn),
            active_user_id: Mutex::new(restored_user_id),
            sticky_launch_only: AtomicBool::new(false),
            auth_rate_limiter: Mutex::new(AuthRateLimiter::default()),
            #[cfg(desktop)]
            main_window_state: Mutex::new(main_window_state),
        })
    }

    /// Runs non-blocking housekeeping (stale temp cleanup, 48 MiB LRU thumbnail cap, FTS5 parity check,
    /// and SQLite PRAGMA optimize) on a background thread after the app window is already interactive.
    pub fn run_background_startup_maintenance(&self) {
        const MAX_THUMBS_CACHE_BYTES: u64 = 48 * 1024 * 1024;
        // Yield so cold-start flash I/O stays 100% dedicated to WebView + first SQLite query
        #[cfg(target_os = "android")]
        let startup_delay_ms = 3000;
        #[cfg(not(target_os = "android"))]
        let startup_delay_ms = 1200;
        std::thread::sleep(std::time::Duration::from_millis(startup_delay_ms));

        let _ = fs::create_dir_all(self.media_root.join("assets").join("avatars"));
        let _ = fs::create_dir_all(self.media_root.join("backups"));
        let _ = fs::create_dir_all(self.media_root.join("temp"));
        let _ = fs::create_dir_all(self.cache_dir.join("thumbs"));

        let temp_dir = self.media_root.join("temp");
        if let Ok(entries) = fs::read_dir(&temp_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let _ = fs::remove_dir_all(&path);
                } else {
                    let _ = fs::remove_file(&path);
                }
            }
        }

        // Enforce strict 48 MiB LRU cap on thumbnail cache so cache stays fast and never bloats
        let thumbs_dir = self.thumbs_dir();
        if let Ok(entries) = fs::read_dir(&thumbs_dir) {
            let mut files: Vec<(PathBuf, u64, std::time::SystemTime)> = Vec::new();
            let mut total_bytes: u64 = 0;
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    if let Ok(meta) = entry.metadata() {
                        let len = meta.len();
                        let modified = meta.modified().unwrap_or(std::time::UNIX_EPOCH);
                        total_bytes = total_bytes.saturating_add(len);
                        files.push((path, len, modified));
                    }
                }
            }
            if total_bytes > MAX_THUMBS_CACHE_BYTES {
                files.sort_by_key(|(_, _, modified)| *modified);
                for (path, len, _) in files {
                    if total_bytes <= MAX_THUMBS_CACHE_BYTES {
                        break;
                    }
                    if fs::remove_file(&path).is_ok() {
                        total_bytes = total_bytes.saturating_sub(len);
                    }
                }
            }
        }

        let _ = crate::service::search::ensure_fts_index_ready(self);
        let _ = self.with_memos_db(|conn| {
            let _ = conn.execute_batch("PRAGMA optimize;");
            Ok(())
        });
    }

    /// Performs a fast, non-blocking WAL passive checkpoint and SQLite query-planner optimize on exit
    /// so closing the app is instant without risking WAL bloat or lock contention.
    pub fn prepare_fast_shutdown(&self) {
        if let Ok(guard) = self.memos_conn.try_lock() {
            if let Some(conn) = guard.as_ref() {
                let _ = conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE); PRAGMA optimize;");
            }
        }
        if let Ok(local) = self.local_conn.try_lock() {
            #[cfg(desktop)]
            if let Ok(win_state) = self.main_window_state.try_lock() {
                crate::service::window_state::save_main_window_state(&local, &win_state);
            }
            let _ = local.execute_batch("PRAGMA wal_checkpoint(PASSIVE); PRAGMA optimize;");
        }
    }

    pub fn with_memos_db<F, T>(&self, f: F) -> AppResult<T>
    where
        F: FnOnce(&Connection) -> AppResult<T>,
    {
        let guard = self
            .memos_conn
            .lock()
            .map_err(|e| AppError::Internal(format!("memos_conn lock poisoned: {e}")))?;
        let conn = guard
            .as_ref()
            .ok_or_else(|| AppError::Internal("memos_prod.db is temporarily closed".to_string()))?;
        f(conn)
    }

    pub fn lock_local_db(&self) -> AppResult<MutexGuard<'_, Connection>> {
        self.local_conn
            .lock()
            .map_err(|e| AppError::Internal(format!("local_conn lock poisoned: {e}")))
    }

    pub fn current_user_id(&self) -> AppResult<Option<i64>> {
        let guard = self
            .active_user_id
            .lock()
            .map_err(|e| AppError::Internal(format!("active_user_id lock poisoned: {e}")))?;
        Ok(*guard)
    }

    pub fn set_current_user_id(&self, user_id: Option<i64>) -> AppResult<()> {
        {
            let mut guard = self
                .active_user_id
                .lock()
                .map_err(|e| AppError::Internal(format!("active_user_id lock poisoned: {e}")))?;
            *guard = user_id;
        }
        let local = self.lock_local_db()?;
        let now = chrono::Utc::now().timestamp();
        local.execute(
            "INSERT INTO local_session (id, active_user_id, updated_ts) VALUES (1, ?1, ?2)
             ON CONFLICT(id) DO UPDATE SET active_user_id = excluded.active_user_id, updated_ts = excluded.updated_ts",
            rusqlite::params![user_id, now],
        )?;
        Ok(())
    }


    pub fn check_auth_rate_limit(&self, key: &str) -> AppResult<()> {
        let mut guard = self
            .auth_rate_limiter
            .lock()
            .map_err(|e| AppError::Internal(format!("auth_rate_limiter lock poisoned: {e}")))?;
        guard.check_allowed(key)
    }

    pub fn record_auth_failure(&self, key: &str) {
        if let Ok(mut guard) = self.auth_rate_limiter.lock() {
            guard.record_failure(key);
        }
    }

    pub fn clear_auth_failures(&self, key: &str) {
        if let Ok(mut guard) = self.auth_rate_limiter.lock() {
            guard.clear(key);
        }
    }

    pub fn assets_dir(&self) -> PathBuf {
        self.media_root.join("assets")
    }

    pub fn backups_dir(&self) -> PathBuf {
        self.media_root.join("backups")
    }

    pub fn temp_dir(&self) -> PathBuf {
        self.media_root.join("temp")
    }

    pub fn thumbs_dir(&self) -> PathBuf {
        self.cache_dir.join("thumbs")
    }
}
