# LOCKIN - Error & Fix Log

This file tracks technical errors encountered during development and provides their solutions to prevent recurrence.

---

## 1. Svelte Parsing Error: Unexpected Token
**Error:** `Unexpected token` at `+layout.svelte`.
**Cause:** Duplicate closing braces (`};` and `});`) were accidentally left after a code replacement, making the `onMount` block malformed.
**Fix:** Removed redundant closing blocks. Always ensure `onMount` or any lifecycle hook has exactly one matching set of braces.

## 2. Tailwind v4 @apply Errors
**Error:** `Cannot apply unknown utility class`.
**Cause:** Tailwind v4 is stricter with `@apply` inside Svelte `<style>` blocks, especially for utilities involving variables or custom opacities.
**Fix:** Refactor styles to use inline Tailwind classes in the HTML/Svelte markup instead of `@apply` in CSS. This is the recommended "v4-way" for better performance.

## 3. Rust Dependency Conflicts (SQLite)
**Error:** `package libsqlite3-sys links to the native library sqlite3, but it conflicts with a previous package`.
**Cause:** Both `rusqlite` (added manually) and `tauri-plugin-sql` (official plugin) were trying to link to `sqlite3`.
**Fix:** Removed `rusqlite`. Use `tauri-plugin-sql` for all database interactions as it is optimized for the Tauri environment.

## 4. Windows-rs Type Mismatches
**Error:** `expected raw pointer *mut c_void, found usize`.
**Cause:** Newer versions of `windows-rs` require explicit null checks (`.is_null()`) and `Option` wrappers for handles.
**Fix:** Updated `tracker.rs` to use `.is_null()` for window handles and `Some(handle)` when passing process handles to Windows API functions.

## 5. Svelte 5 Illegal Variable Name ($settings)
**Error:** `$settings is an illegal variable name`.
**Cause:** Svelte 5 throws this error if you use the `$` store subscription prefix on a variable that hasn't been imported as a store in the current scope. It misinterprets it as an attempt to reference a global.
**Fix:** Restore the missing `import { settings } from "$lib/settingsStore";` line in the script block.

## 6. Windows-rs PWSTR & Result Handling
**Error:** `expected PWSTR, found *mut u16` and `no method named as_bool found for Result`.
**Cause:** `QueryFullProcessImageNameW` in latest `windows-rs` returns a `Result` and requires the buffer to be wrapped in the `PWSTR` struct.
**Fix:** Wrap the buffer pointer with `PWSTR(buffer.as_mut_ptr())` and check success with `.is_ok()`.

## 7. Tauri v2 Plugin Permissions
**Error:** `sql.load not allowed. Permissions associated with this command: sql:allow-load, sql:default` in browser console.
**Cause:** Tauri v2 introduced a strict Capabilities system. Frontend JavaScript cannot access Rust commands or Plugins unless explicitly whitelisted in `src-tauri/capabilities/*.json`. Furthermore, some plugins (like SQL) require explicit "scopes" to define which files they can access.
**Fix:** Added scoped objects to the `permissions` array in `src-tauri/capabilities/default.json` that explicitly whitelist `sqlite:lockin.db` for the `load`, `execute`, and `select` commands.

