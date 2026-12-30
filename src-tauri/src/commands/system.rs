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

use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::{window::Color, AppHandle, Emitter, Manager, State};
#[cfg(mobile)]
use tauri_plugin_xmemos_storage::XmemosStorageExt;

use crate::error::{AppError, AppResult};
use crate::service::auth::{
    require_admin_or_host, require_authenticated_user, PREF_REQUIRE_PASSWORD_AFTER_SIGN_OUT,
};
use crate::service::sticky_session::{self, StickySessionRecord};
#[cfg(desktop)]
use crate::service::window_pin;
use crate::service::window_pin::AlwaysOnTopResult;
use crate::state::AppState;
use crate::store::db::memos_schema::MEMOS_COMPATIBLE_SCHEMA_VERSION;
use crate::store::system_setting::{self, SystemSetting};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    pub app_version: String,
    pub memos_schema_version: String,
    pub license: String,
    pub sqlite_version: String,
    pub journal_mode: String,
    pub media_root: String,
    pub platform: String,
    pub target_arch: String,
    pub portable_mode: bool,
}

#[tauri::command]
pub fn system_get_info(state: State<'_, AppState>) -> AppResult<SystemInfo> {
    let (sqlite_version, journal_mode) = state.with_memos_db(|conn| {
        let ver: String = conn.query_row("SELECT sqlite_version()", [], |r| r.get(0))?;
        let jm: String = conn.query_row("PRAGMA journal_mode", [], |r| r.get(0))?;
        Ok((ver, jm))
    })?;

    #[cfg(desktop)]
    let portable_mode = tauri_plugin_xmemos_storage::resolve_portable_data_dir().is_some();
    #[cfg(not(desktop))]
    let portable_mode = false;

    Ok(SystemInfo {
        app_version: state.app_version.clone(),
        memos_schema_version: MEMOS_COMPATIBLE_SCHEMA_VERSION.to_string(),
        license: "AGPL-3.0-or-later".to_string(),
        sqlite_version,
        journal_mode,
        media_root: state.media_root.to_string_lossy().to_string(),
        platform: std::env::consts::OS.to_string(),
        target_arch: std::env::consts::ARCH.to_string(),
        portable_mode,
    })
}

#[tauri::command]
pub fn system_list_settings(state: State<'_, AppState>) -> AppResult<Vec<SystemSetting>> {
    state.with_memos_db(system_setting::list_system_settings)
}

#[tauri::command]
pub fn system_upsert_setting(
    state: State<'_, AppState>,
    name: String,
    value: String,
    description: Option<String>,
) -> AppResult<SystemSetting> {
    let _ = require_admin_or_host(&state)?;
    let trimmed_name = name.trim();
    let trimmed_value = value.trim();

    if trimmed_name == system_setting::SETTING_MAX_UPLOAD_SIZE_MB {
        let parsed = trimmed_value.parse::<u64>().map_err(|_| {
            AppError::Validation(
                "Upload size limit must be a non-negative whole number in MB (0 for unlimited)."
                    .to_string(),
            )
        })?;
        if parsed > system_setting::MAX_ALLOWED_UPLOAD_SIZE_MB {
            return Err(AppError::Validation(format!(
                "Upload size limit cannot exceed {} MB.",
                system_setting::MAX_ALLOWED_UPLOAD_SIZE_MB
            )));
        }
    }

    state.with_memos_db(|conn| {
        system_setting::upsert_system_setting(
            conn,
            trimmed_name,
            trimmed_value,
            description.as_deref().unwrap_or(""),
        )
    })
}

#[tauri::command]
pub fn system_get_local_pref(state: State<'_, AppState>, key: String) -> AppResult<Option<String>> {
    let local = state.lock_local_db()?;
    let val = local
        .query_row(
            "SELECT value FROM local_pref WHERE key = ?1",
            params![key],
            |r| r.get::<_, String>(0),
        )
        .ok();
    Ok(val)
}

#[tauri::command]
pub fn system_set_local_pref(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> AppResult<()> {
    // Device-level Local App Lock policy requires HOST/ADMIN; safety preferences require auth
    if key == PREF_REQUIRE_PASSWORD_AFTER_SIGN_OUT {
        let _ = require_admin_or_host(&state)?;
    } else if key == "confirm_before_delete" {
        let _ = require_authenticated_user(&state)?;
    }

    let local = state.lock_local_db()?;
    local.execute(
        "INSERT INTO local_pref (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

/// Reveals and focuses the main window once the frontend has painted its first frame,
/// eliminating gray/white/black OS & WebView startup flashes.
#[tauri::command]
pub fn system_is_sticky_launch_mode(state: State<'_, AppState>) -> bool {
    state
        .sticky_launch_only
        .load(std::sync::atomic::Ordering::SeqCst)
}

#[tauri::command]
pub fn app_show_main_window(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    if state
        .sticky_launch_only
        .load(std::sync::atomic::Ordering::SeqCst)
    {
        return Ok(());
    }
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(desktop)]
        let _ = window.set_skip_taskbar(false);
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(())
}

/// Synchronizes native WebView/Window background color with the active Light/Dark theme.
#[tauri::command]
pub fn system_set_window_theme_bg(app: AppHandle, is_dark: bool) -> AppResult<()> {
    #[cfg(mobile)]
    {
        let _ = app.xmemos_storage().set_startup_theme(is_dark);
    }
    if let Some(window) = app.get_webview_window("main") {
        let color = if is_dark {
            Color(0, 0, 0, 255)
        } else {
            Color(242, 242, 247, 255)
        };
        let _ = window.set_background_color(Some(color));
    }
    Ok(())
}

#[cfg(desktop)]
const MAX_STICKY_WINDOWS: usize = sticky_session::MAX_STICKY_SESSIONS;

fn validate_sticky_memo_uid(uid: &str) -> AppResult<&str> {
    let trimmed = uid.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::Validation("Invalid memo UID".to_string()));
    }
    Ok(trimmed)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenStickyWindowPayload {
    pub memo_uid: String,
    pub title: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub color: Option<String>,
    pub always_on_top: Option<bool>,
    pub bg_rgb: Option<[u8; 3]>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveStickySessionPayload {
    pub memo_uid: String,
    pub title: Option<String>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    pub color: Option<String>,
    pub always_on_top: Option<bool>,
    pub is_open: Option<bool>,
}

/// Persists a Desktop Sticky Note's geometry, palette, Always-on-Top state, and open status
/// to `xmemos_local.db` and syncs OS login autostart so it survives OS restart/shutdown intact.
#[tauri::command]
pub fn system_save_sticky_session(
    state: State<'_, AppState>,
    payload: SaveStickySessionPayload,
) -> AppResult<()> {
    let uid = validate_sticky_memo_uid(&payload.memo_uid)?;
    let existing = sticky_session::get_sticky_session(&state, uid)?;
    let record = StickySessionRecord {
        memo_uid: uid.to_string(),
        title: payload
            .title
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
            .or_else(|| existing.as_ref().map(|e| e.title.clone()))
            .unwrap_or_else(|| "Xmemos Sticky Note".to_string()),
        x: payload.x.or_else(|| existing.as_ref().and_then(|e| e.x)),
        y: payload.y.or_else(|| existing.as_ref().and_then(|e| e.y)),
        width: payload
            .width
            .or_else(|| existing.as_ref().map(|e| e.width))
            .unwrap_or(332.0),
        height: payload
            .height
            .or_else(|| existing.as_ref().map(|e| e.height))
            .unwrap_or(356.0),
        color: payload
            .color
            .or_else(|| existing.as_ref().map(|e| e.color.clone()))
            .unwrap_or_else(|| "yellow".to_string()),
        always_on_top: payload
            .always_on_top
            .or_else(|| existing.as_ref().map(|e| e.always_on_top))
            .unwrap_or(false),
        is_open: payload.is_open.unwrap_or(true),
    };
    sticky_session::upsert_sticky_session(&state, &record)
}

/// Marks a Desktop Sticky Note as explicitly closed by the user (preserving its last geometry/color
/// for future re-opening while removing it from OS restart auto-restore).
#[tauri::command]
pub fn system_close_sticky_session(state: State<'_, AppState>, memo_uid: String) -> AppResult<()> {
    let uid = validate_sticky_memo_uid(&memo_uid)?;
    sticky_session::mark_sticky_closed(&state, uid)
}

/// Opens or focuses a lightweight, RAM-efficient MS Sticky Notes-style floating Desktop window
/// for a specific memo (`/sticky/<uid>`). Async command per Tauri v2 docs to avoid WebView2 deadlock.
#[tauri::command]
pub async fn system_open_sticky_memo_window(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: OpenStickyWindowPayload,
) -> AppResult<()> {
    let uid = validate_sticky_memo_uid(&payload.memo_uid)?;

    #[cfg(desktop)]
    {
        let persisted = sticky_session::get_sticky_session(&state, uid).ok().flatten();
        let base_title = payload
            .title
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_string)
            .or_else(|| persisted.as_ref().map(|p| p.title.clone()))
            .unwrap_or_else(|| "Xmemos Sticky Note".to_string());
        let w = payload
            .width
            .or_else(|| persisted.as_ref().map(|p| p.width))
            .unwrap_or(332.0)
            .clamp(240.0, 720.0);
        let h = payload
            .height
            .or_else(|| persisted.as_ref().map(|p| p.height))
            .unwrap_or(356.0)
            .clamp(200.0, 860.0);
        let x = payload.x.or_else(|| persisted.as_ref().and_then(|p| p.x));
        let y = payload.y.or_else(|| persisted.as_ref().and_then(|p| p.y));
        let color = payload
            .color
            .clone()
            .or_else(|| persisted.as_ref().map(|p| p.color.clone()))
            .unwrap_or_else(|| "yellow".to_string());
        let always_on_top = payload
            .always_on_top
            .or_else(|| persisted.as_ref().map(|p| p.always_on_top))
            .unwrap_or(false);

        let label = format!("sticky-{uid}");
        if let Some(existing) = app.get_webview_window(&label) {
            let _ = sticky_session::upsert_sticky_session(
                &state,
                &StickySessionRecord {
                    memo_uid: uid.to_string(),
                    title: base_title,
                    x,
                    y,
                    width: w,
                    height: h,
                    color,
                    always_on_top,
                    is_open: true,
                },
            );
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(());
        }

        // Smart RAM guard: cap concurrent floating sticky note windows
        let open_sticky_count = app
            .webview_windows()
            .keys()
            .filter(|k| k.starts_with("sticky-"))
            .count();
        if open_sticky_count >= MAX_STICKY_WINDOWS {
            return Err(AppError::Validation(format!(
                "Maximum {MAX_STICKY_WINDOWS} sticky note windows are already open. Close one to keep RAM usage low."
            )));
        }

        let short_uid: String = uid.chars().take(8).collect();
        let win_title = format!("{base_title} · Xmemos [{short_uid}]");

        let bg_color = if let Some([r, g, b]) = payload.bg_rgb {
            Color(r, g, b, 255)
        } else {
            let is_light = state
                .lock_local_db()
                .ok()
                .and_then(|local| {
                    local
                        .query_row(
                            "SELECT value FROM local_pref WHERE key = 'theme_mode'",
                            [],
                            |r| r.get::<_, String>(0),
                        )
                        .ok()
                })
                .as_deref()
                == Some("light");
            sticky_session::resolve_sticky_bg_color(&color, is_light)
        };

        let mut builder = tauri::WebviewWindowBuilder::new(
            &app,
            label.clone(),
            tauri::WebviewUrl::App(format!("sticky/{uid}").into()),
        )
        .title(win_title)
        .inner_size(w, h)
        .min_inner_size(240.0, 200.0)
        .max_inner_size(720.0, 860.0)
        .resizable(true)
        .maximizable(false)
        .decorations(false)
        .always_on_top(always_on_top)
        .background_color(bg_color)
        .visible(false);

        if let (Some(px), Some(py)) = (
            sticky_session::sanitize_coord(x),
            sticky_session::sanitize_coord(y),
        ) {
            builder = builder.position(px, py);
        } else {
            builder = builder.center();
        }

        let sticky_win = builder
            .build()
            .map_err(|e| AppError::Internal(format!("Failed to open sticky memo window: {e}")))?;
        if let Some(icon) = app.default_window_icon().cloned() {
            let _ = sticky_win.set_icon(icon);
        }

        let _ = sticky_session::upsert_sticky_session(
            &state,
            &StickySessionRecord {
                memo_uid: uid.to_string(),
                title: base_title,
                x,
                y,
                width: w,
                height: h,
                color,
                always_on_top,
                is_open: true,
            },
        );

        // Failsafe reveal so the sticky window can never stay hidden if frontend reveal is delayed
        let failsafe_app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(700));
            if let Some(win) = failsafe_app.get_webview_window(&label) {
                let _ = win.show();
                let _ = win.set_focus();
            }
        });
        Ok(())
    }

    #[cfg(not(desktop))]
    {
        let _ = (app, state, uid);
        Err(AppError::Validation(
            "Floating sticky windows are only available on Desktop".to_string(),
        ))
    }
}

fn validate_internal_route(route: &str) -> AppResult<&str> {
    let trimmed = route.trim();
    if !trimmed.starts_with('/')
        || trimmed.starts_with("//")
        || trimmed.len() > 256
        || trimmed.contains("..")
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err(AppError::Validation("Invalid internal route".to_string()));
    }
    Ok(trimmed)
}

/// Focuses the main Xmemos window (recreating it cleanly if previously closed while sticky notes
/// stayed open) and navigates it to an internal route (e.g. `/memo/<uid>`, `/map?memo=<uid>`).
#[tauri::command]
pub async fn system_focus_main_route(
    app: AppHandle,
    state: State<'_, AppState>,
    route: String,
) -> AppResult<()> {
    let safe_route = validate_internal_route(&route)?;
    state
        .sticky_launch_only
        .store(false, std::sync::atomic::Ordering::SeqCst);
    if let Some(main_win) = app.get_webview_window("main") {
        #[cfg(desktop)]
        {
            let _ = main_win.set_skip_taskbar(false);
            let _ = main_win.unminimize();
        }
        let _ = main_win.show();
        let _ = main_win.set_focus();
        let _ = app.emit_to("main", "xmemos:navigate-main", safe_route);
        return Ok(());
    }

    #[cfg(desktop)]
    {
        let is_light = state
            .lock_local_db()
            .ok()
            .and_then(|local| {
                local
                    .query_row(
                        "SELECT value FROM local_pref WHERE key = 'theme_mode'",
                        [],
                        |r| r.get::<_, String>(0),
                    )
                    .ok()
            })
            .as_deref()
            == Some("light");
        let bg = if is_light {
            Color(242, 242, 247, 255)
        } else {
            Color(0, 0, 0, 255)
        };
        let app_route = safe_route.trim_start_matches('/');
        let win = tauri::WebviewWindowBuilder::new(
            &app,
            "main",
            tauri::WebviewUrl::App(app_route.into()),
        )
        .title("Xmemos")
        .inner_size(1180.0, 780.0)
        .min_inner_size(360.0, 540.0)
        .resizable(true)
        .center()
        .decorations(false)
        .background_color(bg)
        .visible(false)
        .build()
        .map_err(|e| AppError::Internal(format!("Failed to reopen main window: {e}")))?;
        if let Ok(saved_win) = state.main_window_state.lock() {
            crate::service::window_state::restore_main_window_state(&win, &saved_win);
        }
        if let Some(icon) = app.default_window_icon().cloned() {
            let _ = win.set_icon(icon);
        }
        let _ = win.show();
        let _ = win.set_focus();
    }

    Ok(())
}

/// Focuses the main Xmemos window and navigates straight to `/memo/<uid>`.
#[tauri::command]
pub async fn system_focus_main_memo(
    app: AppHandle,
    state: State<'_, AppState>,
    memo_uid: String,
) -> AppResult<()> {
    let uid = validate_sticky_memo_uid(&memo_uid)?;
    system_focus_main_route(app, state, format!("/memo/{uid}")).await
}

/// Cross-OS Always-on-Top toggle for floating Desktop Sticky Note windows (`sticky-*`).
/// Returns the verified OS always-on-top state after applying it.
#[tauri::command]
pub async fn system_set_sticky_always_on_top(
    app: AppHandle,
    label: String,
    always_on_top: bool,
) -> AppResult<AlwaysOnTopResult> {
    let trimmed = label.trim();
    if !trimmed.starts_with("sticky-") || trimmed.len() > 80 {
        return Err(AppError::Validation("Invalid sticky window label".to_string()));
    }
    #[cfg(desktop)]
    {
        if let Some(win) = app.get_webview_window(trimmed) {
            return window_pin::apply_window_always_on_top(&win, always_on_top);
        }
        Ok(AlwaysOnTopResult {
            active: false,
            supported: false,
            backend: "missing".to_string(),
        })
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, always_on_top);
        Ok(AlwaysOnTopResult {
            active: false,
            supported: false,
            backend: "mobile".to_string(),
        })
    }
}

/// Retrieves the current device location using the 100% FOSS native Android `LocationManager`.
#[tauri::command]
pub async fn system_get_current_location(
    app: AppHandle,
) -> Result<tauri_plugin_xmemos_storage::CurrentLocationResponse, String> {
    #[cfg(mobile)]
    {
        let app_handle = app.clone();
        tauri::async_runtime::spawn_blocking(move || {
            app_handle
                .xmemos_storage()
                .get_current_location()
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("Location task failed: {e}"))?
    }
    #[cfg(not(mobile))]
    {
        let _ = app;
        Ok(tauri_plugin_xmemos_storage::CurrentLocationResponse {
            ok: false,
            latitude: None,
            longitude: None,
            accuracy: None,
            provider: None,
            error_code: Some("UNAVAILABLE".to_string()),
            error_message: Some("Native GPS location is Android-only".to_string()),
            stale: None,
            age_ms: None,
        })
    }
}

/// Opens geographic coordinates with a native Android `geo:` intent (or OsmAnd/web fallback).
#[tauri::command]
pub async fn system_open_geo_location(
    app: AppHandle,
    latitude: f64,
    longitude: f64,
    label: String,
) -> Result<tauri_plugin_xmemos_storage::OpenGeoLocationResponse, String> {
    #[cfg(mobile)]
    {
        let app_handle = app.clone();
        let req = tauri_plugin_xmemos_storage::OpenGeoLocationRequest {
            latitude,
            longitude,
            label,
        };
        tauri::async_runtime::spawn_blocking(move || {
            app_handle
                .xmemos_storage()
                .open_geo_location(req)
                .map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("Geo intent task failed: {e}"))?
    }
    #[cfg(not(mobile))]
    {
        let _ = (app, latitude, longitude, label);
        Ok(tauri_plugin_xmemos_storage::OpenGeoLocationResponse {
            ok: false,
            opened_with: None,
            error_message: Some("Native geo intent is Android-only".to_string()),
        })
    }
}
