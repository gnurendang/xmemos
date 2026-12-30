# Xmemos

[![Version](https://img.shields.io/badge/Version-1.0.16-0A84FF)](CHANGELOG.md)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![FOSS: 100% GMS-Free](https://img.shields.io/badge/GMS--Free-100%25_FOSS-1976D2?logo=fdroid&logoColor=white)](docs/FDROID.md)
[![Offline-First](https://img.shields.io/badge/Offline--First-100%25_Local-047857)](docs/ARCHITECTURE.md)
[![Reproducible Builds](https://img.shields.io/badge/Reproducible_Builds-SLSA_Provenance-0A84FF?logo=githubactions&logoColor=white)](docs/REPRODUCIBLE_BUILDS.md)

[![Android](https://img.shields.io/badge/Android-API_24%E2%80%9336-3DDC84?logo=android&logoColor=white)](#release-packages)
[![GNU/Linux](https://img.shields.io/badge/GNU%2FLinux-AppImage_%7C_.deb_%7C_Flatpak-FCC624?logo=linux&logoColor=black)](#release-packages)
[![Windows](https://img.shields.io/badge/Windows-10%2F11_x64-0078D4?logo=windows&logoColor=white)](#release-packages)
[![macOS](https://img.shields.io/badge/macOS-12%2B_arm64_%7C_x64-000000?logo=apple&logoColor=white)](#release-packages)

**Xmemos** is a privacy-first, 100% offline-first microblogging and knowledge-capture app for **Android**, **GNU/Linux**, **Windows 10/11**, and **macOS**, built with **Tauri v2**, **Rust**, **SQLite (WAL + FTS5)**, **SvelteKit 3 + Svelte 5**, and **Konsta UI v5 (`theme="ios"`)**.

## Core Features

- **1:1 Official Memos SQLite Compatibility:** Uses the exact `memos_prod.db` schema of [Official FOSS Memos](https://usememos.com/). Export `.db` or `.xmemos` archives straight to/from a self-hosted Memos server with zero data loss.
- **100% Offline Multi-User & Local App Lock:** Local `HOST`/`ADMIN`/`USER` roles with `bcrypt` hashes, `PRIVATE`/`PROTECTED`/`PUBLIC` isolation, quick account switching, and HOST/ADMIN-managed 6-digit PIN (+ Android `BiometricPrompt`).
- **Persistent Desktop Sticky Notes & Android Widgets:** Pin memos as floating Desktop Sticky Notes (6 color palettes, Always-on-Top, rich Markdown/attachments) that persist position, size, color, and open state across OS restarts/shutdowns, plus native Desktop shortcuts (`.desktop`/`.lnk`/`.app`) and Android Home Screen widgets.
- **Rich Markdown, Offline Map & Smart Media:** Lazy-loaded KaTeX math, 28-language PrismJS highlighting, nested `#tags`, monthly activity calendar, 60fps offline vector world map + cached OpenStreetMap + OsmAnd handoff, PNG Share Cards, and image/video compression with atomic writes.
- **Atomic Dual-Mode Backup & Portable Mode:** Export `.db` (`VACUUM INTO`) or `.xmemos` (ZIP + SHA-256 manifest) via native OS/SAF File Manager dialogs. Supports `/Android/media/` on Android and self-contained `./data/` Portable Mode on Desktop.
- **Multi-Language (i18n):** Instant switching between **English (`en`)**, **Bahasa Indonesia (`id`)**, and **Español (`es`)**.

## Release Packages

| Platform | Format | Notes |
| :--- | :--- | :--- |
| **Android** (API 24–36) | `.apk` (`arm64-v8a`, `armeabi-v7a`, `x86_64`, `universal`) | Deterministic v2/v3 signed, 100% GMS-free, F-Droid ready |
| **GNU/Linux (AppImage)** | `.AppImage` (`x86_64`, `aarch64`) | Ubuntu 22.04 (`glibc 2.35`), stripped & lean |
| **GNU/Linux (Debian/Ubuntu/Devuan)** | `.deb` (`x86_64`, `aarch64`) | Native Ubuntu 24.04 package; official upstream `extra-data` source for [FlatPark](docs/FLATPARK.md) |
| **GNU/Linux (Flatpak)** | `.flatpak` (`x86_64`, `aarch64`) | GNOME 51 sandbox, portal dialogs, CSP-scoped OSM |
| **Windows 10/11 (Installer)** | `-setup.exe` (`x64`) | Offline NSIS LZMA installer using OS WebView2 Runtime |
| **Windows 10/11 (Portable)** | `-portable.zip` (`x64`) | Extract & run `Xmemos.exe`; self-contained `./data/` via `portable.flag` |
| **macOS 12+** | `.dmg` (`arm64` & `x64`) | Native per-architecture disk images |

> **Air-Gapped / Debloated Windows:** Removing Microsoft Edge does not affect Xmemos. If WebView2 Runtime was also removed, place a portable **WebView2 Fixed Version Runtime** in a `webview2\` folder next to `Xmemos.exe`.

## Quick Start

```bash
pnpm install --frozen-lockfile
pnpm version:check && pnpm license:check && pnpm foss:check
pnpm check && pnpm test && pnpm build
cd src-tauri && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked
```

Run locally:
- Desktop: `pnpm tauri dev`
- Android: `pnpm tauri android dev`

## Manual Multi-Platform Release

Releases run strictly via manual `workflow_dispatch` on `.github/workflows/release.yml`:

```bash
gh workflow run release.yml \
  -f release_channel=stable \
  -f build_android=true \
  -f target_abis=all \
  -f build_linux_appimage=true \
  -f build_linux_flatpak=true \
  -f build_windows=true \
  -f build_macos=true \
  -f publish_release=true
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database Compatibility](docs/DATABASE_COMPATIBILITY.md)
- [Development Setup](docs/DEVELOPMENT.md)
- [F-Droid & FOSS Guide](docs/FDROID.md)
- [FlatPark Publishing Guide](docs/FLATPARK.md)
- [Reproducible Builds](docs/REPRODUCIBLE_BUILDS.md)
- [Security Policy](SECURITY.md) | [Contributing](CONTRIBUTING.md) | [Changelog](CHANGELOG.md)

## License

Copyright (C) 2026 Xmemos Contributors. Licensed under **AGPL-3.0-or-later**. See [LICENSE](LICENSE).
