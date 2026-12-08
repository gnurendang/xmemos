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

//! Persistent Desktop Sticky Note session store (`xmemos_local.db`) and zero-extra-crate
//! cross-OS login autostart manager (Linux XDG Autostart, Windows HKCU Run, macOS LaunchAgents)
//! so pinned Desktop Sticky Notes survive OS shutdown/restart intact with exact geometry, color,
//! and Always-on-Top state.

use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::window::Color;

use crate::error::AppResult;
use crate::state::AppState;
use crate::store::memo;

pub const RESTORE_STICKIES_FLAG: &str = "--restore-stickies";
pub const MAX_STICKY_SESSIONS: usize = 8;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StickySessionRecord {
    pub memo_uid: String,
    pub title: String,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
    pub color: String,
    pub always_on_top: bool,
    pub is_open: bool,
}

pub fn normalize_sticky_color(raw: &str) -> &'static str {
    match raw.trim() {
        "slate" => "slate",
        "yellow" => "yellow",
        "blue" => "blue",
        "green" => "green",
        "pink" => "pink",
        "purple" => "purple",
        _ => "yellow",
    }
}

pub fn resolve_sticky_bg_color(color: &str, is_light: bool) -> Color {
    match (normalize_sticky_color(color), is_light) {
        ("slate", true) => Color(248, 249, 252, 255),
        ("slate", false) => Color(28, 28, 30, 255),
        ("blue", true) => Color(240, 249, 255, 255),
        ("blue", false) => Color(17, 28, 41, 255),
        ("green", true) => Color(240, 253, 244, 255),
        ("green", false) => Color(17, 33, 25, 255),
        ("pink", true) => Color(253, 242, 248, 255),
        ("pink", false) => Color(35, 20, 30, 255),
        ("purple", true) => Color(245, 243, 255, 255),
        ("purple", false) => Color(25, 22, 40, 255),
        (_, true) => Color(255, 251, 235, 255),
        (_, false) => Color(31, 28, 20, 255),
    }
}

pub fn sanitize_coord(v: Option<f64>) -> Option<f64> {
    v.filter(|n| n.is_finite() && (-4000.0..=12000.0).contains(n))
}

pub fn get_sticky_session(
    state: &AppState,
    memo_uid: &str,
) -> AppResult<Option<StickySessionRecord>> {
    let local = state.lock_local_db()?;
    let rec = local
        .query_row(
            "SELECT memo_uid, title, x, y, width, height, color, always_on_top, is_open
             FROM sticky_window_session
             WHERE memo_uid = ?1",
            params![memo_uid],
            |row| {
                let aot: i64 = row.get(7)?;
                let open: i64 = row.get(8)?;
                Ok(StickySessionRecord {
                    memo_uid: row.get(0)?,
                    title: row.get(1)?,
                    x: row.get(2)?,
                    y: row.get(3)?,
                    width: row.get(4)?,
                    height: row.get(5)?,
                    color: row.get(6)?,
                    always_on_top: aot != 0,
                    is_open: open != 0,
                })
            },
        )
        .optional()?;
    Ok(rec)
}

pub fn upsert_sticky_session(state: &AppState, rec: &StickySessionRecord) -> AppResult<()> {
    let color = normalize_sticky_color(&rec.color);
    let width = rec.width.clamp(240.0, 720.0);
    let height = rec.height.clamp(200.0, 860.0);
    let x = sanitize_coord(rec.x);
    let y = sanitize_coord(rec.y);
    let title = rec.title.trim();
    let safe_title = if title.is_empty() {
        "Xmemos Sticky Note"
    } else {
        title
    };
    let now = chrono::Utc::now().timestamp();

    let has_open = {
        let local = state.lock_local_db()?;
        local.execute(
            "INSERT INTO sticky_window_session
               (memo_uid, title, x, y, width, height, color, always_on_top, is_open, updated_ts)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(memo_uid) DO UPDATE SET
               title = excluded.title,
               x = COALESCE(excluded.x, sticky_window_session.x),
               y = COALESCE(excluded.y, sticky_window_session.y),
               width = excluded.width,
               height = excluded.height,
               color = excluded.color,
               always_on_top = excluded.always_on_top,
               is_open = excluded.is_open,
               updated_ts = excluded.updated_ts",
            params![
                rec.memo_uid,
                safe_title,
                x,
                y,
                width,
                height,
                color,
                if rec.always_on_top { 1_i64 } else { 0_i64 },
                if rec.is_open { 1_i64 } else { 0_i64 },
                now,
            ],
        )?;
        let open_count: i64 = local
            .query_row(
                "SELECT COUNT(1) FROM sticky_window_session WHERE is_open = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        open_count > 0
    };

    #[cfg(desktop)]
    sync_desktop_autostart(has_open);
    #[cfg(not(desktop))]
    let _ = has_open;

    Ok(())
}

pub fn mark_sticky_closed(state: &AppState, memo_uid: &str) -> AppResult<()> {
    let now = chrono::Utc::now().timestamp();
    let has_open = {
        let local = state.lock_local_db()?;
        local.execute(
            "UPDATE sticky_window_session SET is_open = 0, updated_ts = ?2 WHERE memo_uid = ?1",
            params![memo_uid, now],
        )?;
        let open_count: i64 = local
            .query_row(
                "SELECT COUNT(1) FROM sticky_window_session WHERE is_open = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        open_count > 0
    };

    #[cfg(desktop)]
    sync_desktop_autostart(has_open);
    #[cfg(not(desktop))]
    let _ = has_open;

    Ok(())
}

pub fn remove_sticky_session(state: &AppState, memo_uid: &str) -> AppResult<()> {
    let has_open = {
        let local = state.lock_local_db()?;
        local.execute(
            "DELETE FROM sticky_window_session WHERE memo_uid = ?1",
            params![memo_uid],
        )?;
        let open_count: i64 = local
            .query_row(
                "SELECT COUNT(1) FROM sticky_window_session WHERE is_open = 1",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        open_count > 0
    };

    #[cfg(desktop)]
    sync_desktop_autostart(has_open);
    #[cfg(not(desktop))]
    let _ = has_open;

    Ok(())
}

/// Returns up to `limit` open sticky sessions whose underlying memos still exist (`NORMAL`)
/// and are viewable by the active user. Automatically closes stale/deleted entries.
pub fn list_valid_open_sticky_sessions(
    state: &AppState,
    limit: usize,
) -> AppResult<Vec<StickySessionRecord>> {
    let candidates: Vec<StickySessionRecord> = {
        let local = state.lock_local_db()?;
        let mut stmt = local.prepare(
            "SELECT memo_uid, title, x, y, width, height, color, always_on_top, is_open
             FROM sticky_window_session
             WHERE is_open = 1
             ORDER BY updated_ts DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit as i64], |row| {
            let aot: i64 = row.get(7)?;
            let open: i64 = row.get(8)?;
            Ok(StickySessionRecord {
                memo_uid: row.get(0)?,
                title: row.get(1)?,
                x: row.get(2)?,
                y: row.get(3)?,
                width: row.get(4)?,
                height: row.get(5)?,
                color: row.get(6)?,
                always_on_top: aot != 0,
                is_open: open != 0,
            })
        })?;
        rows.collect::<std::result::Result<Vec<_>, _>>()?
    };

    if candidates.is_empty() {
        return Ok(Vec::new());
    }

    let viewer_id = state.current_user_id()?;
    let mut valid = Vec::new();
    let mut stale_uids = Vec::new();

    state.with_memos_db(|conn| {
        for rec in candidates {
            match memo::get_memo_by_uid(conn, &rec.memo_uid)? {
                Some(m) if m.row_status == "NORMAL" && memo::can_view_memo(&m, viewer_id) => {
                    valid.push(rec);
                }
                _ => {
                    stale_uids.push(rec.memo_uid);
                }
            }
        }
        Ok(())
    })?;

    if !stale_uids.is_empty() {
        if let Ok(local) = state.lock_local_db() {
            for uid in &stale_uids {
                let _ = local.execute(
                    "UPDATE sticky_window_session SET is_open = 0 WHERE memo_uid = ?1",
                    params![uid],
                );
            }
        }
        #[cfg(desktop)]
        if valid.is_empty() {
            sync_desktop_autostart(false);
        }
    }

    Ok(valid)
}

pub fn has_restore_stickies_arg<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .any(|arg| arg.as_ref() == RESTORE_STICKIES_FLAG)
}

/// Synchronizes native per-user OS login autostart so open Desktop Sticky Notes reappear
/// automatically after OS restart/shutdown, and removes autostart cleanly when none are open.
/// Skipped in Portable Mode (`portable.flag` / `XMEMOS_PORTABLE=1`) to leave zero host traces.
#[cfg(desktop)]
pub fn sync_desktop_autostart(enabled: bool) {
    if std::env::var_os("XMEMOS_DISABLE_AUTOSTART_SYNC").is_some()
        || tauri_plugin_xmemos_storage::resolve_portable_data_dir().is_some()
    {
        return;
    }

    #[cfg(target_os = "linux")]
    sync_linux_xdg_autostart(enabled);

    #[cfg(target_os = "windows")]
    sync_windows_registry_autostart(enabled);

    #[cfg(target_os = "macos")]
    sync_macos_launch_agent(enabled);
}

#[cfg(target_os = "linux")]
fn escape_desktop_exec_arg(arg: &str) -> String {
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    for ch in arg.chars() {
        if matches!(ch, '"' | '`' | '$' | '\\') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('"');
    out
}

#[cfg(target_os = "linux")]
fn sync_linux_xdg_autostart(enabled: bool) {
    use std::fs;
    use std::path::{Path, PathBuf};

    let config_root = std::env::var_os("XDG_CONFIG_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("HOME")
                .filter(|v| !v.is_empty())
                .map(|h| PathBuf::from(h).join(".config"))
        });

    let Some(config_dir) = config_root else {
        return;
    };
    let autostart_dir = config_dir.join("autostart");
    let entry_path = autostart_dir.join("org.xmemos.app.sticky-restore.desktop");

    if !enabled {
        let _ = fs::remove_file(&entry_path);
        return;
    }

    let exec_line = if Path::new("/.flatpak-info").exists() {
        format!("flatpak run org.xmemos.app {RESTORE_STICKIES_FLAG}")
    } else if let Ok(appimage) = std::env::var("APPIMAGE") {
        let trimmed = appimage.trim();
        if trimmed.is_empty() {
            return;
        }
        format!("{} {RESTORE_STICKIES_FLAG}", escape_desktop_exec_arg(trimmed))
    } else if let Ok(exe) = std::env::current_exe() {
        format!(
            "{} {RESTORE_STICKIES_FLAG}",
            escape_desktop_exec_arg(&exe.to_string_lossy())
        )
    } else {
        return;
    };

    let content = format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Version=1.0\n\
         Name=Xmemos Sticky Notes\n\
         Comment=Restore pinned Xmemos desktop sticky notes on login\n\
         Exec={exec_line}\n\
         Hidden=false\n\
         NoDisplay=true\n\
         Terminal=false\n\
         X-GNOME-Autostart-enabled=true\n"
    );

    if fs::create_dir_all(&autostart_dir).is_ok() {
        let _ = fs::write(&entry_path, content);
    }
}

#[cfg(target_os = "windows")]
fn sync_windows_registry_autostart(enabled: bool) {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    const VALUE_NAME: &str = "XmemosStickyNotes";

    if !enabled {
        let _ = Command::new("reg.exe")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["delete", RUN_KEY, "/v", VALUE_NAME, "/f"])
            .output();
        return;
    }

    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let cmd_value = format!("\"{}\" {RESTORE_STICKIES_FLAG}", exe.to_string_lossy());
    let _ = Command::new("reg.exe")
        .creation_flags(CREATE_NO_WINDOW)
        .args([
            "add",
            RUN_KEY,
            "/v",
            VALUE_NAME,
            "/t",
            "REG_SZ",
            "/d",
            &cmd_value,
            "/f",
        ])
        .output();
}

#[cfg(target_os = "macos")]
fn xml_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

#[cfg(target_os = "macos")]
fn sync_macos_launch_agent(enabled: bool) {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;

    let Some(home) = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
    else {
        return;
    };

    let agents_dir = home.join("Library").join("LaunchAgents");
    let plist_path = agents_dir.join("org.xmemos.app.sticky-restore.plist");

    if !enabled {
        let _ = fs::remove_file(&plist_path);
        return;
    }

    let Ok(exe) = std::env::current_exe() else {
        return;
    };

    let app_bundle = exe
        .ancestors()
        .find(|a| a.extension().and_then(|e| e.to_str()) == Some("app"))
        .map(std::path::Path::to_path_buf);

    let program_args_xml = if let Some(bundle) = app_bundle {
        format!(
            "    <string>/usr/bin/open</string>\n\
             \x20   <string>-a</string>\n\
             \x20   <string>{}</string>\n\
             \x20   <string>--args</string>\n\
             \x20   <string>{RESTORE_STICKIES_FLAG}</string>",
            xml_escape(&bundle.to_string_lossy())
        )
    } else {
        format!(
            "    <string>{}</string>\n\
             \x20   <string>{RESTORE_STICKIES_FLAG}</string>",
            xml_escape(&exe.to_string_lossy())
        )
    };

    let plist = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
         <plist version=\"1.0\">\n\
         <dict>\n\
           <key>Label</key>\n\
           <string>org.xmemos.app.sticky-restore</string>\n\
           <key>RunAtLoad</key>\n\
           <true/>\n\
           <key>ProgramArguments</key>\n\
           <array>\n\
         {program_args_xml}\n\
           </array>\n\
         </dict>\n\
         </plist>\n"
    );

    if fs::create_dir_all(&agents_dir).is_ok() && fs::write(&plist_path, plist).is_ok() {
        // Apple launchd requires LaunchAgent plists not be group/world writable (0600)
        let _ = fs::set_permissions(&plist_path, fs::Permissions::from_mode(0o600));
    }
}
