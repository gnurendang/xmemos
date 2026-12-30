# Coding Conventions (AI Agent Reference)

## Svelte 5 & SvelteKit 3 (Strict)
- Always use `<script lang="ts">` and Svelte 5 Runes (`$state`, `$derived`, `$effect`, `$props`, `$bindable`, `{#snippet ...}`, `{@render ...}`).
- **Forbidden:** `export let`, `$:`, `createEventDispatcher`, `writable()`/`readable()`, `<slot>`, legacy `$lib` imports, deprecated `sveltekit({ alias })`, and SvelteKit 2 `goto()` options (`keepFocus`, `noScroll`, `replaceState`, `invalidateAll`; use `reset: false`, `replace: true`, `refreshAll: true`).
- **Subpath Imports:** Use `#lib/*` from `package.json` `"imports"` with explicit extensions (`.ts`, `.svelte.ts`, `.svelte`). Do not override `compilerOptions.paths` in `tsconfig.json`.
- **Safe `$effect` & Async Cleanup:** Wrap `$effect` bodies that read and write local `$state` in `untrack()`. Guard every async Tauri/DOM listener inside `onMount` with `let disposed = false;` and invoke the unlisten callback immediately if `disposed` is true when resolved.

## TypeScript (Strict)
- Zero `.js` files inside `src/`.
- `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true`, zero `any`.
- Mirror Rust `#[serde(rename_all = "camelCase")]` structs with explicit DTO interfaces in `src/lib/types/`.

## Konsta UI v5 iOS + Liquid Glass & WCAG 2.2
- Keep `<App theme="ios" dark={true} safeAreas>` (never `theme="material"`).
- Use native Konsta UI v5 components without double-wrapping them in conflicting `.glass-surface` fixed containers.
- Inside Konsta `<Dialog>`, place body content in the default `children` slot and style destructive buttons with solid iOS red (`!bg-[#d70015] dark:!bg-[#ff453a] !text-white`).
- Use `<input type="text" inputmode="search" enterkeyhint="search" role="searchbox">` for search bars to prevent duplicate WebKitGTK clear buttons.
- Pair `<BlockTitle class="!mt-5 !mb-2 !px-1">` with `<List strong inset class="!my-0 !mx-0">`.
- Never hardcode blue accent colors (`#007aff`, `#0a84ff`, `bg-sky-*`); always use `--xm-accent*` / `--xm-heat-*` tokens so all 8 per-account color themes stay consistent.
- Use semantic high-contrast tokens from `src/app.css` (`.xm-text-primary`, `.xm-text-secondary`, `.xm-text-muted`, `.xm-text-accent`, `.xm-input`). Animate only `transform` and `opacity`.

## Rust
- Zero `.unwrap()` or `.expect()` in `src-tauri/src/commands/`. Return `AppResult<T>`.
- Use strictly parameterized `rusqlite::params!` queries.
- Enforce authentication, RBAC (`HOST`/`ADMIN`/`USER`), and visibility rules in Rust before touching SQLite.
- Never add new crates to `Cargo.toml` without updating `Cargo.lock` (CI enforces `cargo --locked`).

## Documentation
- Zero em dashes (`antislop` R-02) and zero hardcoded release versions (`<VERSION>` / `v<VERSION>` placeholders only) in evergreen docs (`docs/**/*.md`, `CONTRIBUTING.md`, `SECURITY.md`).
