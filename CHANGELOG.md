# Changelog

All notable changes to **Xmemos** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
