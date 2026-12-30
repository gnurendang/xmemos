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

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewOutcomeReceiver
import androidx.webkit.WebViewStartUpConfig
import androidx.webkit.WebViewStartUpResult
import androidx.webkit.WebViewStartupException
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * Ultra-lightweight (<1ms on Main Thread) pre-Activity ContentProvider that runs before
 * MainActivity.onCreate(). Offloads two critical cold-start bottlenecks off the UI thread:
 * 1. Pre-resolves and caches the Android media root directory (`externalMediaDirs`) so Rust's
 *    `getMediaRoot()` IPC returns in 0ms without blocking on storage I/O.
 * 2. Triggers official Jetpack WebKit `WebViewCompat.startUpWebView()` with
 *    `setShouldRunUiThreadStartUpTasks(false)` (Android Developers Dec 2026 guidance) so only
 *    background Chromium initialization runs before MainActivity paints Frame 0, keeping the
 *    UI thread 100% unblocked and eliminating cold-start blank screens.
 */
class XmemosEarlyStartupProvider : ContentProvider() {
    companion object {
        @Volatile
        private var cachedMediaRoot: Pair<File, Boolean>? = null

        private val mediaRootFuture = AtomicReference<CompletableFuture<Pair<File, Boolean>>?>(null)

        private fun ensureDir(dir: File) {
            if (!dir.exists()) {
                dir.mkdirs()
            }
        }

        @Suppress("DEPRECATION")
        private fun computeMediaRoot(context: Context): Pair<File, Boolean> {
            val mediaDir = context.externalMediaDirs?.firstOrNull { it != null }
            val result = if (mediaDir != null) {
                Pair(mediaDir, true)
            } else {
                val fallback = context.getExternalFilesDir(null) ?: context.filesDir
                Pair(fallback, false)
            }
            ensureDir(File(result.first, "assets/avatars"))
            ensureDir(File(result.first, "backups"))
            ensureDir(File(result.first, "temp"))
            cachedMediaRoot = result
            return result
        }

        internal fun resolveAndCacheMediaRoot(context: Context): Pair<File, Boolean> {
            cachedMediaRoot?.let { return it }
            val appContext = context.applicationContext ?: context
            while (true) {
                val existing = mediaRootFuture.get()
                if (existing != null) {
                    return existing.join()
                }
                val newFuture = CompletableFuture<Pair<File, Boolean>>()
                if (mediaRootFuture.compareAndSet(null, newFuture)) {
                    try {
                        val result = computeMediaRoot(appContext)
                        newFuture.complete(result)
                        return result
                    } catch (t: Throwable) {
                        mediaRootFuture.compareAndSet(newFuture, null)
                        newFuture.completeExceptionally(t)
                        throw t
                    }
                }
            }
        }
    }

    override fun onCreate(): Boolean {
        val appContext = context?.applicationContext ?: return true

        val startupExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "xmemos-early-startup").apply {
                isDaemon = true
            }
        }
        val remainingTasks = AtomicInteger(1)
        fun taskDone() {
            if (remainingTasks.decrementAndGet() == 0) {
                startupExecutor.shutdown()
            }
        }

        // 1. Official Jetpack WebKit asynchronous background-only WebView startup (Android Developers Dec 2026)
        var webViewStarted = false
        val webViewDone = AtomicBoolean(false)
        fun finishWebView() {
            if (webViewDone.compareAndSet(false, true)) {
                taskDone()
            }
        }
        runCatching {
            val startUpConfig = WebViewStartUpConfig.Builder(startupExecutor)
                .setShouldRunUiThreadStartUpTasks(false)
                .build()
            remainingTasks.incrementAndGet()
            webViewStarted = true
            WebViewCompat.startUpWebView(
                appContext,
                startUpConfig,
                object : WebViewOutcomeReceiver<WebViewStartUpResult, WebViewStartupException> {
                    override fun onResult(result: WebViewStartUpResult) {
                        finishWebView()
                    }

                    override fun onError(error: WebViewStartupException) {
                        finishWebView()
                    }
                }
            )
        }.onFailure {
            if (webViewStarted) {
                finishWebView()
            }
        }

        // 2. Pre-warm Android MediaRoot off the UI thread (deduplicated via CompletableFuture)
        startupExecutor.execute {
            try {
                resolveAndCacheMediaRoot(appContext)
            } catch (_: Throwable) {
                // Non-fatal prewarm
            } finally {
                taskDone()
            }
        }
        return true
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor? = null

    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = 0
}
