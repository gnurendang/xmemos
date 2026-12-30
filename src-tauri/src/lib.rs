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

pub mod commands;
pub mod error;
pub mod service;
pub mod state;
pub mod store;

use std::path::PathBuf;
#[cfg(desktop)]
use std::time::Duration;

use tauri::http::{header, Response, StatusCode};
#[cfg(not(target_os = "android"))]
use tauri::window::Color;
use tauri::Manager;
use tauri_plugin_xmemos_storage::XmemosStorageExt;

use crate::service::media;
#[cfg(desktop)]
use crate::service::sticky_session::{self, StickySessionRecord};
use crate::state::AppState;
use crate::store::{memo, resource};

fn parse_byte_range(range_header: &str, total_len: usize) -> Option<(usize, usize)> {
    if total_len == 0 {
        return None;
    }
    let spec = range_header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;
    if start_str.is_empty() {
        let suffix: usize = end_str.trim().parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: usize = start_str.trim().parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        end_str.trim().parse::<usize>().ok()?.min(total_len - 1)
    };
    if start > end {
        return None;
    }
    Some((start, end))
}

fn resolve_allowed_media_origin(request: &tauri::http::Request<Vec<u8>>) -> &'static str {
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .map(str::trim);
    match origin {
        Some("tauri://localhost") => "tauri://localhost",
        Some("http://tauri.localhost") => "http://tauri.localhost",
        Some("https://tauri.localhost") => "https://tauri.localhost",
        Some("http://localhost:1420") => "http://localhost:1420",
        Some("http://xmemos-media.localhost") => "http://xmemos-media.localhost",
        Some("https://xmemos-media.localhost") => "https://xmemos-media.localhost",
        _ => "tauri://localhost",
    }
}

fn handle_media_protocol(
    app: &tauri::AppHandle,
    request: &tauri::http::Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let allowed_origin = resolve_allowed_media_origin(request);
    if request.method() == tauri::http::Method::OPTIONS {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
            .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
            .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "Range, Content-Type")
            .body(Vec::new())
            .unwrap_or_default();
    }

    let uri = request.uri();
    let raw_path = uri.path().trim_start_matches('/');
    let uid = raw_path
        .strip_prefix("localhost/")
        .unwrap_or(raw_path)
        .trim_matches('/');
    if uid.is_empty()
        || uid.len() > 64
        || !uid
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
            .body(b"Invalid resource identifier".to_vec())
            .unwrap_or_default();
    }

    let prefer_thumb = uri.query().is_some_and(|q| q.contains("thumb=1"));
    let is_head = request.method() == tauri::http::Method::HEAD;
    let state = app.state::<AppState>();
    let viewer_id = match state.current_user_id() {
        Ok(v) => v,
        Err(_) => {
            return Response::builder()
                .status(StatusCode::INTERNAL_SERVER_ERROR)
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
                .body(Vec::new())
                .unwrap_or_default();
        }
    };

    let resource_opt = state.with_memos_db(|conn| {
        let Some(res) = resource::get_resource_by_uid(conn, uid)? else {
            return Ok(None);
        };
        // Verify visibility permissions against SQLite before streaming bytes
        if let Some(memo_id) = res.memo_id {
            if let Some(m) = memo::get_memo_by_id(conn, memo_id)? {
                if !memo::can_view_memo(&m, viewer_id) {
                    return Err(crate::error::AppError::Forbidden(
                        "Forbidden media access".to_string(),
                    ));
                }
            }
        } else if viewer_id != Some(res.creator_id) {
            return Err(crate::error::AppError::Forbidden(
                "Unbound resource is private to creator".to_string(),
            ));
        }
        Ok(Some(res))
    });

    match resource_opt {
        Ok(Some(res)) => match media::read_resource_bytes(&state, &res, prefer_thumb) {
            Ok((bytes, mime)) => {
                let total_len = bytes.len();
                if let Some(range_val) = request
                    .headers()
                    .get(header::RANGE)
                    .and_then(|v| v.to_str().ok())
                {
                    if let Some((start, end)) = parse_byte_range(range_val, total_len) {
                        let slice_len = end - start + 1;
                        let body = if is_head {
                            Vec::new()
                        } else {
                            bytes[start..=end].to_vec()
                        };
                        return Response::builder()
                            .status(StatusCode::PARTIAL_CONTENT)
                            .header(header::CONTENT_TYPE, mime)
                            .header(header::ACCEPT_RANGES, "bytes")
                            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{total_len}"))
                            .header(header::CONTENT_LENGTH, slice_len.to_string())
                            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
                            .header(header::CACHE_CONTROL, "private, max-age=86400")
                            .body(body)
                            .unwrap_or_default();
                    }
                    return Response::builder()
                        .status(StatusCode::RANGE_NOT_SATISFIABLE)
                        .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
                        .body(Vec::new())
                        .unwrap_or_default();
                }

                let body = if is_head { Vec::new() } else { bytes };
                Response::builder()
                    .status(StatusCode::OK)
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(header::CONTENT_LENGTH, total_len.to_string())
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
                    .header(header::CACHE_CONTROL, "private, max-age=86400")
                    .body(body)
                    .unwrap_or_default()
            }
            Err(_) => Response::builder()
                .status(StatusCode::NOT_FOUND)
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
                .body(b"Media file not found".to_vec())
                .unwrap_or_default(),
        },
        Ok(None) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
            .body(b"Resource not found".to_vec())
            .unwrap_or_default(),
        Err(crate::error::AppError::Forbidden(_)) => Response::builder()
            .status(StatusCode::FORBIDDEN)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
            .body(b"Forbidden".to_vec())
            .unwrap_or_default(),
        Err(_) => Response::builder()
            .status(StatusCode::INTERNAL_SERVER_ERROR)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, allowed_origin)
            .header(header::VARY, "Origin")
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox")
            .body(Vec::new())
            .unwrap_or_default(),
    }
}

#[cfg(desktop)]
fn spawn_sticky_window_from_record(
    handle: &tauri::AppHandle,
    rec: &StickySessionRecord,
    is_light: bool,
) -> bool {
    let label = format!("sticky-{}", rec.memo_uid);
    if handle.get_webview_window(&label).is_some() {
        return true;
    }

    let short_uid: String = rec.memo_uid.chars().take(8).collect();
    let title = if rec.title.trim().is_empty() {
        format!("Xmemos Sticky Note [{short_uid}]")
    } else {
        format!("{} · Xmemos [{short_uid}]", rec.title.trim())
    };
    let w = rec.width.clamp(240.0, 720.0);
    let h = rec.height.clamp(200.0, 860.0);
    let bg_color = sticky_session::resolve_sticky_bg_color(&rec.color, is_light);

    let mut builder = tauri::WebviewWindowBuilder::new(
        handle,
        label.clone(),
        tauri::WebviewUrl::App(format!("sticky/{}", rec.memo_uid).into()),
    )
    .title(title)
    .inner_size(w, h)
    .min_inner_size(240.0, 200.0)
    .max_inner_size(720.0, 860.0)
    .resizable(true)
    .maximizable(false)
    .decorations(false)
    .always_on_top(rec.always_on_top)
    .background_color(bg_color)
    .visible(false);

    if let (Some(px), Some(py)) = (
        sticky_session::sanitize_coord(rec.x),
        sticky_session::sanitize_coord(rec.y),
    ) {
        builder = builder.position(px, py);
    } else {
        builder = builder.center();
    }

    if let Ok(win) = builder.build() {
        if let Some(icon) = handle.default_window_icon().cloned() {
            let _ = win.set_icon(icon);
        }
        let failsafe_sticky = handle.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(700));
            if let Some(win) = failsafe_sticky.get_webview_window(&label) {
                let _ = win.show();
            }
        });
        true
    } else {
        false
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_xmemos_storage::init())
        .register_uri_scheme_protocol("xmemos-media", |ctx, request| {
            handle_media_protocol(ctx.app_handle(), &request)
        })
        .setup(|app| {
            let handle = app.handle();

            #[cfg(desktop)]
            let (db_dir, cache_dir) =
                if let Some(portable_base) = tauri_plugin_xmemos_storage::resolve_portable_data_dir() {
                    (portable_base.join("db"), portable_base.join("cache"))
                } else {
                    (
                        handle.path().app_data_dir()?.join("db"),
                        handle.path().app_cache_dir()?,
                    )
                };

            #[cfg(not(desktop))]
            let (db_dir, cache_dir) = (
                handle.path().app_data_dir()?.join("db"),
                handle.path().app_cache_dir()?,
            );

            let media_root = match handle.xmemos_storage().get_media_root() {
                Ok(info) => PathBuf::from(info.root_path),
                Err(_) => handle.path().app_data_dir()?.join("media"),
            };

            let app_version = app.package_info().version.to_string();
            let app_state = AppState::initialize(db_dir, media_root, cache_dir, app_version)
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;

            // Match native WebView background to persisted Light theme before first show
            // (On Android, XmemosStartupOptimizer.applyOnLoad() already applies it from SharedPreferences.)
            #[cfg(not(target_os = "android"))]
            let is_light_theme = {
                let saved_theme: Option<String> = app_state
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
                    });
                let is_light = saved_theme.as_deref() == Some("light");
                if is_light {
                    if let Some(window) = app.get_webview_window("main") {
                        let _ = window.set_background_color(Some(Color(242, 242, 247, 255)));
                    }
                }
                is_light
            };

            // Ensure frameless integrated macOS-style window header & restore saved Desktop bounds/fullscreen/maximize
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_decorations(false);
                if let Some(icon) = app.default_window_icon().cloned() {
                    let _ = window.set_icon(icon);
                }
                if let Ok(saved_win) = app_state.main_window_state.lock() {
                    crate::service::window_state::restore_main_window_state(&window, &saved_win);
                }
            }

            app.manage(app_state);

            // Offload temp cleanup & FTS5 parity check to a background thread for instant launch
            let bg_handle = app.handle().clone();
            std::thread::spawn(move || {
                let state = bg_handle.state::<AppState>();
                state.run_background_startup_maintenance();
            });

            // Desktop sticky-only launch (`--open-memo=<uid>`), OS-boot restore (`--restore-stickies`),
            // and normal-launch sticky session restoration + failsafe reveal.
            #[cfg(desktop)]
            {
                let args: Vec<String> = std::env::args().collect();
                let sticky_uid = tauri_plugin_xmemos_storage::extract_open_memo_uid_from_args(&args);
                let restore_stickies_only = sticky_session::has_restore_stickies_arg(&args);

                let st = app.state::<AppState>();
                let has_host = st
                    .with_memos_db(|conn| {
                        let c: i64 = conn
                            .query_row(
                                "SELECT COUNT(1) FROM user WHERE role = 'HOST' AND row_status = 'NORMAL'",
                                [],
                                |r| r.get(0),
                            )
                            .unwrap_or(0);
                        Ok(c > 0)
                    })
                    .unwrap_or(false);
                let active_uid = st.current_user_id().ok().flatten();
                let has_pin_lock = active_uid
                    .and_then(|user_id| {
                        st.lock_local_db().ok().and_then(|local| {
                            local
                                .query_row(
                                    "SELECT pin_hash FROM user_lock WHERE user_id = ?1",
                                    [user_id],
                                    |r| r.get::<_, Option<String>>(0),
                                )
                                .ok()
                                .flatten()
                        })
                    })
                    .is_some_and(|p| !p.is_empty());

                let mut opened_sticky_only = false;

                if let Some(uid) = sticky_uid {
                    if has_host && !has_pin_lock {
                        st.sticky_launch_only
                            .store(true, std::sync::atomic::Ordering::SeqCst);
                        if let Some(main_win) = app.get_webview_window("main") {
                            let _ = main_win.hide();
                            let _ = main_win.set_skip_taskbar(true);
                        }
                        let _ = handle.xmemos_storage().consume_pending_memo_shortcut();

                        let persisted = sticky_session::get_sticky_session(&st, &uid)
                            .ok()
                            .flatten();
                        let record = StickySessionRecord {
                            memo_uid: uid.clone(),
                            title: persisted
                                .as_ref()
                                .map(|p| p.title.clone())
                                .unwrap_or_else(|| "Xmemos Sticky Note".to_string()),
                            x: persisted.as_ref().and_then(|p| p.x),
                            y: persisted.as_ref().and_then(|p| p.y),
                            width: persisted.as_ref().map(|p| p.width).unwrap_or(332.0),
                            height: persisted.as_ref().map(|p| p.height).unwrap_or(356.0),
                            color: persisted
                                .as_ref()
                                .map(|p| p.color.clone())
                                .unwrap_or_else(|| "yellow".to_string()),
                            always_on_top: persisted
                                .as_ref()
                                .map(|p| p.always_on_top)
                                .unwrap_or(false),
                            is_open: true,
                        };

                        if spawn_sticky_window_from_record(handle, &record, is_light_theme) {
                            let _ = sticky_session::upsert_sticky_session(&st, &record);
                            opened_sticky_only = true;
                        } else {
                            st.sticky_launch_only
                                .store(false, std::sync::atomic::Ordering::SeqCst);
                        }
                    }
                } else if restore_stickies_only {
                    // Launched automatically at OS login to restore pinned Desktop Sticky Notes
                    st.sticky_launch_only
                        .store(true, std::sync::atomic::Ordering::SeqCst);
                    if let Some(main_win) = app.get_webview_window("main") {
                        let _ = main_win.hide();
                        let _ = main_win.set_skip_taskbar(true);
                    }
                    let sessions = if has_host && !has_pin_lock {
                        sticky_session::list_valid_open_sticky_sessions(
                            &st,
                            sticky_session::MAX_STICKY_SESSIONS,
                        )
                        .unwrap_or_default()
                    } else {
                        Vec::new()
                    };

                    let mut restored_any = false;
                    for rec in &sessions {
                        if spawn_sticky_window_from_record(handle, rec, is_light_theme) {
                            restored_any = true;
                        }
                    }

                    if restored_any {
                        opened_sticky_only = true;
                    } else {
                        // Nothing to restore (or PIN-locked): exit silently without flashing main window
                        opened_sticky_only = true;
                        let exit_handle = app.handle().clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_millis(80));
                            exit_handle.exit(0);
                        });
                    }
                } else if has_host && !has_pin_lock {
                    // Normal Desktop app launch: also restore any persisted open Sticky Notes
                    // after main window paints Frame-0 so sticky notes survive both OS & app restarts.
                    let sessions = sticky_session::list_valid_open_sticky_sessions(
                        &st,
                        sticky_session::MAX_STICKY_SESSIONS,
                    )
                    .unwrap_or_default();
                    if !sessions.is_empty() {
                        let restore_handle = app.handle().clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_millis(320));
                            for rec in &sessions {
                                let _ = spawn_sticky_window_from_record(
                                    &restore_handle,
                                    rec,
                                    is_light_theme,
                                );
                            }
                        });
                    }
                }

                if !opened_sticky_only {
                    let failsafe_handle = app.handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_millis(450));
                        let st = failsafe_handle.state::<AppState>();
                        if !st
                            .sticky_launch_only
                            .load(std::sync::atomic::Ordering::SeqCst)
                        {
                            if let Some(window) = failsafe_handle.get_webview_window("main") {
                                let _ = window.show();
                            }
                        }
                    });
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(desktop)]
            {
                let label = window.label();
                if label == "main" {
                    let app = window.app_handle();
                    match event {
                        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                            if let (Some(wv), Some(state)) = (
                                app.get_webview_window("main"),
                                app.try_state::<AppState>(),
                            ) {
                                if let Ok(mut ws) = state.main_window_state.try_lock() {
                                    crate::service::window_state::capture_main_window_state(
                                        &wv, &mut ws,
                                    );
                                }
                            }
                        }
                        tauri::WindowEvent::CloseRequested { .. } => {
                            if let (Some(wv), Some(state)) = (
                                app.get_webview_window("main"),
                                app.try_state::<AppState>(),
                            ) {
                                if let Ok(mut ws) = state.main_window_state.lock() {
                                    crate::service::window_state::capture_main_window_state(
                                        &wv, &mut ws,
                                    );
                                    if let Ok(local) = state.lock_local_db() {
                                        crate::service::window_state::save_main_window_state(
                                            &local, &ws,
                                        );
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                } else if label.starts_with("sticky-") {
                    if let tauri::WindowEvent::Destroyed = event {
                        let app = window.app_handle();
                        let main_visible = app
                            .get_webview_window("main")
                            .and_then(|w| w.is_visible().ok())
                            .unwrap_or(false);
                        let remaining_sticky = app
                            .webview_windows()
                            .keys()
                            .any(|k| k.starts_with("sticky-") && k != label);
                        if !main_visible && !remaining_sticky {
                            app.exit(0);
                        }
                    }
                }
            }
            #[cfg(not(desktop))]
            let _ = (window, event);
        })
        .invoke_handler(tauri::generate_handler![
            // Auth
            commands::auth::auth_get_status,
            commands::auth::auth_setup_host,
            commands::auth::auth_sign_up,
            commands::auth::auth_sign_in,
            commands::auth::auth_sign_out,
            commands::auth::auth_switch_account,
            commands::auth::auth_set_lock_config,
            commands::auth::auth_verify_pin,
            commands::auth::auth_verify_password,
            // Memo
            commands::memo::memo_create,
            commands::memo::memo_list,
            commands::memo::memo_get_by_uid,
            commands::memo::memo_list_comments,
            commands::memo::memo_update,
            commands::memo::memo_toggle_task,
            commands::memo::memo_delete,
            commands::memo::memo_toggle_reaction,
            commands::memo::memo_list_tags,
            commands::memo::memo_rename_tag,
            commands::memo::memo_delete_tag,
            commands::memo::memo_get_heatmap,
            commands::memo::memo_save_draft,
            commands::memo::memo_load_draft,
            // Resource
            commands::resource::resource_upload_bytes,
            commands::resource::resource_import_file,
            commands::resource::resource_list,
            commands::resource::resource_delete,
            commands::resource::resource_storage_breakdown,
            commands::resource::resource_scan_orphans,
            commands::resource::resource_clean_orphans,
            commands::resource::resource_externalize_blobs,
            commands::resource::resource_export_to_downloads,
            commands::resource::resource_save_bytes,
            // User
            commands::user::user_list,
            commands::user::user_get_profile,
            commands::user::user_admin_create,
            commands::user::user_update,
            commands::user::user_delete,
            commands::user::user_list_settings,
            commands::user::user_upsert_setting,
            // Inbox
            commands::inbox::inbox_list,
            commands::inbox::inbox_update_status,
            commands::inbox::inbox_delete,
            // System
            commands::system::system_get_info,
            commands::system::system_list_settings,
            commands::system::system_upsert_setting,
            commands::system::system_get_local_pref,
            commands::system::system_set_local_pref,
            commands::system::system_is_sticky_launch_mode,
            commands::system::app_show_main_window,
            commands::system::system_set_window_theme_bg,
            commands::system::system_open_sticky_memo_window,
            commands::system::system_save_sticky_session,
            commands::system::system_close_sticky_session,
            commands::system::system_focus_main_memo,
            commands::system::system_focus_main_route,
            commands::system::system_set_sticky_always_on_top,
            commands::system::system_get_current_location,
            commands::system::system_open_geo_location,
            // Backup
            commands::backup::backup_export_db,
            commands::backup::backup_export_full,
            commands::backup::backup_finalize_export,
            commands::backup::backup_list_history,
            commands::backup::backup_preview_import,
            commands::backup::backup_execute_import,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Xmemos Tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.prepare_fast_shutdown();
            }
        }
    });
}
