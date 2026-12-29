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

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.text.format.DateFormat
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import java.util.Date

/**
 * Lightweight, zero-background-service MS Sticky Notes-style AppWidgetProvider for Xmemos.
 * Renders rich memo metadata (pin status, formatted checklists/bullets, tags, location,
 * attachment count, and timestamp) with 6 Day/Night Sticky Note color themes and an instant
 * 1-tap color cycler directly on the Home Screen widget via foreground explicit broadcast.
 */
class XmemosMemoWidgetProvider : AppWidgetProvider() {
    data class WidgetColorTheme(
        val id: String,
        val bgDrawableRes: Int,
        val accentColorRes: Int,
        val badgeColorRes: Int,
        val dotDrawableRes: Int
    )

    companion object {
        private const val PREFS_NAME = "xmemos_sticky_widgets"
        private const val KEY_PENDING_UID = "pending_uid"
        private const val KEY_PENDING_TITLE = "pending_title"
        private const val KEY_PENDING_PREVIEW = "pending_preview"
        private const val KEY_PENDING_META = "pending_meta"
        private const val KEY_PENDING_BADGE = "pending_badge"
        private const val KEY_PENDING_COLOR = "pending_color"
        private const val KEY_PENDING_PINNED = "pending_pinned"
        private const val KEY_PENDING_CREATED_TS = "pending_created_ts"

        private const val DEFAULT_COLOR = "yellow"
        private const val KEY_UID_PREFIX = "uid_"
        private const val KEY_TITLE_PREFIX = "title_"
        private const val KEY_PREVIEW_PREFIX = "preview_"
        private const val KEY_META_PREFIX = "meta_"
        private const val KEY_BADGE_PREFIX = "badge_"
        private const val KEY_COLOR_PREFIX = "color_"
        private const val KEY_PINNED_PREFIX = "pinned_"
        private const val KEY_CREATED_TS_PREFIX = "created_ts_"
        private const val KEY_MEMO_COLOR_PREFIX = "memo_color_"

        const val ACTION_CYCLE_WIDGET_COLOR = "org.xmemos.storage.ACTION_CYCLE_WIDGET_COLOR"

        private val COLOR_ORDER = listOf("yellow", "blue", "green", "pink", "purple", "slate")

        fun normalizeColor(raw: String?): String {
            val clean = raw?.trim()?.lowercase()
            return if (clean != null && clean in COLOR_ORDER) clean else "yellow"
        }

        fun nextColor(current: String): String {
            val normalized = normalizeColor(current)
            val idx = COLOR_ORDER.indexOf(normalized)
            return COLOR_ORDER[(idx + 1) % COLOR_ORDER.size]
        }

        fun resolveColorTheme(color: String?): WidgetColorTheme {
            return when (normalizeColor(color)) {
                "slate" -> WidgetColorTheme(
                    id = "slate",
                    bgDrawableRes = R.drawable.bg_sticky_widget_slate,
                    accentColorRes = R.color.xmemos_widget_accent_slate,
                    badgeColorRes = R.color.xmemos_widget_badge_slate,
                    dotDrawableRes = R.drawable.dot_sticky_color_slate
                )
                "blue" -> WidgetColorTheme(
                    id = "blue",
                    bgDrawableRes = R.drawable.bg_sticky_widget_blue,
                    accentColorRes = R.color.xmemos_widget_accent_blue,
                    badgeColorRes = R.color.xmemos_widget_badge_blue,
                    dotDrawableRes = R.drawable.dot_sticky_color_blue
                )
                "green" -> WidgetColorTheme(
                    id = "green",
                    bgDrawableRes = R.drawable.bg_sticky_widget_green,
                    accentColorRes = R.color.xmemos_widget_accent_green,
                    badgeColorRes = R.color.xmemos_widget_badge_green,
                    dotDrawableRes = R.drawable.dot_sticky_color_green
                )
                "pink" -> WidgetColorTheme(
                    id = "pink",
                    bgDrawableRes = R.drawable.bg_sticky_widget_pink,
                    accentColorRes = R.color.xmemos_widget_accent_pink,
                    badgeColorRes = R.color.xmemos_widget_badge_pink,
                    dotDrawableRes = R.drawable.dot_sticky_color_pink
                )
                "purple" -> WidgetColorTheme(
                    id = "purple",
                    bgDrawableRes = R.drawable.bg_sticky_widget_purple,
                    accentColorRes = R.color.xmemos_widget_accent_purple,
                    badgeColorRes = R.color.xmemos_widget_badge_purple,
                    dotDrawableRes = R.drawable.dot_sticky_color_purple
                )
                else -> WidgetColorTheme(
                    id = "yellow",
                    bgDrawableRes = R.drawable.bg_sticky_widget_yellow,
                    accentColorRes = R.color.xmemos_widget_accent_yellow,
                    badgeColorRes = R.color.xmemos_widget_badge_yellow,
                    dotDrawableRes = R.drawable.dot_sticky_color_yellow
                )
            }
        }

        fun getSavedMemoColor(context: Context, memoUid: String): String? {
            if (memoUid.isBlank()) return null
            val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString("${KEY_MEMO_COLOR_PREFIX}$memoUid", null)
                ?: return null
            return normalizeColor(raw)
        }

        fun formatBadgeTimestamp(
            context: Context,
            createdTs: Long?,
            fallbackTimestamp: String?,
            pinned: Boolean
        ): String {
            val rawBase = if (createdTs != null && createdTs > 0L) {
                val date = Date(createdTs * 1000L)
                DateFormat.getMediumDateFormat(context).format(date) +
                    ", " +
                    DateFormat.getTimeFormat(context).format(date)
            } else {
                fallbackTimestamp?.trim().orEmpty().ifEmpty { "Xmemos" }
            }
            val base = rawBase.removePrefix("\uD83D\uDCCC").trim().ifEmpty { "Xmemos" }
            return if (pinned) "\uD83D\uDCCC $base" else base
        }

        fun savePendingWidgetMemo(
            context: Context,
            memoUid: String,
            title: String,
            preview: String,
            meta: String = "",
            badge: String = "Xmemos",
            color: String = "yellow",
            pinned: Boolean = false,
            createdTs: Long? = null
        ) {
            val safeColor = normalizeColor(color)
            // Use commit() so the pending memo is guaranteed persisted before the launcher invokes onUpdate()
            val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_PENDING_UID, memoUid)
                .putString(KEY_PENDING_TITLE, title)
                .putString(KEY_PENDING_PREVIEW, preview)
                .putString(KEY_PENDING_META, meta)
                .putString(KEY_PENDING_BADGE, badge)
                .putString(KEY_PENDING_COLOR, safeColor)
                .putBoolean(KEY_PENDING_PINNED, pinned)
                .putString("${KEY_MEMO_COLOR_PREFIX}$memoUid", safeColor)
            if (createdTs != null && createdTs > 0L) {
                editor.putLong(KEY_PENDING_CREATED_TS, createdTs)
            } else {
                editor.remove(KEY_PENDING_CREATED_TS)
            }
            editor.commit()
        }

        fun buildRemoteViews(
            context: Context,
            memoUid: String,
            title: String,
            preview: String,
            meta: String = "",
            badge: String = "Xmemos",
            color: String = "yellow",
            requestCode: Int,
            appWidgetId: Int = AppWidgetManager.INVALID_APPWIDGET_ID
        ): RemoteViews {
            val theme = resolveColorTheme(color)
            val views = RemoteViews(context.packageName, R.layout.widget_memo_sticky)
            views.setInt(R.id.sticky_widget_root, "setBackgroundResource", theme.bgDrawableRes)
            views.setInt(R.id.sticky_widget_accent, "setBackgroundResource", theme.accentColorRes)
            views.setImageViewResource(R.id.sticky_widget_color_dot, theme.dotDrawableRes)

            val badgeColorInt = ContextCompat.getColor(context, theme.badgeColorRes)
            views.setTextColor(R.id.sticky_widget_badge, badgeColorInt)
            views.setTextColor(R.id.sticky_widget_meta, badgeColorInt)

            views.setTextViewText(R.id.sticky_widget_title, title.ifBlank { "Xmemos" })
            views.setTextViewText(R.id.sticky_widget_badge, badge.ifBlank { "Xmemos" })
            if (preview.isBlank()) {
                views.setViewVisibility(R.id.sticky_widget_body, View.GONE)
                views.setTextViewText(R.id.sticky_widget_body, "")
            } else {
                views.setViewVisibility(R.id.sticky_widget_body, View.VISIBLE)
                views.setTextViewText(R.id.sticky_widget_body, preview)
            }

            val cleanMeta = meta.trim()
            if (cleanMeta.isNotEmpty()) {
                views.setTextViewText(R.id.sticky_widget_meta, cleanMeta)
                views.setViewVisibility(R.id.sticky_widget_meta, View.VISIBLE)
            } else {
                views.setViewVisibility(R.id.sticky_widget_meta, View.GONE)
            }

            if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                runCatching {
                    val cycleIntent = Intent(context, XmemosMemoWidgetProvider::class.java).apply {
                        action = ACTION_CYCLE_WIDGET_COLOR
                        putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
                        addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
                    }
                    val cyclePending = PendingIntent.getBroadcast(
                        context,
                        appWidgetId * 31 + 7,
                        cycleIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    views.setOnClickPendingIntent(R.id.sticky_widget_color_btn, cyclePending)
                }
            }

            runCatching {
                val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
                if (launchIntent != null) {
                    if (memoUid.isNotBlank()) {
                        launchIntent.action = XmemosStoragePlugin.ACTION_OPEN_MEMO_SHORTCUT
                        launchIntent.putExtra(XmemosStoragePlugin.EXTRA_MEMO_UID, memoUid)
                    }
                    launchIntent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                        Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP
                    val pendingIntent = PendingIntent.getActivity(
                        context,
                        requestCode,
                        launchIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    views.setOnClickPendingIntent(R.id.sticky_widget_root, pendingIntent)
                }
            }
            return views
        }

        /**
         * Updates the sticky note color for all pinned Home Screen widgets bound to [memoUid]
         * using full AppWidgetManager.updateAppWidget() calls per official Android guidance.
         */
        fun updateWidgetsForMemoColor(
            context: Context,
            memoUid: String,
            color: String
        ): Int {
            val safeColor = normalizeColor(color)
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            prefs.edit().putString("${KEY_MEMO_COLOR_PREFIX}$memoUid", safeColor).apply()

            val appWidgetManager = AppWidgetManager.getInstance(context) ?: return 0
            val component = ComponentName(context, XmemosMemoWidgetProvider::class.java)
            val widgetIds = runCatching { appWidgetManager.getAppWidgetIds(component) }
                .getOrDefault(IntArray(0))

            var updated = 0
            val editor = prefs.edit()
            for (widgetId in widgetIds) {
                val storedUid = prefs.getString("${KEY_UID_PREFIX}$widgetId", null)
                if (storedUid == memoUid) {
                    editor.putString("${KEY_COLOR_PREFIX}$widgetId", safeColor)
                    val title = prefs.getString("${KEY_TITLE_PREFIX}$widgetId", null) ?: "Xmemos"
                    val preview = prefs.getString("${KEY_PREVIEW_PREFIX}$widgetId", null) ?: "Tap to open memo in Xmemos"
                    val meta = prefs.getString("${KEY_META_PREFIX}$widgetId", null).orEmpty()
                    val badge = prefs.getString("${KEY_BADGE_PREFIX}$widgetId", null) ?: "Xmemos"
                    val views = buildRemoteViews(
                        context = context,
                        memoUid = storedUid,
                        title = title,
                        preview = preview,
                        meta = meta,
                        badge = badge,
                        color = safeColor,
                        requestCode = widgetId,
                        appWidgetId = widgetId
                    )
                    appWidgetManager.updateAppWidget(widgetId, views)
                    updated += 1
                }
            }
            if (updated > 0) {
                editor.commit()
            }
            return updated
        }

        /**
         * Event-driven live sync: immediately updates content, title, pin badge, and metadata
         * for every Home Screen sticky widget bound to [memoUid] whenever the memo is edited,
         * toggled, or deleted inside Xmemos.
         */
        fun updateWidgetsForMemoContent(
            context: Context,
            memoUid: String,
            title: String,
            preview: String,
            pinned: Boolean,
            meta: String?,
            badge: String?,
            deleted: Boolean,
            createdTs: Long? = null
        ): Int {
            val appWidgetManager = AppWidgetManager.getInstance(context) ?: return 0
            val component = ComponentName(context, XmemosMemoWidgetProvider::class.java)
            val widgetIds = runCatching { appWidgetManager.getAppWidgetIds(component) }
                .getOrDefault(IntArray(0))
            if (widgetIds.isEmpty()) return 0

            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val editor = prefs.edit()
            var updated = 0

            val safeTitle = if (deleted) "Memo deleted" else title.ifBlank { "Xmemos Memo" }
            val safePreview = if (deleted) "This memo was deleted in Xmemos." else preview.trim()
            val normalizedCreatedTs = createdTs?.takeIf { it > 0L }

            for (widgetId in widgetIds) {
                val boundUid = prefs.getString("${KEY_UID_PREFIX}$widgetId", null)
                if (boundUid == memoUid) {
                    val existingColor = normalizeColor(
                        prefs.getString("${KEY_COLOR_PREFIX}$widgetId", null)
                            ?: prefs.getString("${KEY_MEMO_COLOR_PREFIX}$memoUid", DEFAULT_COLOR)
                    )
                    val safeMeta = if (deleted) {
                        ""
                    } else {
                        meta ?: prefs.getString("${KEY_META_PREFIX}$widgetId", "").orEmpty()
                    }
                    val cachedTs = prefs.getLong("${KEY_CREATED_TS_PREFIX}$widgetId", 0L).takeIf { it > 0L }
                    val effectiveTs = if (deleted) null else (normalizedCreatedTs ?: cachedTs)
                    val safeBadge = if (deleted) {
                        "Xmemos"
                    } else if (effectiveTs != null) {
                        formatBadgeTimestamp(context, effectiveTs, badge, pinned)
                    } else if (!badge.isNullOrBlank()) {
                        badge.trim()
                    } else {
                        val existingBadge = prefs.getString("${KEY_BADGE_PREFIX}$widgetId", "Xmemos")
                            ?.trim()
                            ?.ifEmpty { "Xmemos" }
                            ?: "Xmemos"
                        val baseBadge = existingBadge.removePrefix("\uD83D\uDCCC").trim().ifEmpty { "Xmemos" }
                        if (pinned) "\uD83D\uDCCC $baseBadge" else baseBadge
                    }

                    if (deleted) {
                        editor.remove("${KEY_CREATED_TS_PREFIX}$widgetId")
                    } else if (normalizedCreatedTs != null) {
                        editor.putLong("${KEY_CREATED_TS_PREFIX}$widgetId", normalizedCreatedTs)
                    }
                    editor.putString("${KEY_TITLE_PREFIX}$widgetId", safeTitle)
                    editor.putString("${KEY_PREVIEW_PREFIX}$widgetId", safePreview)
                    editor.putBoolean("${KEY_PINNED_PREFIX}$widgetId", !deleted && pinned)
                    editor.putString("${KEY_META_PREFIX}$widgetId", safeMeta)
                    editor.putString("${KEY_BADGE_PREFIX}$widgetId", safeBadge)

                    val views = buildRemoteViews(
                        context = context,
                        memoUid = memoUid,
                        title = safeTitle,
                        preview = safePreview,
                        meta = safeMeta,
                        badge = safeBadge,
                        color = existingColor,
                        requestCode = widgetId,
                        appWidgetId = widgetId
                    )
                    appWidgetManager.updateAppWidget(widgetId, views)
                    updated += 1
                }
            }
            if (updated > 0) {
                editor.commit()
            }
            return updated
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ACTION_CYCLE_WIDGET_COLOR) {
            val widgetId = intent.getIntExtra(
                AppWidgetManager.EXTRA_APPWIDGET_ID,
                AppWidgetManager.INVALID_APPWIDGET_ID
            )
            if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                runCatching {
                    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    val uid = prefs.getString("${KEY_UID_PREFIX}$widgetId", null).orEmpty()
                    val currentColor = prefs.getString("${KEY_COLOR_PREFIX}$widgetId", null)
                        ?: if (uid.isNotBlank()) prefs.getString("${KEY_MEMO_COLOR_PREFIX}$uid", null) else null
                    val next = nextColor(currentColor ?: "yellow")

                    val editor = prefs.edit().putString("${KEY_COLOR_PREFIX}$widgetId", next)
                    if (uid.isNotBlank()) {
                        editor.putString("${KEY_MEMO_COLOR_PREFIX}$uid", next)
                    }
                    editor.commit()

                    val title = prefs.getString("${KEY_TITLE_PREFIX}$widgetId", null) ?: "Xmemos"
                    val preview = prefs.getString("${KEY_PREVIEW_PREFIX}$widgetId", null) ?: "Tap to open memo in Xmemos"
                    val meta = prefs.getString("${KEY_META_PREFIX}$widgetId", null).orEmpty()
                    val badge = prefs.getString("${KEY_BADGE_PREFIX}$widgetId", null) ?: "Xmemos"
                    val pinned = prefs.getBoolean("${KEY_PINNED_PREFIX}$widgetId", false)

                    if (uid.isNotBlank()) {
                        updateWidgetsForMemoColor(context, uid, next)
                        XmemosStoragePlugin.updateShortcutIconColor(
                            context = context,
                            memoUid = uid,
                            title = title,
                            preview = preview,
                            pinned = pinned,
                            color = next
                        )
                    } else {
                        val appWidgetManager = AppWidgetManager.getInstance(context)
                        val views = buildRemoteViews(
                            context = context,
                            memoUid = uid,
                            title = title,
                            preview = preview,
                            meta = meta,
                            badge = badge,
                            color = next,
                            requestCode = widgetId,
                            appWidgetId = widgetId
                        )
                        appWidgetManager?.updateAppWidget(widgetId, views)
                    }
                }
            }
            return
        }
        super.onReceive(context, intent)
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val pendingUid = prefs.getString(KEY_PENDING_UID, null)
        val pendingTitle = prefs.getString(KEY_PENDING_TITLE, null)
        val pendingPreview = prefs.getString(KEY_PENDING_PREVIEW, null)
        val pendingMeta = prefs.getString(KEY_PENDING_META, null)
        val pendingBadge = prefs.getString(KEY_PENDING_BADGE, null)
        val pendingColor = prefs.getString(KEY_PENDING_COLOR, null)
        val pendingPinned = prefs.getBoolean(KEY_PENDING_PINNED, false)
        val pendingCreatedTs = prefs.getLong(KEY_PENDING_CREATED_TS, 0L).takeIf { it > 0L }

        for (widgetId in appWidgetIds) {
            val uidKey = "${KEY_UID_PREFIX}$widgetId"
            val titleKey = "${KEY_TITLE_PREFIX}$widgetId"
            val previewKey = "${KEY_PREVIEW_PREFIX}$widgetId"
            val metaKey = "${KEY_META_PREFIX}$widgetId"
            val badgeKey = "${KEY_BADGE_PREFIX}$widgetId"
            val colorKey = "${KEY_COLOR_PREFIX}$widgetId"
            val pinnedKey = "${KEY_PINNED_PREFIX}$widgetId"
            val createdTsKey = "${KEY_CREATED_TS_PREFIX}$widgetId"

            var uid = prefs.getString(uidKey, null)
            var title = prefs.getString(titleKey, null)
            var preview = prefs.getString(previewKey, null)
            var meta = prefs.getString(metaKey, null)
            var badge = prefs.getString(badgeKey, null)
            var color = prefs.getString(colorKey, null)
            var pinned = prefs.getBoolean(pinnedKey, false)
            var createdTs = prefs.getLong(createdTsKey, 0L).takeIf { it > 0L }

            if (uid == null && pendingUid != null) {
                uid = pendingUid
                title = pendingTitle ?: "Xmemos"
                preview = pendingPreview ?: ""
                meta = pendingMeta ?: ""
                badge = pendingBadge ?: "Xmemos"
                color = normalizeColor(pendingColor)
                pinned = pendingPinned
                createdTs = pendingCreatedTs
                val edit = prefs.edit()
                    .putString(uidKey, uid)
                    .putString(titleKey, title)
                    .putString(previewKey, preview)
                    .putString(metaKey, meta)
                    .putString(badgeKey, badge)
                    .putString(colorKey, color)
                    .putBoolean(pinnedKey, pendingPinned)
                if (pendingCreatedTs != null) {
                    edit.putLong(createdTsKey, pendingCreatedTs)
                }
                edit.commit()
            } else if (color == null && uid != null) {
                color = prefs.getString("${KEY_MEMO_COLOR_PREFIX}$uid", null) ?: "yellow"
            }

            if (createdTs != null) {
                badge = formatBadgeTimestamp(context, createdTs, badge, pinned)
            }

            val views = buildRemoteViews(
                context = context,
                memoUid = uid.orEmpty(),
                title = title ?: "Xmemos",
                preview = preview ?: "",
                meta = meta.orEmpty(),
                badge = badge ?: "Xmemos",
                color = normalizeColor(color),
                requestCode = widgetId,
                appWidgetId = widgetId
            )
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
        for (widgetId in appWidgetIds) {
            editor.remove("${KEY_UID_PREFIX}$widgetId")
            editor.remove("${KEY_TITLE_PREFIX}$widgetId")
            editor.remove("${KEY_PREVIEW_PREFIX}$widgetId")
            editor.remove("${KEY_META_PREFIX}$widgetId")
            editor.remove("${KEY_BADGE_PREFIX}$widgetId")
            editor.remove("${KEY_COLOR_PREFIX}$widgetId")
            editor.remove("${KEY_PINNED_PREFIX}$widgetId")
            editor.remove("${KEY_CREATED_TS_PREFIX}$widgetId")
        }
        editor.apply()
    }
}
