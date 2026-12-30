# Task Playbook (SOP for Safe Changes)

## 1. Adding a Tauri IPC Command
1. Add parameterized SQL queries in `src-tauri/src/store/<domain>.rs`.
2. Add business logic / RBAC checks in `src-tauri/src/service/<domain>.rs`.
3. Add `#[tauri::command]` handler in `src-tauri/src/commands/<domain>.rs` returning `AppResult<T>` (no `.unwrap()`/`.expect()`).
4. Register in `tauri::generate_handler![...]` inside `src-tauri/src/lib.rs` (and gate Desktop-only logic with `#[cfg(desktop)]` so Android compiles cleanly with zero warnings).
5. Mirror the DTO in `src/lib/types/<domain>.ts` and expose a typed method in `src/lib/api/<domain>.ts`.
6. Add a Rust test in `src-tauri/tests/compatibility_tests.rs`.

## 2. Adding a UI Route or Overlay
1. Create `src/routes/<path>/+page.svelte` wrapped in `<AppShell>` using Konsta UI v5 iOS components.
2. Keep closed-by-default root overlays dynamically imported (`{#await import(...)}`).
3. Gate platform-specific UI with `isDesktopTauri()`, `supportsNomedia()`, or `supportsAndroidBiometric()`.
4. Guard all async listeners in `onMount` with `let disposed = false;`.
5. Verify with `pnpm check && pnpm test && pnpm build`.

## 3. Cutting a Multi-Platform Release
1. Update `"version"` ONLY in `package.json` and add the matching `## [X.Y.Z] - YYYY-MM-DD` section in `CHANGELOG.md`.
2. Run `pnpm version:sync && pnpm version:check && pnpm license:apply && pnpm license:check && pnpm foss:check`. (`version:sync` / `version:check` also syncs the `README.md` version badge and rejects stale hardcoded Xmemos release versions in evergreen `.md` files.)
3. Verify `pnpm check && pnpm test && pnpm build` and `cd src-tauri && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked`.
4. Commit, push, and trigger `.github/workflows/release.yml` manually via `workflow_dispatch`.
