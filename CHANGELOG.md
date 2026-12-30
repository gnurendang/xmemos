# Changelog

All notable changes to **Xmemos** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.10] - 2026-12-30

### Fixed
- **CI Unit Test Failure in `highlightHtmlMatches` (`src/lib/utils/markdown.ts`, `src/lib/utils/utils.test.ts:139,147`):** Replaced the browser-only `typeof document === 'undefined'` `<template>` + `TreeWalker` path with a pure O(n) character-level HTML5 tokenizer (0 regexes matching HTML tags, CodeQL `js/bad-tag-filter` clean) so search-match highlighting runs identically in Node Vitest/SSR and Browser WebViews.
- **Composer Toolbar Wrapping & Dark-Mode Contrast (`MemoEditor.svelte`, `app.css`):** Consolidated formatting controls into a single-row grouped toolbar (eliminating the orphaned Paperclip row wrap), compacted the desktop footer to 1 row, and used `--xm-accent-btn` for accessible dark-mode primary button and attachment badge contrast.

### Added & Improved
- **Pure Markdown WYSIWYG Editing Engine (`src/lib/utils/markdown-editor.ts`, `src/lib/utils/markdown-editor.test.ts`):** Extracted a unit-tested, framework-agnostic editor core supporting smart inline wrap/unwrap (`*` vs `**` safe), heading cycling, multi-line list/checklist/blockquote toggling, Enter auto-continue & double-Enter exit, multi-line Tab indent/outdent, smart URL link insertion, cursor-aware active format detection, and bounded 100-step `EditorHistory` undo/redo.
- **Desktop (macOS HIG) & Android/Mobile (iOS HIG) Composer Overhaul (`MemoEditor.svelte`, `+page.svelte`, `AppShell.svelte`, `+layout.svelte`, `KeyboardShortcutsModal.svelte`):** Added a centered macOS modal with optional Desktop Split View (`Write | Split | Preview`), a Home Quick-Compose trigger bar, native iOS top `Cancel / Title / Save` navigation bar with a 44×44px horizontal keyboard accessory bar on mobile, `Cmd/Ctrl+N` and guarded `Cmd/Ctrl+K` shortcuts, dialog-level `Esc` with an unsaved-changes guard, and full `en`/`id`/`es` i18n parity.

### Changed
- Bumped version from `1.0.9` to `1.0.10` (`versionCode = 1000010`).

## [1.0.9] - 2026-12-29

### Fixed
- **TypeScript Strictness (`pnpm check` / `svelte-check`)**: Resolved 8 TypeScript errors under `"noUncheckedIndexedAccess": true` by explicitly narrowing `lines[0]` in `buildMemoShortcutMeta` (`src/lib/api/shortcut.ts`) and expanded unit test coverage in `src/lib/api/shortcut.test.ts`.
- **CodeQL — `rust/hard-coded-cryptographic-value` (#27–#33)**: Replaced hardcoded test passwords and PINs in `src-tauri/tests/compatibility_tests.rs` and `src-tauri/src/service/auth.rs` with runtime UUID-derived test values (zero new crates, zero alert suppressions).
- **CodeQL — `js/bad-tag-filter` (#22)**: Replaced regex HTML tag splitting in `highlightHtmlMatches` (`src/lib/utils/markdown.ts`) with DOM `<template>` parsing and `TreeWalker` text-node traversal skipping `svg`, `math`, `script`, `style`, and `mark`.
- **CodeQL — `js/clear-text-storage-of-sensitive-data` (#21)**: Removed `requirePasswordAfterSignOut` from the `AuthSnapshot` persisted to `localStorage` in `src/lib/state/auth.svelte.ts`.
- **CodeQL — `js/file-system-race` (#25, #26 + 3 additional sites)**: Eliminated all TOCTOU `existsSync` + `readFileSync`/`writeFileSync` sequences in `scripts/sync-version.ts` using `ENOENT`-aware reads and atomic temp-file renames.

### Security
- Hardened HTML escaping (`'`) and replaced polynomial-backtracking SQL detection with linear-time checks in `src/lib/utils/code-highlight.ts`.
- Replaced `Math.random()` upload IDs with `crypto.randomUUID()` in `src/lib/components/memo/MemoEditor.svelte`.
- Added Zip Slip symlink entry and path-component validation in `src-tauri/src/service/backup.rs`.
- Added canonical app-directory boundary checks for `saveToDownloads` and `saveDocument` in `XmemosStoragePlugin.kt`.

### Changed
- Bumped version from `1.0.8` to `1.0.9` (`versionCode = 1000009`).
- Added `push` and `pull_request` triggers on `main` to `.github/workflows/codeql.yml`.

## [1.0.8] - 2026-12-29

### Fixed
- **Android Sticky Widget Fixed Creation Timestamp & Title Deduplication (`XmemosStoragePlugin.kt`, `XmemosMemoWidgetProvider.kt`, `MemoActionsSheet.svelte`, `shortcut.ts`, `commands/memo.rs`):** Switched sticky widget badges from frozen relative text (`formatRelativeTime`) to static memo creation date/time using `createdTs` formatted via Android `DateFormat.getMediumDateFormat` + `getTimeFormat` (and `formatFullTimestamp` fallback), deduplicated line 0 from widget preview bodies across JS/Rust/Kotlin, preserved multi-line previews for widgets while flattening only `ShortcutInfoCompat.setLongLabel`, and hid `sticky_widget_body` (`View.GONE`) when preview is blank.
- **Biometric Unlock Availability & Verification Guardrails (`XmemosStoragePlugin.kt`, `service/auth.rs`, `settings/account/+page.svelte`, `auth.svelte.ts`):** Handled all 7 `BiometricManager` status codes, added `AtomicBoolean`/lifecycle/`try-catch` guards around `BiometricPrompt`, required an active 6-digit PIN before enabling biometrics, auto-disabled biometrics when clearing PIN, and verified live biometric authentication before persisting `biometricEnabled = true`.
- **Lockout-Proof Account Password Fallback (`commands/auth.rs`, `lib.rs`, `PinLockOverlay.svelte`, `en.ts`, `id.ts`, `es.ts`):** Added rate-limited `auth_verify_password` command and an always-reachable Account Password unlock fallback on `PinLockOverlay` (auto-selected when `!hasPin`), fixed error visibility outside `{#if hasPin}`, handled `{ authenticated: false }` responses explicitly, and fixed `negativeButtonText`.

## [1.0.7] - 2026-12-08

### Fixed
- **Toast UI/UX Offside Outline & Contrast (`src/routes/+layout.svelte`)**: Removed `!border`, `!rounded-2xl`, `!shadow-2xl`, and `md:!min-w-[18rem]` from Konsta UI v5 `<Toast>`'s outer positioning wrapper (`!w-fit !border-0 !bg-transparent !shadow-none !p-0`) so only the single native iOS glass pill renders cleanly with zero offside outer outline, and styled the `OK` dismiss button with `--xm-accent` for crisp readability across all Light/Dark accent themes.

## [1.0.6] - 2026-12-08

### Fixed
- **Interactive Memo Checkboxes, `#tags`, and Code Copy on Android & Desktop (`markdown.ts`)**: Fixed Cure53 `DOMPurify` `ALLOWED_URI_REGEXP` (`SAFE_ALLOWED_URI_REGEXP`) by restoring DOMPurify's official non-scheme attribute clause (`[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$)|$`) so WebViews no longer strip `data-task-index`, `checked`, `data-tag`, or `data-copy-code` while still strictly blocking `javascript:`, `vbscript:`, `data:`, and `file:` URIs.
- **Nested, Ordered, Blockquoted & Fenced-Code Task Checklists (`markdown.ts`, `store/memo.rs`)**: Allocated `taskIndex++` in pre-order before `this.parser.parse()` (fixing nested checklist index inversion), switched `.xm-task-label` to valid HTML5 `<div>`, and hardened Rust `toggle_task_checkbox` to skip ` ``` ` / `~~~` fenced code blocks, match unordered/ordered/blockquoted tasks, and flip only the leading checkbox marker without corrupting literal `[ ]` in task text.
- **Android Touch & Controlled Toggle Reliability (`MemoContent.svelte`, `app.css`, `sticky/[uid]/+page.svelte`)**: Made checkbox clicks state-driven (`preventDefault` + `stopPropagation`), added per-index in-flight double-tap locking, keyboard `Space`/`Enter` toggling, error toasts on failure, expanded `::after` touch hit-target (`inset: -10px`), and enabled task toggling on owned Sticky Note comments.

## [1.0.5] - 2026-12-08

### Fixed
- **Android Kotlin Release Build (`:tauri-plugin-xmemos-storage:compileReleaseKotlin`)**: Fixed 11 `Unresolved reference` compiler errors in `XmemosMemoWidgetProvider.kt` (`updateWidgetsForMemoContent`) by declaring canonical `SharedPreferences` key constants (`KEY_*_PREFIX`, `DEFAULT_COLOR`) in `companion object`, unifying all key usages, guarding `getAppWidgetIds()` with `runCatching`, reflecting `pinned` status in the widget badge, and calling the real `buildRemoteViews()` method.
- **Android Live Widget & Shortcut Parity**: Extended `@Command fun syncMemoWidget` in `XmemosStoragePlugin.kt` to also refresh pinned/dynamic Home-Screen shortcuts when memos are edited or pinned.
- **GitHub Actions Android Workflow Hardening**: Made Gradle/ProGuard patching in `.github/workflows/android-release.yml` idempotent with `grep -q` guards and cleaned up script indentation.
- **AI Agent Guardrails**: Added Android Kotlin symbol verification rules and unified cache ceiling documentation in `AGENTS.md`.

## [1.0.4] - 2026-12-08

### Fixed
- **Rust 1.100 Clippy `-D warnings` Cleanliness (`src-tauri/src/commands/memo.rs`):** Replaced `.map(|list| { ... list })` with `.inspect(|_| { ... })` in `memo_toggle_reaction` (`clippy::manual_inspect`).
- **Android Mobile Borrow-Checker Fix (`src-tauri/src/commands/memo.rs`):** Fixed a hidden `#[cfg(mobile)]` `E0382` moved-value borrow (`title` moved before `title.clone()`) in `summarize_memo_for_widget` so `android-release.yml` compiles cleanly across all ABIs.
- **macOS Idiomatic Path Conversion (`src-tauri/src/service/sticky_session.rs`):** Simplified `.map(|p| p.to_path_buf())` to `.map(std::path::Path::to_path_buf)`.

## [1.0.3] - 2026-12-08

### Fixed
- **Event-Driven Hot Sync for Desktop Sticky Notes & Android Home Screen Widgets:** Editing, toggling tasks, reacting, commenting, or deleting a memo now emits `xmemos:memo-updated` / `xmemos:memo-deleted` across all windows (`main` & `sticky-*`) and triggers instant native Android widget updates (`sync_memo_widget` → `AppWidgetManager.updateAppWidget`) without removing or reopening widgets/sticky notes.
- **High-Contrast Button & Segmented Theme Colors:** Separated Dark Mode filled button `--k-color-primary` from luminous `--xm-accent` text tokens across all 8 accent palettes (including Graphite, Purple, Emerald, Teal, Orange, Rose, Indigo, Blue) so `Create User`, `Reply`, `Save Memo`, and segmented controls consistently achieve WCAG AA/AAA readability.
- **KDE Plasma 6 Wayland Keep-on-Top & Shortcut Hint:** Added `gdbus` → `qdbus6`/`qdbus` fallback, active-window matching, `workspace.raiseWindow`, and Flatpak `--talk-name=org.kde.KWin`; corrected the Wayland fallback hint from `Alt+Space` (KRunner on KDE) to `Alt+F3 (KDE Plasma) / Alt+Space (GNOME)`.
- **XFCE & Linux X11 App Icon:** Explicitly embedded `_NET_WM_ICON` via `window.set_icon(app.default_window_icon())` on `"main"` and `"sticky-*"` windows plus hicolor icon files in `.deb` packaging so XFCE (`xfwm4`) never falls back to the generic Settings gear icon.
- **Desktop Toast Positioning:** Anchored Desktop (`md+`) toasts cleanly to bottom-right (`z-[95]`) while preserving Mobile (`< md`) centered positioning above `BottomTabbar`.

### Added & Improved
- **Confirm / Retype Password in Add Local Account:** Added password confirmation input with live mismatch validation in **Settings → Users** (`en`/`id`/`es`).
- **Faster Android Startup, Zero Blank Screen & Smart Cache:** Enabled `WebViewStartUpConfig.Builder.setShouldRunUiThreadStartUpTasks(false)` in `XmemosEarlyStartupProvider.kt`, added a 2500ms `#xm-boot-shell` safety failsafe, tightened Android cache ceilings (`36 MiB` thumbs / `32 MiB` HTTP / `120 MiB` total / `4h` temp TTL), and expanded `tabCacheState` with 5-minute TTL + `/archived` & `/inbox` SWR caching.

## [1.0.2] - 2026-12-08

### Security
- **Weekly Automated GitHub CodeQL v4 Audit:** Added `.github/workflows/codeql.yml` running automatically every week (`cron: '0 2 * * 1'`) + manual `workflow_dispatch` using `github/codeql-action/*@v4` (`build-mode: none`, `queries: security-extended,security-and-quality`) across `actions`, `javascript-typescript`, and `rust` with least-privilege permissions.
- **Custom Media Protocol Hardening (`xmemos-media://`):** Replaced wildcard `Access-Control-Allow-Origin: *` with a strict Tauri WebView origin allowlist + `Vary: Origin`, `X-Content-Type-Options: nosniff`, and `Content-Security-Policy: default-src 'none'; sandbox`.
- **Local Auth & PIN Brute-Force Protection:** Added in-memory `AuthRateLimiter` (`src-tauri/src/state.rs`, `commands/auth.rs`) with exponential lockout (15s–300s after 5 consecutive failures) on `auth_verify_pin`, `auth_sign_in`, and `auth_switch_account`.
- **Backup Manifest Size Cap & KWin `/tmp` Hardening:** Added a 4 MiB ceiling before deserializing untrusted `manifest.json` in `.xmemos` imports (`service/backup.rs`, plus upgraded `serde_json` to `1.0.157` in `Cargo.toml`/`Cargo.lock` closing `RUSTSEC-2026-0649` & `RUSTSEC-2026-0650`), and switched KWin Wayland temp scripts (`service/window_pin.rs`) to UUID v4 filenames created with `create_new(true)` + mode `0o600`.
- **DOMPurify XSS Hardening (`src/lib/utils/markdown.ts`):** Added explicit `FORBID_TAGS` (`script`, `iframe`, `object`, `embed`, `form`, `base`, `meta`, `link`) and strict `ALLOWED_URI_REGEXP`.

## [1.0.1] - 2026-12-08

### Fixed
- **Accurate Recursive Comment Indicators:** `count_visible_descendant_comments()` (`src-tauri/src/store/memo_relation.rs`) now uses a cycle-safe SQLite `WITH RECURSIVE` CTE filtering `row_status = 'NORMAL'` and viewer visibility so every parent memo and comment indicator reflects all valid nested replies underneath it; deleting a comment in `/memo/[uid]` now immediately refreshes parent `commentCount`.

### Added
- **Per-Account Persistent App Color Theme:** Added 8 WCAG AA/AAA accent palettes (`blue`, `indigo`, `purple`, `rose`, `orange`, `emerald`, `teal`, `graphite`) in **Settings → Preferences** stored independently per account in `xmemos_local.db` (`accent_theme:user:<id>` / `accent_theme:guest`) with zero-FOUC pre-paint hydration and race-safe switching.
- **Persistent Desktop Main Window State:** Added zero-extra-crate `src-tauri/src/service/window_state.rs` to restore the main Desktop window's last Fullscreen, Maximized, or Normal bounds before first paint (ignoring minimized dummy coordinates and validating against attached monitors).
- **Donate Page & Settings Entry:** Added **Settings → Support & Donate** (`/settings/donate`) featuring a lossless WebP Trakteer QR (`static/trakteer-qr.webp`), `https://trakteer.id/gnurendang` quick actions, and official Trakteer 2026 instructions and payment methods in EN/ID/ES.

## [1.0.0] - 2026-12-03

First official multi-platform release of **Xmemos** for **Android**, **GNU/Linux** (AppImage & Flatpak), **Windows 10/11** (Offline Installer & Portable), and **macOS 12+** (Apple Silicon & Intel).

### Highlights
- **1:1 Official FOSS Memos SQLite Compatibility:** Direct round-trip support for `memos_prod.db` (zero proprietary tables or columns), with device-only state isolated in `xmemos_local.db`.
- **100% Offline Multi-User Workspace:** Local `HOST`, `ADMIN`, and `USER` roles with `bcrypt` passwords, strict `PRIVATE`/`PROTECTED`/`PUBLIC` isolation, quick account switching, and HOST/ADMIN-managed 6-digit PIN + Android `BiometricPrompt` Local App Lock.
- **Persistent Desktop Sticky Notes & Android Home Screen Widgets:**
  - Floating Desktop Sticky Notes (`sticky-<uid>`) persist position, size, 6 Konsta palettes, and Always-on-Top state in `xmemos_local.db` and automatically restore across OS restarts/shutdowns via native per-user autostart (Linux XDG Autostart, Windows `HKCU\...\Run`, macOS `LaunchAgents`), while respecting PIN lock and Portable Mode.
  - Native OS Desktop shortcuts (`.desktop` with SVG preview, `.lnk` with `.ico`, `.app` with `.icns`) and Android resizable 6-color Home Screen widgets + pinned shortcuts.
  - Cross-OS Always-on-Top engine (Windows, macOS, Linux X11/XWayland, KDE Plasma 5/6 KWin Wayland D-Bus, idempotent Hyprland Wayland).
- **Konsta UI v5 iOS Liquid Glass & Desktop Split-View:** Zero-FOUC Light/Dark themes, 120fps scrubbable mobile Tabbar, responsive 1–2 column mobile / multi-column desktop Flexbox Masonry, frameless macOS-style desktop window chrome, and centralized keyboard shortcuts (`Ctrl+/`).
- **Rich Markdown, Offline Map & Media Engine:** KaTeX math (lazy-loaded), 28-language PrismJS highlighting, 60fps 100% offline vector world map + cached OpenStreetMap tiles + OsmAnd `geo:` handoff, PNG Share Card export, hybrid WebView/Rust image optimization, and crash-proof video compression (Android Jetpack Media3 hardware + optional Desktop system `ffmpeg`).
- **Atomic Dual-Mode Backup & Restore:** Temp-staged `.db` (`VACUUM INTO`) and `.xmemos` (ZIP + SHA-256 manifest) exports with atomic rollback, RBAC scopes (`ALL_USERS` / `ACTIVE_USER`), and bounded paginated backup history.
- **Zero-Bloat Performance & Supply-Chain Security:** Ultra-fast Android cold start (`WebViewCompat.startUpWebView`, 16KB-aligned `.so` mmap, lazy overlays), 48 MiB LRU thumbnail cap, 100% GMS-free FOSS codebase (`AGPL-3.0-or-later`), and deterministic multi-platform releases with SLSA provenance.
