# LOCKIN Backup Format

This document is the **authoritative specification** of the LOCKIN backup
file format and internal backup/sync architecture. It exists so that:

1. Future versions of LOCKIN can read backups made by older versions.
2. Older versions can read backups made by newer versions (as much as is
   possible without code changes).
3. Anyone inspecting a `.zip` knows exactly what every file means and
   how the merge works.
4. Future AI contributors or developers can understand the *why* of every
   design decision and continue development correctly.

If you are adding a new column, table, localStorage key, or zip entry,
**read this first** — there is a forward-compatibility policy at the end.

---

## 0. Architecture & Lock-Safety Design (READ THIS FIRST)

### The Core Problem

LOCKIN uses SQLite with WAL (Write-Ahead Logging) mode. The Rust tracker
thread holds a permanently-open `Arc<SqlitePool>` and writes to it every
second (heartbeats) and every 30s (checkpoints). This creates a strict
constraint:

> **Any backup or sync operation MUST NOT open a second connection to the
> live `lockin.db`.** Doing so causes one of these runtime errors:
> - `"pool timed out while waiting for an open connection"` (sqlx default pool = 1)
> - `"database is locked"` (SQLite write contention, code 5)

### How Backup Works (VACUUM INTO via shared pool)

1. The `create_backup` / `create_backup_to` Tauri commands receive the
   **shared pool** (`State<'_, Arc<sqlx::SqlitePool>>`) as a parameter.
2. They call `write_backup_zip(app, path, local_storage, &pool)`.
3. `write_backup_zip` issues `VACUUM INTO '/path/to/lockin_snapshot.db'`
   via the **same pool connection** the tracker is using.
   - `VACUUM INTO` is the only safe, consistent way to snapshot a WAL-mode
     SQLite database without closing the pool. It checkpoints the WAL,
     compacts the file, and writes an atomic copy in one operation.
   - The snapshot file is a temporary artefact deleted after the zip is built.
4. The zip is assembled (snapshot DB + audio + manifest + localStorage JSON).
5. The snapshot temp file is deleted.

**DO NOT** open a separate read-only pool to the live DB for backup.
**DO NOT** use `block_on` in an async context for DB operations.

### How Sync Works (shared pool for live writes, temp pool for backup reads)

1. The `sync_backup` command receives the **shared pool** as a parameter.
2. The chosen `.zip` is extracted to a temp dir. The `lockin.db` inside
   is opened via a **short-lived read-only pool** (`max_connections(1)`).
   This is safe because the backup DB is a separate file, not the live DB.
3. All merge operations (`INSERT INTO live_db ... SELECT FROM backup_db`)
   use the **shared pool** for writes (inside a single transaction).
4. The read-only source pool is closed. The shared pool is NOT closed.
5. The temp dir is cleaned up.

**DO NOT** open a second pool to the live `lockin.db` during sync.
**DO NOT** call `live_pool.close()` — it's the shared tracker pool.

### Frontend Behaviour During Sync

The frontend (`src/routes/settings/+page.svelte`) simply calls
`invoke("sync_backup", { zipPath })`. It does NOT need to:
- Close its own JS database connection (`closeDb()`).
- Wait for a reconnect (`getAllAppTotals()`).

The frontend's JS pool (`@tauri-apps/plugin-sql`) and the Rust tracker's
pool are separate pools pointing at the same file, but since `sync_backup`
uses the *Rust* shared pool for writes, the JS pool never interferes.

---

## 1. File format

A backup is a **standard `.zip` archive** containing a flat list of files:

```
lockin_backup_YYYYMMDD_HHMMSS.zip
├── manifest.txt             (always present)
├── lockin.db                (always present; SQLite 3 WAL snapshot via VACUUM INTO)
├── localstorage.json        (optional, present in v2+ manual backups)
└── alert_audio/             (optional directory)
    └── lockin_audio.<ext>   (the alert sound bundled with the app)
```

The file order inside the zip is not significant. There are no directory
hierarchies apart from `alert_audio/`. Filenames are case-sensitive.

---

## 2. `manifest.txt`

Plain text, one `key: value` per line, plus a magic header line. Always
ASCII. Lines are separated by `\n`.

### v2 (current, written by LOCKIN 0.4.0+)

```
lockin_backup_manifest_v2
schema_version: 2
app_version: 0.4.0-0
created_at: 2026-06-04T10:35:54.123456+05:30
app_data_dir: C:\Users\epicn\AppData\Roaming\com.epicn.lockin
localstorage_included: yes
```

| Field | Required | Description |
|---|---|---|
| header (`lockin_backup_manifest_v<N>`) | yes | Magic + format version. `sync_backup` uses this to detect v1 backups. |
| `schema_version` | yes (v2+) | Integer. See §6. |
| `app_version` | yes (v2+) | The LOCKIN version that wrote the backup (from `Cargo.toml`). Diagnostic only. |
| `created_at` | yes | ISO 8601 / RFC 3339 timestamp with timezone. |
| `app_data_dir` | yes | The original machine's app-data path. Diagnostic only — never used by merge logic. |
| `localstorage_included` | yes (v2+) | `yes` if `localstorage.json` is in the zip, `no` otherwise. |

### v1 (legacy, written by LOCKIN ≤ 0.3.x)

```
lockin_backup_manifest_v1
created_at: 2026-06-04T10:35:54.123456+05:30
app_data_dir: C:\Users\epicn\AppData\Roaming\com.epicn.lockin
```

`sync_backup` reads v1 backups by **defaulting to schema_version=1** and
treating the missing `localstorage.json` as "no local data in this backup"
(empty tasks/locks/settings). Everything else works identically.

---

## 3. `lockin.db`

A standard SQLite 3 file created via `VACUUM INTO` from the live database.
This guarantees:
- No WAL journal attached (the snapshot is a fully checkpointed, standalone DB).
- No partial writes (VACUUM INTO is atomic).
- Readable without the original process being active.

### Migrations

| version | description | adds |
|---|---|---|
| 1 | create activity tables | `activity_log`, `app_categories` |
| 2 | add session tracking | `activity_sessions` |
| 3 | add per-day and all-time app usage aggregates | `app_daily_usage`, `app_total_usage`, indexes |
| 4 | add app display-name renames | `app_renames` |
| 5 | add app-split rules (Special Apps / virtual apps) | `app_split_rules` |
| 6 | add lock-in mirror + settings kv (Rust-side lock-in evaluator) | `lockin_locks`, `lockin_settings_kv` |

Forward compatibility: if a backup contains a table the current app
doesn't know about, `sync_backup` ignores it. If a backup is *missing* a
table the current app expects, `sync_backup` skips that table and reports
`tables_missing_in_zip`. No data is destroyed.

### Tables (as of v6)

#### `activity_log`
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| app_name | TEXT NOT NULL | |
| window_title | TEXT | may be NULL |
| start_time | DATETIME | defaults to `CURRENT_TIMESTAMP` |

One row per checkpoint (every 30s while on the same app). Bounded by the
2-day chunker.

#### `activity_sessions`
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| app_name | TEXT NOT NULL | |
| window_title | TEXT | |
| start_time | DATETIME | |
| end_time | DATETIME | NULL = current open session. Bumped on every checkpoint for crash-safety. |

One row per (app, title) switch. Bounded by the 2-day chunker.

#### `app_daily_usage`
| column | type | notes |
|---|---|---|
| app_name | TEXT NOT NULL | |
| date_str | TEXT NOT NULL | `YYYY-MM-DD` (local time) |
| total_seconds | INTEGER NOT NULL DEFAULT 0 | sum of time spent that day |
| category | TEXT NOT NULL DEFAULT 'neutral' | denormalized cache; **always JOIN `app_categories` at read time** for the current value |
| PRIMARY KEY | (app_name, date_str) | |

#### `app_total_usage`
| column | type | notes |
|---|---|---|
| app_name | TEXT PK | |
| total_seconds | INTEGER NOT NULL DEFAULT 0 | all-time sum |
| category | TEXT NOT NULL DEFAULT 'neutral' | denormalized cache; same JOIN rule as above |
| first_seen | TEXT | ISO 8601 of first activity |
| last_seen | TEXT | ISO 8601 of last activity (set on switch close, not heartbeat) |

#### `app_categories`
| column | type | notes |
|---|---|---|
| app_name | TEXT PK | |
| category | TEXT DEFAULT 'neutral' | one of: `productive`, `unproductive`, `neutral` |

#### `app_renames`
| column | type | notes |
|---|---|---|
| app_name | TEXT PK | the **original** app_name as reported by the OS |
| display_name | TEXT NOT NULL | the user-chosen display name |
| created_at | DATETIME | |
| updated_at | DATETIME | |

#### `app_split_rules` (v5)
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| source_app | TEXT NOT NULL | the **original** (pre-split) app_name |
| match_tag | TEXT NOT NULL | case-insensitive substring matched against the window title |
| virtual_app | TEXT NOT NULL | the virtualised name used in aggregates/live ticker |
| target_seconds | INTEGER DEFAULT 0 | optional daily target (minutes × 60) |
| created_at | DATETIME | |

#### `lockin_locks` (v6)
| column | type | notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| app_name | TEXT NOT NULL | |
| tag | TEXT NOT NULL | comma-separated substrings matched against the window title |
| created_at | DATETIME | |

Mirror of the frontend's `lockin_locks_v1` localStorage entry.

#### `lockin_settings_kv` (v6)
| column | type | notes |
|---|---|---|
| k | TEXT PK | e.g. `lockin_mode` |
| v | TEXT NOT NULL | value (`"1"` / `"0"`) |

### Adding a new table (for future versions)

1. Add a new `tauri_plugin_sql::Migration` with the next version number
   and `CREATE TABLE IF NOT EXISTS …` SQL.
2. Document it in this section, bumping §6's CURRENT_SCHEMA_VERSION.
3. Write the corresponding sync logic in `sync_backup`. If the table
   is missing in the source, **skip it** and bump `tables_missing_in_zip`.
4. Never delete or rename an existing table or column — only add.

---

## 4. `localstorage.json` (v2+)

A single JSON object whose keys are the localStorage keys LOCKIN writes
and whose values are the JSON-serialized values. Always UTF-8.

```json
{
  "lockin_tasks_v1": [
    { "id": 1, "title": "Buy milk", "category": "general", "done": false, "dateStr": "2026-06-10", "priority": "medium" }
  ],
  "lockin_locks_v1": [
    { "id": 1, "appName": "Brave Browser", "tag": "YouTube, Shorts", "createdAt": 1717490000000 }
  ],
  "lockin_settings": {
    "interval": 20,
    "lockinMessage": "LOCK IN.",
    "lockinAudio": "lockin_audio.mp3",
    "backupLocation": "C:\\Users\\epicn\\Backups"
  }
}
```

### Recognized keys

| key | source file | shape |
|---|---|---|
| `lockin_tasks_v1` | `src/lib/tasksStore.svelte.ts` | `Task[]` — see `Task` type |
| `lockin_locks_v1` | `src/lib/locksStore.svelte.ts` | `Lock[]` — see `Lock` type |
| `lockin_settings` | `src/lib/settingsStore.ts` | `Settings` object |

Unknown keys are **silently ignored** by both writer (`snapshotLocalStorage`)
and reader (`parseLocalStorageSnapshot`).

---

## 5. Merge rules (`sync_backup`)

When a user clicks **Sync From Backup**, the chosen zip is **merged** into
the live database. **Nothing is overwritten.** All operations run inside
a single SQLite transaction using the shared pool; a failure rolls back
the entire merge.

### `app_daily_usage`
- Key: `(app_name, date_str)`.
- `total_seconds`: **sum** of current and incoming.
- `category`: incoming wins if non-null, else current.

### `app_total_usage`
- Key: `app_name`.
- `total_seconds`: **sum** of current and incoming.
- `category`: incoming wins if non-null, else current.
- `first_seen`: `MIN(existing, incoming)` when both present.
- `last_seen`: `MAX(existing, incoming)` when both present.

### `app_categories`
- Key: `app_name`. **Incoming wins** (explicit category override).

### `app_renames`
- Key: `app_name`. **Incoming wins**.

### `activity_sessions`
- **Dedup by content** on `(app_name, start_time, end_time, window_title)`.
- Existing rows are loaded into a `HashSet`, incoming rows not in the set
  are inserted. Duplicates are skipped.

### `activity_log`
- **Dedup by content** keyed on `(app_name, start_time, window_title)`.

### `app_split_rules` (v5)
- **Dedup by content** on `(source_app, match_tag, virtual_app)`.
  Local rules win; new rules from the backup are inserted.

### `lockin_locks` (v6)
- **Dedup by content** on `(app_name, tag)`. Local wins.

### `lockin_settings_kv` (v6)
- Key: `k`. **Incoming wins**.

### `localstorage.json` tasks (`lockin_tasks_v1`)
- **Fingerprint**: `title.toLowerCase() | dateStr | parentId | notes.toLowerCase() | priority | JSON(repeat)`.
- Local wins; incoming skipped on match. Fresh `id` assigned on import.

### `localstorage.json` locks (`lockin_locks_v1`)
- **Fingerprint**: `appName.toLowerCase() | sorted(comma-joined tags)`.
- Local wins; incoming skipped on match. Fresh `id` assigned on import.

### `localstorage.json` settings (`lockin_settings`)
- **Not synced** (intentional). Settings are machine-local configuration.

---

## 6. Schema versioning policy

| | |
|---|---|
| `CURRENT_SCHEMA_VERSION` | **2** |
| `MINIMUM_READABLE_VERSION` | **1** |

The version is stored in `manifest.txt` and incremented **only** when the
zip layout changes. A new SQLite table or column does **not** bump the
schema version — the DB itself is self-describing via `sqlite_master`.

---

## 7. Rules for future development

1. **Never open a second pool to `lockin.db`**. Always use the shared
   `State<'_, Arc<sqlx::SqlitePool>>` for any live-DB writes.
2. **Never raw-copy `lockin.db`**. Always use `VACUUM INTO` via the shared
   pool.
3. **Never call `live_pool.close()`** in backup/sync commands — it is the
   shared tracker pool and must stay alive.
4. **Never remove** a file from the zip, a column from a table, or a
   localStorage key. Only **add**.
5. **New tables / columns** must be `NULL`-able or have a default value.
6. **New localStorage keys** must be uniquely named and versioned
   (`lockin_<feature>_v1`).
7. **New sync rules** must use `table_exists(&src_pool, "name").await`
   to skip cleanly on old backups, and bump `tables_missing_in_zip`.

---

## 8. Changelog

- **v2.1** (LOCKIN 4.3+, 2026-06-06)
  - **Architecture overhaul**: Backup and sync now use the shared
    `Arc<SqlitePool>` (the same pool the tracker thread uses) instead of
    opening independent connections to the live database.
  - **Backup**: `write_backup_zip` is now `async` and receives `&sqlx::SqlitePool`.
    It uses `VACUUM INTO` via the shared pool, eliminating all "database is
    locked" (code 5) and "pool timed out" errors during backup creation.
  - **Sync**: `sync_backup` receives `State<'_, Arc<sqlx::SqlitePool>>` and
    uses it directly for the merge transaction. It still opens a separate
    read-only pool for the *backup* DB (a different file — no contention).
  - **Frontend**: Removed the `closeDb()` / `getAllAppTotals()` workaround
    from `syncFromBackup()` — the Rust side is now fully lock-safe.
  - The zip format itself is unchanged (backward compatible with all v2 backups).

- **v2** (LOCKIN 0.4.0-0, 2026-06-04)
  - Schema v5 (`app_split_rules`) and v6 (`lockin_locks`, `lockin_settings_kv`) added.
  - Added `schema_version`, `app_version`, `localstorage_included` to manifest.
  - Added optional `localstorage.json` in the zip.

- **v1** (LOCKIN ≤ 0.3.x, 2026-05-… to 2026-06-03)
  - Initial format: `manifest.txt` + `lockin.db` + optional `alert_audio/`.
    No localStorage snapshot.
