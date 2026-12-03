# 1:1 Official Memos SQLite Database Compatibility

Xmemos guarantees **1:1 schema, binary, and round-trip compatibility** with Official FOSS Memos (`memos_prod.db`).

## Table Parity Matrix (`memos_prod.db`)

| Table | Parity | Notes |
| :--- | :--- | :--- |
| `migration_history` | Exact | Tracks compatible schema version (`0.24.0`). |
| `system_setting` | Exact | Stores `disallow-user-registration`, `max-upload-size-mb`, and workspace settings. |
| `user` | Exact | Roles `HOST`/`ADMIN`/`USER`; `bcrypt` (`$2a$`/`$2b$`, cost 10) password hashes. |
| `user_setting` | Exact | Per-user key/value settings. |
| `memo` | Exact | `visibility` (`PRIVATE`/`PROTECTED`/`PUBLIC`), `pinned`, JSON `payload` (`tags`, `property`, `location`). |
| `memo_relation` | Exact | `COMMENT` and `REFERENCE` relationships. |
| `resource` | Exact | Supports `storage_type = 'LOCAL'` (`assets/YYYY/MM/...`) and legacy `blob` attachments. |
| `activity` | Exact | Activity log preserved across round-trips. |
| `inbox` | Exact | Multi-user local comment and reaction notifications. |
| `webhook` | Preserved | Retained intact when importing/exporting from a Memos server. |
| `reaction` | Exact | Emoji reactions keyed by `memos/<uid>`. |
| `idp` | Preserved | Identity provider rows preserved untouched during round-trips. |

> Device-only features (`local_session`, `user_lock`, `memo_draft`, `local_pref`, `backup_history`, `sticky_window_session`, and `memo_fts`) live exclusively in `xmemos_local.db` and are never exported into `memos_prod.db`.

## Dual-Mode Backup & Migration

- **Mode 1 — Database-Only (`.db`):** Runs `PRAGMA wal_checkpoint(TRUNCATE)`, `VACUUM INTO`, `PRAGMA journal_mode = DELETE`, and `PRAGMA integrity_check`. Rename to `memos_prod.db` and place in an official Memos `--data` directory to boot directly.
- **Mode 2 — Full Bundle (`.xmemos`):** Standard ZIP archive containing `memos_prod.db`, `assets/` (matching `resource.reference`), and SHA-256 `manifest.json`.
- **Importing From Official Memos:** Stop your Memos server (or `VACUUM INTO`), open **Settings → Storage & Backup → Import**, review counts and SHA-256 verification, and confirm **Replace & Restore**. Use **Externalize** in Storage Settings if legacy BLOB attachments need extraction to `assets/`.

## Backup Scope & RBAC

- **All Users (`ALL_USERS`):** Restricted to `HOST` and `ADMIN`. Exports the full workspace database and all `assets/`.
- **Active User Only (`ACTIVE_USER`):** Available to all authenticated accounts (sole scope for `USER`). Produces a standalone 1:1 `memos_prod.db` pruned to the active user (promoted to `HOST` for direct Official Memos boot) and only that user's referenced media.
- **Atomic Restore:** Restricted to `HOST`/`ADMIN` once a workspace is initialized.
