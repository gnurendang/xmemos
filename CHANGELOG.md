# Changelog

All notable changes to **Xmemos** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
