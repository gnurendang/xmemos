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

//! Zero-extra-crate Desktop main window state persistence (position, size, maximized, fullscreen)
//! stored in `xmemos_local.db` (`local_pref` key `desktop_main_window_state`).
//! Ignores minimized coordinates (e.g. Win32 `-32000,-32000`) and validates restored positions
//! against currently attached monitors before showing the window.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{LogicalPosition, LogicalSize, Position, Size, WebviewWindow};

pub const PREF_MAIN_WINDOW_STATE: &str = "desktop_main_window_state";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainWindowState {
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
    pub fullscreen: bool,
}

impl Default for MainWindowState {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            width: 1180.0,
            height: 780.0,
            maximized: false,
            fullscreen: false,
        }
    }
}

pub fn load_main_window_state(local_conn: &Connection) -> MainWindowState {
    local_conn
        .query_row(
            "SELECT value FROM local_pref WHERE key = ?1",
            params![PREF_MAIN_WINDOW_STATE],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .and_then(|raw| serde_json::from_str::<MainWindowState>(&raw).ok())
        .map(sanitize_state)
        .unwrap_or_default()
}

pub fn save_main_window_state(local_conn: &Connection, state: &MainWindowState) {
    let clean = sanitize_state(state.clone());
    if let Ok(json) = serde_json::to_string(&clean) {
        let _ = local_conn.execute(
            "INSERT INTO local_pref (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![PREF_MAIN_WINDOW_STATE, json],
        );
    }
}

fn sanitize_state(mut s: MainWindowState) -> MainWindowState {
    if !s.width.is_finite() || s.width < 360.0 || s.width > 16000.0 {
        s.width = 1180.0;
    }
    if !s.height.is_finite() || s.height < 540.0 || s.height > 10000.0 {
        s.height = 780.0;
    }
    s.x = s.x.filter(|v| v.is_finite() && (-8000.0..=16000.0).contains(v));
    s.y = s.y.filter(|v| v.is_finite() && (-8000.0..=16000.0).contains(v));
    s
}

/// Captures the live Desktop main window state into `target` in RAM.
/// Strictly ignores minimized windows so OS dummy coordinates (e.g. Win32 `-32000,-32000`)
/// never overwrite valid normal bounds.
pub fn capture_main_window_state(window: &WebviewWindow, target: &mut MainWindowState) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }

    let is_fullscreen = window.is_fullscreen().unwrap_or(false);
    let is_maximized = window.is_maximized().unwrap_or(false);
    target.fullscreen = is_fullscreen;
    target.maximized = is_maximized;

    if !is_fullscreen && !is_maximized {
        let scale = window.scale_factor().ok().filter(|f| *f > 0.0).unwrap_or(1.0);
        if let Ok(size) = window.inner_size() {
            let w = (size.width as f64) / scale;
            let h = (size.height as f64) / scale;
            if w >= 360.0 && h >= 540.0 && w <= 16000.0 && h <= 10000.0 {
                target.width = w.round();
                target.height = h.round();
            }
        }
        if let Ok(pos) = window.outer_position() {
            let x = (pos.x as f64) / scale;
            let y = (pos.y as f64) / scale;
            if (-8000.0..=16000.0).contains(&x) && (-8000.0..=10000.0).contains(&y) {
                target.x = Some(x.round());
                target.y = Some(y.round());
            }
        }
    }
}

/// Restores saved Desktop main window bounds and fullscreen/maximize state BEFORE first show.
/// Falls back to centering when saved coordinates lie outside all currently connected monitors.
pub fn restore_main_window_state(window: &WebviewWindow, state: &MainWindowState) {
    let clean = sanitize_state(state.clone());
    let _ = window.set_size(Size::Logical(LogicalSize::new(clean.width, clean.height)));

    if let (Some(x), Some(y)) = (clean.x, clean.y) {
        if is_position_on_any_monitor(window, x, y, clean.width, clean.height) {
            let _ = window.set_position(Position::Logical(LogicalPosition::new(x, y)));
        } else {
            let _ = window.center();
        }
    } else {
        let _ = window.center();
    }

    if clean.fullscreen {
        let _ = window.set_fullscreen(true);
    } else if clean.maximized {
        let _ = window.maximize();
    }
}

fn is_position_on_any_monitor(
    window: &WebviewWindow,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> bool {
    let Ok(monitors) = window.available_monitors() else {
        return true;
    };
    if monitors.is_empty() {
        return true;
    }
    let cx = x + width * 0.5;
    let cy = y + height * 0.5;
    monitors.iter().any(|m| {
        let scale = m.scale_factor();
        let f = if scale > 0.0 { scale } else { 1.0 };
        let mx = (m.position().x as f64) / f;
        let my = (m.position().y as f64) / f;
        let mw = (m.size().width as f64) / f;
        let mh = (m.size().height as f64) / f;
        cx >= mx && cx <= mx + mw && cy >= my && cy <= my + mh
    })
}
