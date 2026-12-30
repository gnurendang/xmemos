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

package org.xmemos.storage

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.webkit.WebSettings
import android.webkit.WebView

/**
 * Native Kotlin first-frame startup optimizer for Android:
 * 1. Matches native Activity window & WebView background to Light/Dark mode before first paint.
 * 2. Tunes Android WebView caching & GPU pre-rasterization (`LOAD_DEFAULT`, `offscreenPreRaster`)
 *    for instant warm/cold reopen without blank-screen flashes.
 *
 * Bounded cache & thumbnail LRU pruning (48 MiB cap) is handled solely by Rust's
 * `run_background_startup_maintenance` in `src-tauri/src/state.rs` to avoid concurrent I/O races.
 */
internal object XmemosStartupOptimizer {
    private const val PREFS_NAME = "xmemos_startup_prefs"
    private const val KEY_THEME_DARK = "theme_dark"

    fun persistThemeDark(context: Context, isDark: Boolean) {
        runCatching {
            context.applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putInt(KEY_THEME_DARK, if (isDark) 1 else 0)
                .apply()
        }
    }

    fun applyOnLoad(activity: Activity, webView: WebView) {
        runCatching {
            val savedTheme = activity.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getInt(KEY_THEME_DARK, -1)
            val isNight = when (savedTheme) {
                1 -> true
                0 -> false
                else -> (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                    Configuration.UI_MODE_NIGHT_YES
            }
            val bgColor = if (isNight) Color.BLACK else Color.rgb(242, 242, 247)
            activity.window?.decorView?.setBackgroundColor(bgColor)
            webView.setBackgroundColor(bgColor)
        }

        runCatching {
            val settings = webView.settings
            settings.cacheMode = WebSettings.LOAD_DEFAULT
            settings.domStorageEnabled = true
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                settings.offscreenPreRaster = true
            }
        }
    }
}
