# AGENTS.md — Mandatory AI Coding Agent Guardrails for Xmemos

All AI coding agents (Gemini, Claude, GPT, DeepSeek, Copilot, Cursor, Windsurf, Antigravity IDE) **MUST** read and obey this file and `docs/ai/*` before modifying any file. **Never assume or hallucinate APIs—verify against the codebase and official docs first.**

## 1. Core Integrity & Licensing (NEVER Violate)
- **1:1 Official Memos SQLite Schema:** NEVER add custom columns or proprietary tables to `memos_prod.db`. All device-only data (FTS5, sessions, PIN locks, UI prefs, drafts, backup history, `sticky_window_session`) belongs strictly in `xmemos_local.db`. See [docs/ai/SCHEMA_CONTRACT.md](docs/ai/SCHEMA_CONTRACT.md).
- **100% FOSS & GMS-Free:** NEVER add `com.google.android.gms`, `com.google.firebase`, Play Services, proprietary SDKs, or telemetry. Verify with `pnpm foss:check`.
- **AGPL-3.0-or-later Headers:** Every source file must carry the SPDX AGPLv3 header (`pnpm license:apply` / `pnpm license:check`).
- **Single Version SSOT:** Edit `"version"` ONLY in `package.json` (`src-tauri/tauri.conf.json` points to `"../package.json"`), then run `pnpm version:sync && pnpm version:check`. Never add manual changelog text or stacked `<release>` tags to `packaging/flatpak/org.xmemos.app.metainfo.xml`.
- **Locked Dependencies (`Cargo.lock` & `pnpm-lock.yaml`):** NEVER add new Rust crates to `Cargo.toml` without updating `Cargo.lock` via Cargo (CI runs `cargo --locked`). Prefer zero-extra-crate native solutions for OS integrations.
- **No Unwrap/Expect or Stubs:** NEVER leave `TODO`/`FIXME` stubs or `.unwrap()`/`.expect()` in `src-tauri/src/commands/`. Always return `AppResult<T>` and enforce auth/RBAC in Rust.

## 2. Frontend Architecture (Svelte 5 + SvelteKit 3 + Konsta UI v5)
- **Strict TypeScript + Svelte 5 Runes Only:** Zero `.js` files in `src/`. Use `$state`, `$derived`, `$effect`, `$props` exclusively. NEVER use Svelte 4 syntax (`export let`, `$:`, `createEventDispatcher`, `writable()`) or deprecated SvelteKit 2 `goto()` options (use `reset: false`, `replace: true`, `refreshAll: true`).
- **Safe `$effect` & Async Cleanup Discipline:** Always wrap `$effect` bodies that read and write local `$state` in `untrack()` to prevent `effect_update_depth_exceeded`. For EVERY async Tauri/DOM listener inside `onMount` (`onMoved`, `onResized`, `listen`, `subscribeDesktopWindowState`), ALWAYS guard with `let disposed = false;` and immediately invoke the unlisten function if `disposed` is true when the Promise resolves.
- **Konsta UI v5 iOS Theme Only:** Keep `<App theme="ios" dark={true} safeAreas>`. Never switch to Material theme. NEVER wrap `{@render children()}` inside `<App>` in a transformed `<div>` (collapses Konsta `<Page>` height to `0px`). NEVER add `!border`, `!shadow`, or `!min-w-*` to `<Toast class="...">` in `src/routes/+layout.svelte` (Konsta v5 renders an inner iOS glass pill inside the outer positioning wrapper; styling the outer wrapper creates an offside double outline).
- **120fps Mobile Tabbar & GPU Transitions:** Never style `.xm-ios-tabbar-pill` with a solid blue background, never bind `transform` in `pillEl`'s Svelte `style={...}`, never call `goto()` mid-drag during `pointermove` (commit on `pointerup`), and never re-introduce `document.startViewTransition()` on mobile.
- **Mobile 2-Column Masonry & Top-Anchored Editor:** Keep 1-column List + 2-column Grid/Masonry available on mobile (`< md`) in `TimelineDisplayPopover.svelte` and `MemoMasonryGrid.svelte`. Keep `MemoEditor.svelte` inside `{#if opened}` as a dedicated `role="dialog"` (never Konsta `<Sheet>` with `top: 0 !important`), and never show visibility selectors on comments (comments inherit root memo visibility).
- **Frame-0 Cold-Start Diet:** Never statically import `katex`, `leaflet` CSS, or closed-by-default root overlays (`MemoActionsSheet`, `ImageLightbox`, `LocationPreviewPopover`, `TimelineDisplayPopover`, `KeyboardShortcutsModal`, `PinLockOverlay`) into `app.css` or `+layout.svelte`.

## 3. Desktop Sticky Notes, Window Chrome & Platform Separation
- **Adaptive Platform Gates:** Gate Android-only APIs/UI behind `supportsNomedia()` / `supportsAndroidBiometric()`, and Desktop-only APIs/UI behind `isDesktopTauri()` / `#[cfg(desktop)]`.
- **Persistent Desktop Sticky Notes Across OS Restart/Shutdown:**
  - Persist open sticky window sessions (`memo_uid`, `x`, `y`, `width`, `height`, `color`, `always_on_top`, `is_open`) exclusively in `xmemos_local.db` (`sticky_window_session`, `src-tauri/src/service/sticky_session.rs`).
  - NEVER clear `is_open = 1` on `WindowEvent::Destroyed` or `RunEvent::Exit` (otherwise OS shutdown wipes active sticky notes). Clear `is_open = 0` ONLY on explicit user close (`system_close_sticky_session`) or memo deletion (`remove_sticky_session`).
  - Keep per-user OS autostart (`--restore-stickies`) zero-extra-crate (Linux XDG Autostart, Windows `HKCU\...\Run`, macOS `LaunchAgents`), auto-removed when zero sticky notes are open, and strictly disabled in Portable Mode (`portable.flag`).
  - Convert physical coordinates using `await win.scaleFactor()` (`core:window:allow-scale-factor` in `capabilities/desktop.json`). Keep Hyprland Always-on-Top idempotent via `hyprctl clients -j` before `hyprctl dispatch pin`.
  - Keep `system_focus_main_route` capable of recreating `"main"` if it was closed while sticky notes stayed open.
- **Frameless Desktop Header:** Never combine `data-tauri-drag-region` and `onmousedown={handleTitlebarMouseDown}` on the same element; keep the `>= 4px` drag-slop guard so Windows double-click maximize/restore works.

## 4. Security, Media, Backup & Mobile Bridges
- **HOST/ADMIN Local App Lock:** Both `auth_set_lock_config` and `system_set_local_pref` (`require_password_after_sign_out`) MUST enforce `require_admin_or_host(&state)?`; hide the Local App Lock card for `USER` accounts in `settings/account/+page.svelte`.
- **Biometric & Lockout-Proof Unlock Invariants:** Android biometric unlock MUST require an active 6-digit PIN (`set_user_lock_config` rejects biometric-only and `clear_pin` forces `biometric_enabled = false`), verify `BiometricManager.canAuthenticate(...) == BIOMETRIC_SUCCESS` + live `authenticateBiometric()` before enabling, and keep `BiometricPrompt` on `BIOMETRIC_STRONG | BIOMETRIC_WEAK` with `setNegativeButtonText` (avoiding API 28–29 `DEVICE_CREDENTIAL` crashes). `PinLockOverlay.svelte` MUST always keep the rate-limited `auth_verify_password` account-password fallback reachable (and auto-selected when `!hasPin`) and display `errorMsg` outside `{#if hasPin}`.
- **Android Downloads, Widgets & Startup:** Route Android exports through `MediaStore.Downloads` (`Download/Xmemos`). Keep `XmemosMemoWidgetProvider` `@RemoteView`-safe (`LinearLayout`/`FrameLayout`/`ImageView`/`TextView`, explicit `Intent` + `FLAG_IMMUTABLE`, `res/raw/keep.xml` R8 protection). Keep `XmemosEarlyStartupProvider` (`WebViewCompat.startUpWebView`) and `XmemosStartupOptimizer` cache ceilings (36 MiB `thumbs`, 32 MiB HTTP, 120 MiB `cacheDir`).
- **Media & Video Compression:** Keep hybrid WebView/Rust image compression, `max-upload-size-mb` HOST/ADMIN enforcement, Android Jetpack Media3 hardware compression (`XmemosVideoCompressor.kt`), and zero-bundled-binary optional Desktop `ffmpeg` (`service/video.rs`) inside `spawn_blocking`.
- **Backup Hygiene:** Stage exports strictly in `temp/backup_exports/` and always clean up via `backup_finalize_export` in `try/finally`. Keep `prune_backup_history()` (100-row cap / 180-day retention) and paginated lazy loading.
- **100% Offline Vector Map:** Keep `createOfflineVectorTileLayer` (`zIndex: 1`) beneath `createOfflineOsmTileLayer` (`zIndex: 2`) and Leaflet `zoomSnap: 0` + rAF pinch guard.

- **Accurate Recursive Comment Counts:** ALWAYS compute `comment_count` via `memo_relation::count_visible_descendant_comments()` (cycle-safe SQLite `WITH RECURSIVE` CTE filtering `row_status = 'NORMAL'` and viewer visibility) — NEVER revert to raw 1-level `memo_relation` counting, and always refresh parent `memoView` after deleting a comment in `/memo/[uid]`.
- **Per-Account Accent Color Theme Isolation:** Store per-account accent color strictly in `xmemos_local.db` (`accent_theme:user:<id>` / `accent_theme:guest`) via `themeState.syncForAccount()` with `accentSyncSeq` race protection. NEVER hardcode blue hex/Tailwind classes (`#007aff`, `#0a84ff`, `bg-sky-*`) where semantic `--xm-accent*` / `--xm-heat-*` CSS tokens apply.
- **Persistent Desktop Main Window State:** Keep `src-tauri/src/service/window_state.rs` (`#[cfg(desktop)]`) ignoring `is_minimized()` coordinates and validating restored bounds against `available_monitors()` before `window.show()`.
- **Donate Page & Asset Hygiene:** Keep `/settings/donate` linked from `src/routes/settings/+page.svelte` with lossless `static/trakteer-qr.webp` inside a solid white high-contrast QR container (`bg-white`) and `https://trakteer.id/gnurendang` opened via `plugin:opener|open_url`.

## 5. CI/CD & Documentation Hygiene
- **Manual-Only CI/CD:** NEVER add `push`, `pull_request`, or `schedule` triggers to `.github/workflows/release.yml` (`workflow_dispatch` only) or reusable workflows (`workflow_call` only). Never use `secrets: inherit`. Keep persistent Android signing (`xmemos-android-keystore-internal`) and mount-free macOS `ditto` + `hdiutil create` DMG packaging.
- **No Bloated Docs:** NEVER append chronological per-version patch logs to `docs/ARCHITECTURE.md` or `AGENTS.md`. Keep `ARCHITECTURE.md` strictly current-state and put release history only in `CHANGELOG.md`.

- **Automated CodeQL v4 Security Audit:** Keep `.github/workflows/codeql.yml` on `github/codeql-action/*@v4` (never downgrade to deprecated v3), weekly `schedule` + `workflow_dispatch`, `actions` / `javascript-typescript` / `rust` (`build-mode: none`), `persist-credentials: false`, and least-privilege `permissions`.
- **Media Protocol, Auth Rate-Limit & XSS Hardening:** NEVER revert `xmemos-media` to `Access-Control-Allow-Origin: *` or drop `nosniff`/`sandbox` CSP headers; NEVER remove `AuthRateLimiter` from `auth_sign_in`, `auth_verify_pin`, or `auth_switch_account`; NEVER remove `create_new(true)` + `0o600` on KWin `/tmp` scripts, the 4 MiB `manifest.json` cap, or `FORBID_TAGS`/`SAFE_ALLOWED_URI_REGEXP` in `markdown.ts`. ALWAYS keep Cure53's non-scheme clause (`[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$)|$`) in `SAFE_ALLOWED_URI_REGEXP` (omitting it strips `data-task-index`, `checked`, `data-tag`, and `data-copy-code` in WebViews!), keep pre-order `taskIndex++` before `this.parser.parse()` in `renderer.listitem`, and keep fenced-code skipping in Rust `toggle_task_checkbox`.

- **Event-Driven Sticky & Android Widget Hot-Sync:** Keep `emit_memo_changed` / `emit_memo_deleted` in `commands/memo.rs` emitting `xmemos:memo-updated` / `xmemos:memo-deleted` and invoking `sync_memo_widget` on `#[cfg(mobile)]` with `created_ts` so Desktop Sticky Notes and Android Home Screen Widgets stay live without reopening; never clobber `draftContent` while `editing === true`. Always display static memo creation date/time (`createdTs` formatted via Android `DateFormat.getMediumDateFormat` + `getTimeFormat`, `formatFullTimestamp` fallback) instead of stale relative `Xm ago` text, deduplicate line 0 from widget `preview` across JS/Rust/Kotlin, and hide `sticky_widget_body` (`View.GONE`) when `preview` is blank.
- **Dark-Mode Button Contrast Separation:** NEVER set Dark Mode `--k-color-primary` to light pastels (`#cbd5e1`, `#c084fc`, `#34d399`, etc.) because Konsta `<Button>` renders `#ffffff` text on `--k-color-primary`. Always keep `--k-color-primary` saturated (>= 4.5:1 vs white) and `--xm-accent` luminous (>= 5:1 vs black).
- **Linux DE Icon & KDE Plasma KWin Keep-on-Top:** Always call `window.set_icon(app.default_window_icon())` on Desktop `"main"` and `"sticky-*"` windows (fixes XFCE gear icon fallback). Keep `--talk-name=org.kde.KWin` in `packaging/flatpak/org.xmemos.app.yaml`, `gdbus`→`qdbus6`→`qdbus` fallback in `window_pin.rs`, and `Alt+F3 (KDE Plasma) / Alt+Space (GNOME)` in i18n hints.
- **Android Off-UI WebView Startup & Smart Cache:** Keep `setShouldRunUiThreadStartUpTasks(false)` in `XmemosEarlyStartupProvider.kt`, the 2500ms `#xm-boot-shell` failsafe in `src/app.html`, and bounded cache ceilings (`36 MiB` thumbs / `32 MiB` HTTP / `120 MiB` total) in `XmemosStartupOptimizer.kt`.

- **Cross-Target Clippy `-D warnings` & Android Kotlin Discipline:** Always use `.inspect(|_| ...)` instead of `.map(|v| { side_effect(); v })` (`clippy::manual_inspect`), audit `#[cfg(mobile)]`, `#[cfg(target_os = "windows")]`, and `#[cfg(target_os = "macos")]` branches for moved-value borrows (`E0382`), and NEVER invent undeclared Kotlin constants or helper names in `plugins/tauri-plugin-xmemos-storage/android/` (keep all `XmemosMemoWidgetProvider` SharedPreferences keys centralized in `companion object` and always call `buildRemoteViews(...)`).

## 6. Mandatory Pre-Commit Verification
```bash
pnpm version:check && pnpm license:check && pnpm foss:check
pnpm check && pnpm test && pnpm build
cd src-tauri && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked
```

## Reference Guides
- [docs/ai/CONVENTIONS.md](docs/ai/CONVENTIONS.md)
- [docs/ai/SCHEMA_CONTRACT.md](docs/ai/SCHEMA_CONTRACT.md)
- [docs/ai/TASK_PLAYBOOK.md](docs/ai/TASK_PLAYBOOK.md)
