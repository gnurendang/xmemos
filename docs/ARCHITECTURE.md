# Xmemos System Architecture

## High-Level Topology

```text
+-------------------------------------------------------------------+
|  SvelteKit 3 + Svelte 5 SPA (Konsta UI v5 iOS + Liquid Glass)     |
|  +layout.svelte (Persistent BottomTabbar + Lazy Root Overlays)    |
|  src/routes/*  -->  #lib/state/*.svelte.ts  -->  #lib/api/*.ts    |
+-----------------------------------+-------------------------------+
                                    | Tauri v2 Brownfield IPC
                                    | (@tauri-apps/api/core invoke +
                                    |  xmemos-media://localhost/<uid>)
+-----------------------------------v-------------------------------+
|  Rust Core (src-tauri/src/)                                       |
|  commands/*  -->  service/* (auth, search, media, video, backup,  |
|                 sticky_session, window_pin, window_state)         |
|              -->  store/*   (1:1 Memos SQLite repositories)       |
+-----------------+----------------------------------+--------------+
                  |                                  |
     +------------v------------+       +-------------v--------------+
     |  Dual SQLite WAL Engine |       | tauri-plugin-xmemos-storage|
     |  1. memos_prod.db (1:1) |       |  - Android Kotlin Bridge   |
     |  2. xmemos_local.db     |       |    (MediaStore, SAF, Bio,  |
     |     (FTS5, locks, prefs,|       |     Media3, Sticky Widget) |
     |      sticky sessions)   |       |  - Desktop Native Bridges  |
     +-------------------------+       |    (Dialogs, Shortcuts)    |
                                       +----------------------------+
```

## 1. Dual-Database Isolation
- **`memos_prod.db`**: Strictly 1:1 Official FOSS Memos SQLite schema (`0.24.0` parity) with zero proprietary tables or columns. Directly portable to/from any Official Memos server.
- **`xmemos_local.db`**: Device-only SQLite WAL database storing `local_session`, `user_lock` (bcrypt 6-digit PIN + biometric flags), `memo_draft`, `local_pref`, bounded `backup_history` (100-row cap / 180-day retention), `sticky_window_session`, and the `memo_fts` FTS5 index. Never exported into `.db`/`.xmemos` archives and rebuilt cleanly after import.

## 2. Adaptive Multi-Platform Build & UI Layer
- **Compile-Time Separation (`XMEMOS_TARGET_PLATFORM`)**: Injects `__XMEMOS_TARGET__` (`android` | `desktop` | `auto`) via `vite.config.ts` so Android-only controls (`.nomedia`, `BiometricPrompt`) are stripped from Desktop builds and Desktop-only window chrome/dialogs are stripped from Android APKs.
- **Per-Account Color Themes (`src/app.css`, `theme.svelte.ts`)**: 8 WCAG AA/AAA accent palettes (`data-accent`) isolated per local account (`accent_theme:user:<id>` in `xmemos_local.db` + zero-FOUC `app.html` pre-paint).
- **Desktop Main Window State (`service/window_state.rs`)**: Persists Fullscreen, Maximized, and Normal logical bounds in `xmemos_local.db` (`local_pref`), ignoring minimized coordinates and validating against connected monitors before first show.
- **Responsive Viewports**:
  - **Mobile (`< 768px`)**: Konsta UI v5 iOS `<Navbar>`, floating `<Fab>`, slide-over `<Panel>`, persistent 120fps scrubbable `BottomTabbar`, and 1–2 column Flexbox Masonry.
  - **Tablet (`768px–1023px`)**: 2-column rail + scrollable main canvas.
  - **Desktop (`>= 1024px`)**: Frameless macOS-style Split-View (`Sidebar`, `Main`, `Inspector`) with traffic-light window controls, anchored pull-down memo menus, and centralized keyboard shortcuts (`shortcuts.svelte.ts`).
- **Internationalization (`src/lib/i18n/`)**: Compile-time typed catalogs (`en.ts`, `id.ts`, `es.ts`) backed by `i18n.test.ts` key and placeholder parity tests.

## 3. Persistent Desktop Sticky Notes & Native Shortcuts
- **Desktop Floating Sticky Notes (`src/routes/sticky/[uid]/+page.svelte`, `service/sticky_session.rs`)**:
  - Async `WebviewWindowBuilder` with `sticky-<uid>` deduplication, 8-window RAM cap, zero-flash palette-matched native background, and `scaleFactor()` logical coordinate conversion.
  - Persists `(x, y, width, height, color, always_on_top, is_open)` in `xmemos_local.db` (`sticky_window_session`).
  - Survives OS restart/shutdown via zero-extra-crate per-user autostart (`--restore-stickies` on Linux XDG Autostart, Windows `HKCU\...\Run`, macOS `LaunchAgents`), automatically removed when all sticky notes are explicitly closed and skipped in Portable Mode (`portable.flag`).
  - Cross-OS Always-on-Top (`service/window_pin.rs`): native Win32/AppKit/X11, KDE Plasma 5/6 KWin Wayland D-Bus `/Scripting`, and idempotent Hyprland Wayland (`hyprctl clients -j` + `dispatch pin`).
- **Desktop & Android Shortcuts**: Native `.desktop` (SVG preview), `.lnk` (`.ico`), and `.app` (`.icns`) launchers on Desktop (`--open-memo=<uid>` keeps `main` hidden); resizable 6-color `XmemosMemoWidgetProvider` + `ShortcutManagerCompat` pinned shortcuts on Android.

## 4. Media, Video, Search & Offline Map
- **Media Protocol (`xmemos-media://localhost/<uid>`)**: Streams permission-checked bytes from `assets/YYYY/MM/` (Android `/Android/media/org.xmemos.app/` or Desktop app/portable data dir) with HTTP `Range` (`206 Partial Content`) and 360px WebP thumbnails (`cache/thumbs/`, 48 MiB LRU cap).
- **Compression & Upload Limits**: Hybrid WebView (`libwebp`) + Rust (`image` crate) static image optimization; video compression using atomic writes with temporary-file swap via Android Jetpack Media3 (`XmemosVideoCompressor.kt`) and optional Desktop system `ffmpeg` (`service/video.rs`) inside `spawn_blocking`. Enforces HOST/ADMIN-configured `max-upload-size-mb` in both UI and Rust.
- **Hybrid Search (`service/search.rs`)**: Combines `xmemos_local.db` FTS5 `bm25` prefix ranking with `INSTR(LOWER(content), ...)` substring matching and visibility enforcement.
- **100% Offline Vector Map (`/map`, `OsmMapCanvas.svelte`)**: 60fps HTML5 Canvas vector world layer (`zIndex: 1`) beneath Cache API-backed OpenStreetMap tiles (`zIndex: 2`), multi-tier FOSS geocoding (Nominatim + Photon), smooth `zoomSnap: 0` rAF touchpad pinch, and OsmAnd `geo:` handoff.

## 5. Startup, Shutdown & Backup Architecture
- **Fast Cold Start**: Android pre-warms `externalMediaDirs` and `WebViewCompat.startUpWebView()` in `XmemosEarlyStartupProvider`; Desktop uses zero-subprocess Win32 WebView2 FFI and Linux NVIDIA+Wayland DMA-BUF detection; SQLite skips redundant DDL via `PRAGMA user_version`; frontend uses `#xm-boot-shell`, synchronous snapshot hydration, and on-demand `{#await import(...)}` overlays.
- **Instant Safe Exit**: `RunEvent::Exit` executes non-blocking `PRAGMA wal_checkpoint(PASSIVE); PRAGMA optimize;` via `try_lock()`.
- **Temp-Staged Atomic Backups (`service/backup.rs`)**: Exports stage in `temp/backup_exports/` and always clean up in `try/finally` via `backup_finalize_export`; imports verify integrity and SHA-256 checksums before atomic swap with automatic rollback.
