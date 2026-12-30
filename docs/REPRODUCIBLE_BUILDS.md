# Deterministic & Reproducible Multi-Platform Builds

Xmemos produces deterministic, verifiable release builds with pinned toolchains and SLSA provenance across **Android**, **GNU/Linux (AppImage, .deb & Flatpak)**, **Windows 10/11 (Offline Installer & Portable)**, and **macOS 12+**.

## Determinism & Supply-Chain Controls

1. **Unified Timestamp:** Resolved once in `preflight` (`SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)`) and propagated to all platform jobs.
2. **Pinned Toolchains & Lockfiles:** `rust-toolchain.toml`, `.node-version`, `pnpm-lock.yaml` (`--frozen-lockfile`), `src-tauri/Cargo.lock` (`cargo --locked`), and pinned Android SDK/NDK.
3. **Deterministic Rust Release Profile (`src-tauri/Cargo.toml`):**
   - `CARGO_INCREMENTAL=0`
   - `RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$PWD=/workspace -C debuginfo=0"`
   - `opt-level = "s"`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`
4. **Compile-Time Platform Stripping:** `XMEMOS_TARGET_PLATFORM=android` strips Desktop chrome/dialogs; `XMEMOS_TARGET_PLATFORM=desktop` strips Android `.nomedia`/`BiometricPrompt`.
5. **Android APK Hygiene:** `dependenciesInfo { includeInApk = false; includeInBundle = false }`, `jniLibs.useLegacyPackaging = false` (16KB-aligned `.so`), `isPreserveFileTimestamps = false`, `isReproducibleFileOrder = true`, `zipalign -p 4`, and v2/v3-only `apksigner`.
6. **Desktop Packaging Hygiene:**
   - **GNU/Linux AppImage (`x86_64`, `aarch64`):** Built on `ubuntu:22.04` (`glibc 2.35`), stripped, `bundleMediaFramework: false`.
   - **GNU/Linux .deb (`x86_64`, `aarch64`):** Packaged as `Xmemos-v<VERSION>-linux-{x86_64,aarch64}.deb` on `ubuntu:22.04` (`glibc 2.35`) with stripped binaries.
   - **GNU/Linux Flatpak (`x86_64`, `aarch64`):** GNOME 51 sandbox (`--share=network` strictly CSP-scoped to FOSS OpenStreetMap tiles/geocoding; portal file dialogs; no `--filesystem=host`).
   - **Windows 10/11 (`x64`):** Offline NSIS LZMA installer (`webviewInstallMode: skip`) + `SOURCE_DATE_EPOCH`-normalized Portable `.zip` (`scripts/package-windows-portable.py`). Supports local `webview2\` Fixed Version Runtime on debloated/air-gapped PCs.
   - **macOS (`arm64`, `x64`):** Built via `--bundles app` and packaged mount-free with `ditto` + `hdiutil create -format UDZO` + `hdiutil verify`.
7. **Manual-Only Workflows & SLSA Provenance:** `.github/workflows/release.yml` (`workflow_dispatch` only) calls isolated per-OS workflows (`workflow_call` only, zero `secrets: inherit`) and attaches Sigstore SLSA Build Provenance via `actions/attest-build-provenance`.

## Independent Verification

```bash
# Verify two consecutive clean Android builds produce identical hashes
./scripts/verify-repro.sh aarch64

# Verify SHA-256 checksums
sha256sum -c --ignore-missing Xmemos-v<VERSION>-SHA256SUMS.txt

# Verify Android APK signature & certificate fingerprints
apksigner verify --verbose --print-certs Xmemos-v<VERSION>-android-arm64-v8a-release.apk

# Verify GitHub SLSA Build Provenance attestation (public repositories)
gh attestation verify Xmemos-v<VERSION>-linux-x86_64.AppImage --repo gnurendang/xmemos
gh attestation verify Xmemos-v<VERSION>-linux-x86_64.deb --repo gnurendang/xmemos
```

## Persistent Android Release Signing

Android requires updates for `org.xmemos.app` to share the same signing certificate and a strictly increasing `versionCode` (`major * 1_000_000 + minor * 1_000 + patch`):
1. **Automatic Mode (Default):** On first run without `ANDROID_KEYSTORE_BASE64`, `.github/workflows/android-release.yml` generates a permanent RSA-4096 PKCS12 keystore stored in the private GitHub Draft Release `xmemos-android-keystore-internal`. **Do not delete or publish that draft release.**
2. **Custom Keystore Override:** Run `./scripts/generate-android-keystore.sh` and configure `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` in GitHub Secrets.
