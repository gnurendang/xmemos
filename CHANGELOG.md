# Changelog

All notable changes to **Xmemos** are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.19] - 2026-12-30

### Fixed
- **Android IME Keyboard Height Bridge & Zero-Double-Shrink Viewport (`XmemosStoragePlugin.kt`, `src/lib/utils/keyboard-math.ts`, `src/lib/utils/keyboard.svelte.ts`, `src/app.html`, `src/app.css`):** Added a non-clobbering native Android IME height bridge (`--xm-android-ime-height`, `__xmUpdateAndroidInsets`, `addOnGlobalLayoutListener`, and API 30+ `WindowInsetsAnimation.Callback(DISPATCH_MODE_CONTINUE_ON_SUBTREE)`), introduced `computeKeyboardViewportMetrics()` zero-double-shrink deduplication between WebView resize and IME insets, enabled `interactive-widget=resizes-content` in `src/app.html`, and pinned `.xm-kb-editor-sheet` with `position: fixed` on mobile in `src/app.css`.
- **Mobile MemoEditor Keyboard Scroll & iOS Accessory Toolbar UX (`MemoEditor.svelte`):** Collapsed non-typing Visibility/Past metadata while `keyboardState.open` so only the compact WYSIWYG formatting toolbar docks above the keyboard (with a 1-tap Hide Keyboard button), preserved `onmousedown` `e.preventDefault()` on the mobile WYSIWYG toolbar so formatting taps do not dismiss the keyboard or drop focus, and replaced the rigid `min-h-[180px]` on `<textarea>` with `min-h-0 pb-12` while `keyboardState.open` so long memos scroll smoothly above the keyboard.
- **Regression Tests (`src/lib/utils/keyboard-editor.test.ts`):** Added 9 Vitest unit and contract tests covering zero-double-shrink keyboard geometry across all platforms, native Android IME bridge invariants, viewport meta, CSS pinning, and mobile `MemoEditor` UX.

### Changed
- Bumped version from `1.0.18` to `1.0.19` (`versionCode = 1000019`).

## [1.0.18] - 2026-12-30

### Fixed
- **Android Edge-to-Edge Status Bar Overlap & Konsta Safe-Area Bridge (`XmemosStoragePlugin.kt`, `src/app.css`):** Replaced `ViewCompat.setOnApplyWindowInsetsListener(webView)` (which overwrote Chromium Android System WebView's internal listener and zeroed CSS `env(safe-area-inset-*)`, causing the top mobile `<Navbar>` to collide with the Android status bar) with a read-only, non-clobbering `ViewCompat.getRootWindowInsets` + `addOnLayoutChangeListener` + `addOnAttachStateChangeListener` + `onResume` observer, and bridged Konsta UI v5 `.k-app.safe-areas, .safe-areas` `--k-safe-area-*` variables to unified `--xm-safe-*` tokens while preserving `max(env(...), var(--xm-android-inset-*))` double-padding immunity and IME bottom-inset zeroing.
- **Regression Tests (`src/lib/utils/safe-area-insets.test.ts`):** Added automated Vitest contract tests locking the non-clobbering Kotlin `WindowInsetsCompat` observer and Konsta `.k-app.safe-areas` CSS bridge invariants.

### Changed
- Bumped version from `1.0.17` to `1.0.18` (`versionCode = 1000018`).

## [1.0.17] - 2026-12-30

### Fixed
- **100% FOSS Multi-Provider Android GPS & Desktop Geolocation (`XmemosStoragePlugin.kt`, `AndroidManifest.xml`, `models.rs`, `desktop.rs`, `src-tauri/src/commands/system.rs`, `src/lib/utils/geolocation.ts`, `MemoLocationPicker.svelte`, `src/routes/map/+page.svelte`):** Replaced single-provider `firstOrNull()` lookup with an accuracy-scored cache scan (including `PASSIVE_PROVIDER`) and concurrent race across `FUSED_PROVIDER` (API 31+), `NETWORK_PROVIDER`, and `GPS_PROVIDER` (if fine) using `LocationRequest.Builder` (API 31+) and `LocationManagerCompat` (API 24-30) with `stale`/`ageMs` metadata, `android.hardware.location.network` (`required="false"`), W3C `mapGeolocationErrorCode(2) -> 'UNAVAILABLE'`, outer JS timeout guard, fast desktop low-accuracy path, shared `getGeoErrorToastKey`, and `AbortSignal` cancellation.
- **Nested Memo Detail Back-Navigation (`src/lib/state/nav-history.svelte.ts`, `src/lib/state/nav-history.test.ts`, `AppShell.svelte`, `src/routes/memo/[uid]/+page.svelte`, `src/routes/+layout.svelte`):** Added a reactive navigation history stack synced via `afterNavigate` and wired through `AppShell` `onBack` for 1:1 Desktop and Android nested back-navigation (`window.history.back()` when `stack.length > 1`, `Alt+ArrowLeft`/`Meta+[` shortcut), dynamic `backLabel`, and `goto(..., { replace: true })` anti-loop handling on deep-links, archive, and delete without extra breadcrumb chrome.
- **Android Edge-to-Edge WindowInsets Bridge & Safe-Area Tokens (`XmemosStoragePlugin.kt`, `src/app.css`, `AccountSwitcherSheet.svelte`, `MemoActionsSheet.svelte`, `ImageLightbox.svelte`, `MemoEditor.svelte`, `AppShell.svelte`, `src/routes/+layout.svelte`):** Added a non-consuming `ViewCompat.setOnApplyWindowInsetsListener` CSS custom property bridge (`--xm-android-inset-*`, clamped to `0px` bottom when IME is visible) without overwriting Tauri's `WebViewClient`, unified `--xm-safe-*` tokens with `html.xm-kb-open { --xm-safe-bottom: 0px; }`, and migrated all mobile bottom sheets, bars, lightboxes, and toast spacing to `calc(var(--xm-safe-bottom, 0px) + ...)` and `--xm-safe-top`.
- **Single-Row Mobile Composer Auto-Save Layout (`MemoEditor.svelte`):** Moved `autoSaveControls(true)` inline onto the mobile metadata row (`< md` when `!isCommentMode`), removed the wrapped `w-full` row, locked the visibility/timestamp row to `flex-nowrap`, and preserved `truncate` on saving/saved/failed spans plus `shrink-0` on `Retry` and `charCount` for 360px `id`/`es` viewports.

### Changed
- Bumped version from `1.0.16` to `1.0.17` (`versionCode = 1000017`).

## [1.0.16] - 2026-12-30

### Added
- **Unified Konsta UI iOS Dropdowns (`IosSelect.svelte`, `TimelineDisplayPopover.svelte`):** Replaced raw HTML `<select>` controls with `<IosSelect>` (`fixed z-[90]`, `backStack` priority `90` above `TimelineDisplayPopover` `80`, `Escape` `stopPropagation()`, and `44px` mobile tap targets).
- **100% FOSS Native Android GPS & OsmAnd Integration (`AndroidManifest.xml`, `XmemosStoragePlugin.kt`, `src-tauri/src/commands/system.rs`, `src/lib/utils/geolocation.ts`, `src/routes/map/+page.svelte`, `MemoLocationPicker.svelte`):** Added zero-GMS AOSP `LocationManager` / `LocationManagerCompat` positioning via `system_get_current_location` and native `system_open_geo_location` (`geo:` intent with OpenStreetMap web fallback on Android, direct OpenStreetMap web URL on Desktop), plus localized GPS/browser status messages.
- **Event-Driven Memo Auto-Save (`src/lib/utils/memo-autosave.ts`, `src/lib/utils/memo-autosave.test.ts`, `MemoEditor.svelte`):** Added `MemoAutoSaveController` with a single-flight mutex and in-place `activeMemoId` create-to-update transition to prevent duplicate memos, skip `onSaved` on intermediate ticks, disable auto-save in `isCommentMode`, and provide status/retry controls across `en`, `id`, and `es`.

### Fixed
- **Bright Textured Offline Vector Map (`offline-world-data.ts`, `offline-vector-layer.ts`, `OsmMapCanvas.svelte`, `src/app.css`):** Improved offline vector atlas legibility and texture in both Light and Dark themes strictly through Canvas 2D fills (never CSS `filter` on Leaflet panes), and synced automatic offline fallback state back to `/map`.
- **Memo Detail & Archived Display Parity (`AppShell.svelte`, `src/routes/memo/[uid]/+page.svelte`, `src/routes/archived/+page.svelte`):** Extended `supportsFullWidth` to cover `/`, `/explore`, `/memo/[uid]`, and `/archived`, and mounted `<TimelineDisplayMenu />` across all 4 routes.

### Changed
- **Theme-Accented Segmented Controls (`src/app.css`, `MemoEditor.svelte`):** Styled `.xm-segment-btn-active` with `var(--xm-accent-btn)` and `#ffffff` (`h-9 rounded-xl`) for visual parity with `Save Memo` across Light and Dark themes.
- **Android Cold-Start & Startup IPC Optimization (`XmemosEarlyStartupProvider.kt`, `XmemosStartupOptimizer.kt`, `build.gradle.kts`, `src-tauri/build.rs`, `src-tauri/src/store/db/mod.rs`, `theme.svelte.ts`, `+layout.svelte`, `+page.svelte`):** Split media-root/prefs prewarm from `WebViewCompat.startUpWebView`, removed `offscreenPreRaster = true`, added `androidx.profileinstaller:profileinstaller` and 16 KB ELF alignment linker flags, tightened `xmemos_local.db` PRAGMAs, deduplicated `themeState.syncForAccount()` and `setWindowThemeBg()`, shortened `#xm-boot-shell` dismiss fade to `60ms`/`70ms`, and pushed idle route/editor preloads to `3000ms`.
- Bumped version from `1.0.15` to `1.0.16` (`versionCode = 1000016`).

## [1.0.15] - 2026-12-30

### Fixed
- **Preview Card Overflow & Location Picker Overlap (`MemoEditor.svelte`, `MemoLocationPicker.svelte`):** Added `shrink-0 overflow-x-hidden` to `#memo-editor-preview-panel` to prevent vertical clipping and text bleed in Preview mode, switched the write column to non-collapsing `shrink-0` layout when `locationPickerOpened` is true (with `shrink-0` on the status footer and picker), and routed all picker-open triggers through a shared helper that blurs `textareaEl` and skips refocusing while the picker is open.
- **Konsta UI iOS v5 Surface/Hairline Tokens & WCAG 2.2 AA Contrast (`src/app.css`, `MemoLocationPicker.svelte`, `FullMonthCalendar.svelte`, `settings/system/+page.svelte`, `AppShell.svelte`, `src/routes/map/+page.svelte`):** Defined `--xm-surface`, `--xm-surface-elevated`, `--xm-border`, and `--xm-glass-hairline` in `:root` and `.dark` (eliminating stark white fallback borders and transparent dropdowns), tuned dark indigo and light orange `--xm-accent-soft` pairs to pass WCAG 2.2 AA, and migrated filled accent buttons from `bg-[var(--xm-accent)]` to `bg-[var(--xm-accent-btn)]`.
- **Offline/Online Map Layer Isolation, Mobile Seam & Geocode Dedup (`OsmMapCanvas.svelte`, `LocationPreviewPopover.svelte`, `osm-tiles.ts`, `offline-vector-layer.ts`, `geocode.ts`, `src/app.css`):** Enforced atomic mutual exclusion between `offlineVectorLayer` and `tileLayer` with `noWrap: true`, `maxBounds`, cache-miss `onOnlineUnavailable()` circuit breaker, and `online` recovery; eliminated mobile horizontal white seams with `zoomSnap: 1`, higher-specificity ocean container backgrounds, `outline: 1px solid transparent` on `.leaflet-tile`, and compositor-safe `.xm-osm-dark .xm-osm-online-tiles` opacity (zero CSS `filter` on 3D-transformed tile panes); prevented camera jumps on `placeholder`-only updates, fixed desktop attribution truncation, and added `lang`-scoped `cacheKey`, `searchInFlightRequests`, waiter-refcount abort sharing, and `1050ms` Nominatim spacing.

### Added
- **Dual-Layer Idempotent Android Back State Machine (`src/lib/state/back-stack.svelte.ts`, `src/lib/state/back-stack.test.ts`, `XmemosStoragePlugin.kt`, `MemoEditor.svelte`, `AppShell.svelte`, `+layout.svelte`, `LocationPreviewPopover.svelte`):** Added a LIFO priority `backStack` (`180ms` destructive-close anti-bounce) wired to native Android `OnBackPressedCallback` with `WeakReference<WebView>` and a `500ms` failsafe reset on `backEvalInFlight`, preventing rapid multi-tap Back route pops, stale transitions, and draft loss while creating or editing memos.

### Changed
- **Android Cold-Start & Bundle Optimization (`XmemosStartupOptimizer.kt`, `XmemosEarlyStartupProvider.kt`, `XmemosStoragePlugin.kt`, `state.rs`, `commands/auth.rs`, `commands/system.rs`, `+layout.svelte`, `+page.svelte`, `AppShell.svelte`, `theme.svelte.ts`, `auth.svelte.ts`, `vite.config.ts`, `android-release.yml`):** Persisted `theme_dark` for `XmemosStartupOptimizer` and aligned `xm_splash_bg` to `#F2F2F7`, deduplicated `XmemosEarlyStartupProvider` media root prewarm with a single executor and `CompletableFuture`, deferred non-essential startup dirs and `thumbs`/`temp` scanning by `1200ms`, merged `auth_get_status` DB locks, faded `#xm-boot-shell` inside `requestAnimationFrame`, deduplicated `system_set_window_theme_bg` IPC, moved `checkBiometricStatus()` non-blocking with `hasLock` in `AUTH_SNAPSHOT_KEY`, deferred preloads to `requestIdleCallback` (`2500ms+`), and added Vite 8 Rolldown `codeSplitting.groups`.
- Bumped version from `1.0.14` to `1.0.15` (`versionCode = 1000015`).

## [1.0.14] - 2026-12-30

### Added
- **Automated Documentation Version Sync & Drift Detection (`scripts/sync-version.ts`, `scripts/sync-version.test.ts`):** Extended version synchronization to update the `README.md` Shields.io version badge and detect stale hardcoded Xmemos release versions in evergreen `.md` files, backed by Vitest unit tests.

### Changed
- **FlatPark Guide Rewrite (`docs/FLATPARK.md`):** Rewrote `docs/FLATPARK.md` into a 10-section guide grounded in official FlatPark, Flatpak, and Tauri v2 specifications with clear role separation and version-agnostic placeholders.
- **Repository-Wide Documentation Cleanup (`docs/FDROID.md`, `docs/REPRODUCIBLE_BUILDS.md`, `docs/DEVELOPMENT.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_COMPATIBILITY.md`, `CONTRIBUTING.md`, `SECURITY.md`, `README.md`, `AGENTS.md`, `docs/ai/*`):** Standardized evergreen docs on `<VERSION>` / `v<VERSION>` placeholders, removed em dashes and hype wording, deduplicated repeated `AGENTS.md` invariants, added permanent anti-version-drift guardrails, and updated the Release SOP in `docs/ai/TASK_PLAYBOOK.md`.
- Bumped version from `1.0.13` to `1.0.14`.

## [1.0.13] - 2026-12-30

### Fixed
- **1:1 Write vs. Preview Markdown Parity (`src/lib/utils/markdown.ts`, `src/app.css`, `MemoContent.svelte`, `MemoEditor.svelte`):** Added fence-safe and `$$` math-block-safe render-only whitespace preservation (`preserveRenderWhitespace`), `renderer.space` `.xm-blank-line` spacers for multiple blank lines, nested-list-safe `renderer.listitem` newline trimming, scoped `white-space: break-spaces` on leaf prose elements only (keeping structural containers `white-space: normal`), and unified `--xm-prose-size-mobile` (`16px`), `--xm-prose-size-desktop` (`15px`), `--xm-prose-lh` (`1.6`), and `--xm-tab-size` (`4`) tokens without mutating stored `memo.content`.
- **File Attachment Picker Double-Open Bug (`src/lib/utils/attachment-picker.ts`, `MemoEditor.svelte`, `XmemosStoragePlugin.kt`):** Separated native Tauri picker outcomes and errors from web `<input type="file">` fallback so cancelling or encountering a plugin error in Tauri never opens a second file manager, and added frontend `pickingAttachment` and Kotlin `AtomicBoolean` `isPickingDocument` in-flight guards.

### Added & Improved
- **Map UI/UX Overhaul & Data-Saving Engine (`MemoLocationPicker.svelte`, `OsmMapCanvas.svelte`, `LocationPreviewPopover.svelte`, `MemoLocationPreview.svelte`, `src/routes/map/+page.svelte`, `osm-tiles.ts`, `offline-vector-layer.ts`, `geocode.ts`, `en.ts`, `id.ts`, `es.ts`):** Extracted a dedicated accessible `MemoLocationPicker` with debounced place search, GPS locate, inline coordinate validation, and `Escape` hierarchy; upgraded mobile map controls to `>= 44×44px` and mobile inputs to `16px`; added a bounded 400-tile Cache API LRU with `AbortController` cancellation, `updateWhenIdle` / `keepBuffer: 1`, offline vector bbox culling, and a persistent Data-Saver (offline vector) toggle on `/map` with 12 new `en`/`id`/`es` i18n keys.

### Changed
- Bumped version from `1.0.12` to `1.0.13` (`versionCode = 1000013`).

## [1.0.12] - 2026-12-30

### Fixed
- **Android Biometric Toggle & Orphaned Lock Auto-Heal (`src-tauri/src/service/auth.rs`, `src/lib/state/auth-lock.ts`, `src/lib/state/auth.svelte.ts`, `PinLockOverlay.svelte`, `settings/account/+page.svelte`):** Gated app lock and biometric unlock on `hasPin && biometricAvailable`, auto-healed orphaned `biometric_enabled = 1` rows in `get_user_lock_config()` without clearing `require_unlock_on_switch`, added pure unit-tested lock helpers, and persisted Account Settings lock `<Toggle>` changes immediately on `onchange` with optimistic rollback.
- **WCAG 2.2 Focus Outlines & Dark-Mode Segmented Controls (`src/app.css`, `MemoEditor.svelte`, `TimelineDisplayPopover.svelte`):** Moved global `:focus-visible` into `@layer base` using `--xm-focus-ring-subtle` (`#64748b`, WCAG 1.4.11 >= 3:1) with Konsta UI focus guards, switched `.xm-editor-textarea` to a borderless padded mobile surface and single hairline focus border on desktop (eliminating the red mobile box and desktop double outline), and introduced `.xm-segment-track` / `.xm-segment-btn-active` dark/light contrast tokens.

### Added & Improved
- **10,000+ Line Editor Performance (`MemoEditor.svelte`, `src/lib/utils/markdown-editor.ts`, `src/lib/utils/markdown.ts`):** Bounded `activeTagPrefix` to a 128-char backward scan, capped `detectActiveFormats()` (`<=2048` selection / `<=4096` line), added a `4 MB` byte budget to `EditorHistory`, debounced `previewContent` and draft autosave adaptively, coalesced `syncSelection()` via `requestAnimationFrame`, and skipped `renderCache` for documents `>60,000` chars.
- **Resizable Desktop MemoEditor Window (`src/lib/utils/editor-window.ts`, `MemoEditor.svelte`, `en.ts`, `id.ts`, `es.ts`):** Added larger `md:fixed` desktop window positioning `{x, y, width, height, maximized}` with 8 pointer-captured resize handles, header Maximize/Restore button and double-click toggle (WCAG 2.5.7), keyboard-accessible resize grip (WCAG 2.1.1), `localStorage` persistence (`xmemos.editorWindow.v1`), and full `en`/`id`/`es` i18n parity.
- **Android Cold-Start Bundle & Native Startup Diet (`AppShell.svelte`, `+page.svelte`, `code-highlight.ts`, `MemoContent.svelte`, `.github/workflows/android-release.yml`, `consumer-rules.pro`, `XmemosStartupOptimizer.kt`):** Lazy-loaded `MemoEditor`, `AccountSwitcherSheet`, `DesktopWindowControls`, `ActivityHeatmap`/`TagTree`, and PrismJS 28 grammars (keeping `highlightGenericComments` sync fallback), configured `xm_splash_bg` XML splash colors, synced narrowed ProGuard rules across CI and `consumer-rules.pro`, and removed duplicate Kotlin `thumbs` LRU scanning in favor of Rust startup maintenance.

### Changed
- Bumped version from `1.0.11` to `1.0.12` (`versionCode = 1000012`).

## [1.0.11] - 2026-12-30

### Added & Improved
- **Native `.deb` Release Export & FlatPark Publishing Prep (`.github/workflows/linux-release.yml`, `.github/workflows/release.yml`, `docs/FLATPARK.md`):** Exported `Xmemos-v{ver}-linux-{x86_64,aarch64}.deb` from `build-flatpak` with `pipefail`-safe `dpkg-deb` binary verification, split artifact uploads, automatic `SHA256SUMS.txt` + SLSA attestation + release-notes coverage, a ready-to-enable commented `publish-flatpark` job (`flatpark/publish-action@v1`), and a complete FlatPark publishing guide.
- **Debian Bundle Metadata Polish (`src-tauri/tauri.conf.json`):** Set `section: "utils"` and wired `org.xmemos.app.{svg,png}` icons for clean native Debian/Ubuntu/Devuan desktop integration.

### Fixed
- **Upstream Repository URL Alignment (`packaging/flatpak/org.xmemos.app.metainfo.xml`, `scripts/sync-version.ts`):** Updated upstream repository URLs from `xmemos/xmemos` to `gnurendang/xmemos`.
- **README Badges & Documentation Links (`README.md`):** Updated the version badge to `1.0.11`, added `.deb` to the GNU/Linux badge and Release Packages table, and linked `docs/FLATPARK.md` in the documentation index.

### Changed
- Bumped version from `1.0.10` to `1.0.11` (`versionCode = 1000011`).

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
- **CodeQL - `rust/hard-coded-cryptographic-value` (#27–#33)**: Replaced hardcoded test passwords and PINs in `src-tauri/tests/compatibility_tests.rs` and `src-tauri/src/service/auth.rs` with runtime UUID-derived test values (zero new crates, zero alert suppressions).
- **CodeQL - `js/bad-tag-filter` (#22)**: Replaced regex HTML tag splitting in `highlightHtmlMatches` (`src/lib/utils/markdown.ts`) with DOM `<template>` parsing and `TreeWalker` text-node traversal skipping `svg`, `math`, `script`, `style`, and `mark`.
- **CodeQL - `js/clear-text-storage-of-sensitive-data` (#21)**: Removed `requirePasswordAfterSignOut` from the `AuthSnapshot` persisted to `localStorage` in `src/lib/state/auth.svelte.ts`.
- **CodeQL - `js/file-system-race` (#25, #26 + 3 additional sites)**: Eliminated all TOCTOU `existsSync` + `readFileSync`/`writeFileSync` sequences in `scripts/sync-version.ts` using `ENOENT`-aware reads and atomic temp-file renames.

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
