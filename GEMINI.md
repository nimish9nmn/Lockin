# LOCKIN - Developer Knowledge Base

This document compiles the essential rules, architectural guidelines, and "do's and don'ts" for working on the LOCKIN project to ensure stability, compatibility, and design consistency.

## 1. Frontend (Svelte 5 & Tailwind v4)

### How things work
*   **Runes over Stores**: The frontend uses Svelte 5 `$state` and `$derived` runes instead of traditional Svelte stores.
*   **Local Storage as Cache**: `localStorage` is used to mirror tasks, locks, and live settings so they survive a webview crash without a database round-trip. However, the SQLite database is the absolute source of truth. Re-creating the webview reads the SQLite mirror back into `localStorage`.
*   **Design System**: Follows a strict dark-canvas aesthetic based on the Raycast design system. Uses a pure-near-black canvas (`#07080a`), hairline 1px borders (`#242728`), and a single white CTA pill for primary actions. Typography uses Inter with `font-feature-settings: "calt", "kern", "liga", "ss03"` enabled site-wide.

### Do's and Don'ts
*   **DON'T** use `@apply` in CSS for Tailwind v4. **DO** use inline Tailwind classes in the HTML/Svelte markup for better performance and to avoid strict parser errors.
*   **DON'T** use the `$` store subscription prefix on variables that aren't imported as stores (e.g., `$settings` without `import { settings } ...`), as Svelte 5 will throw an illegal variable name error.
*   **DO** ensure lifecycle hooks like `onMount` have exactly one matching set of braces to prevent malformed block errors.
*   **DON'T** use drop shadows. **DO** build elevation using a surface-color ladder (canvas -> surface -> elevated -> card).


## 2. Backend (Rust, Tauri v2 & SQLite)

### How things work
*   **Tracker Thread**: A Rust single-process tokio runtime runs a tracker thread that uses the Windows API to poll the foreground window every second and flushes to SQLite every 30 seconds for crash-safety.
*   **Tray-Resident**: Closing the window destroys the webview (dropping GPU usage to 0%), but the Rust tracker keeps running in the system tray. The lock-in evaluator ticks every 3s in the background, enforcing rules even if the app is hidden.
*   **Strict Capabilities**: Tauri v2 requires explicit whitelisting in `src-tauri/capabilities/default.json`. 

### Do's and Don'ts
*   **DON'T** use the `rusqlite` crate. **DO** use `tauri-plugin-sql` exclusively for database interactions to avoid native library link conflicts (`libsqlite3-sys`).
*   **DO** use explicit null checks (`.is_null()`) and `Option` wrappers for window handles in `windows-rs`. Wrap buffer pointers with `PWSTR` and check success with `.is_ok()`.
*   **DO** whitelist explicit scopes (like `sqlite:lockin.db`) for `load`, `execute`, and `select` commands in Tauri capabilities; otherwise, the frontend cannot access Rust commands.
*   **DON'T** change the bundle ID (`com.epicn.lockin`) in `tauri.conf.json` across releases. This ID owns the persistent data path (`%APPDATA%\com.epicn.lockin\`) and changing it will orphan user data.

## 3. Database Schema & Backups

### How things work
*   **Data Location**: All user data (SQLite DB, audio file, backup zips) lives in `%APPDATA%\com.epicn.lockin\`.
*   **Sync Logic**: The `sync_backup` command merges data from a backup zip into the live DB without overwriting existing local tracking data (additive merge). `localstorage.json` is synced for tasks/locks (local wins) but settings are intentionally not synced.

### Do's and Don'ts
*   **DON'T** ever edit the SQLite schema in place. **DO** use `tauri_plugin_sql::Migration` to add new tables or columns.
*   **DON'T** delete or rename existing tables, columns, or localStorage keys. Only add new ones.
*   **DON'T** add new columns without a default value. Existing readers must be able to ignore them.
*   **DO** update `BACKUP.md` whenever the schema, localStorage keys, or zip layout changes. `BACKUP.md` is the authoritative spec for forward/backward compatibility.

## 4. Updates & Releases

### How things work
*   LOCKIN uses `tauri-plugin-updater` which queries a `latest.json` file on startup.
*   The MSI is built via `npm run tauri build`. The updater replaces the binary but leaves the user data folder completely untouched.

### Do's and Don'ts
*   **DON'T** use non-numeric pre-release identifiers (e.g., `-alpha` or `-beta`). **DO** use numeric suffixes (`-0`, `-1`) to prevent MSI WiX build failures (`0x8007000B`).
*   **DO** bump the version synchronously in three places for a release: `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`.
*   **DO** ensure the public key in `tauri.conf.json` matches the signing key used to generate `latest.json` with the Tauri signer.
