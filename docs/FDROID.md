# F-Droid & IzzyOnDroid Distribution Guide

Xmemos is engineered to comply 100% with the [F-Droid Inclusion Policy](https://f-droid.org/docs/Inclusion_Policy/) and Reproducible Builds standard:

- **License:** `AGPL-3.0-or-later` (verified via `pnpm license:check`)
- **Zero Proprietary Dependencies:** 0 GMS, 0 Firebase, 0 Play Services, 0 trackers/analytics (verified via `pnpm foss:check`)
- **Zero Anti-Features:** 100% offline-first (`No NonFreeNet`, `No NonFreeDep`, `No Tracking`)
- **No Google Dependency Info Block:** `dependenciesInfo { includeInApk = false; includeInBundle = false }`
- **Fastlane Metadata:** Included in `fastlane/metadata/android/en-US/`
- **Per-ABI Split APKs:** `arm64-v8a`, `armeabi-v7a`, `x86_64` keep APK sizes compact for F-Droid and IzzyOnDroid

## Version & ABI Notes

- Replace `<VERSION>` with the SemVer string in `package.json` (git tag `v<VERSION>`).
- Replace `<VERSION_CODE>` with the integer computed by `scripts/sync-version.ts`: `major * 1000000 + minor * 1000 + patch` (for example, `1.0.13` maps to `1000013`).
- `Binaries:` and `output:` both target `arm64-v8a`. Passing `--split-per-abi --target aarch64` outputs `app/build/outputs/apk/release/app-arm64-v8a-release-unsigned.apk`. If `--split-per-abi` is omitted while targeting `aarch64`, Gradle writes the same single-ABI `arm64-v8a` APK under `app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk`.

## Reference `fdroiddata` Metadata (`metadata/org.xmemos.app.yml`)

```yaml
Categories:
  - Writing
  - Productivity
License: AGPL-3.0-or-later
AuthorName: Xmemos Contributors
SourceCode: https://github.com/gnurendang/xmemos
IssueTracker: https://github.com/gnurendang/xmemos/issues
Changelog: https://github.com/gnurendang/xmemos/blob/main/CHANGELOG.md

AutoName: Xmemos

RepoType: git
Repo: https://github.com/gnurendang/xmemos.git
Binaries: https://github.com/gnurendang/xmemos/releases/download/v%v/Xmemos-v%v-android-arm64-v8a-release.apk

Builds:
  - versionName: <VERSION>
    versionCode: <VERSION_CODE>
    commit: v<VERSION>
    subdir: src-tauri/gen/android
    sudo:
      - apt-get update
      - apt-get install -y curl pkg-config libssl-dev
    prebuild:
      - cd ../.. && pnpm install --frozen-lockfile
      - cd ../.. && pnpm build
      - cd ../.. && pnpm tauri android init --ci && pnpm tauri icon src-tauri/icons/icon.png
      - cd ../.. && pnpm version:sync
    build:
      - export CARGO_INCREMENTAL=0
      - export RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$PWD=/workspace -C debuginfo=0"
      - cd ../.. && pnpm tauri android build --apk --split-per-abi --target aarch64
    output: app/build/outputs/apk/release/app-arm64-v8a-release-unsigned.apk

AutoUpdateMode: Version
UpdateCheckMode: Tags
CurrentVersion: <VERSION>
CurrentVersionCode: <VERSION_CODE>
```
