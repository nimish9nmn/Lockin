# LOCKIN

> Productivity tracker with lock-in mode. Clock-based, lightweight, runs in the background from the system tray. Built with Tauri 2 + Svelte 5.

LOCKIN tracks which app you're using every second of the day, records it to a local SQLite database, and uses per-app lock-in rules to block unproductive apps with a fullscreen overlay. It runs silently in the tray, recreates its window on demand, and survives crashes with at most 30 seconds of session loss.

---

## Table of contents

- [Stack](#stack)
- [Features](#features)
- [Install](#install)
- [Update system](#update-system)
- [Data — where it lives, how to back it up](#data--where-it-lives-how-to-back-it-up)
- [Clean uninstall](#clean-uninstall)
- [Cross-version compatibility](#cross-version-compatibility)
- [Build a release](#build-a-release)
- [Publish an update](#publish-an-update)
- [Architecture](#architecture)
- [Backup format spec](#backup-format-spec)
- [Troubleshooting](#troubleshooting)

---

## Stack

| Layer    | Tech                                                       |
|----------|------------------------------------------------------------|
| Shell    | Tauri 2.x (Rust, single-process)                           |
| UI       | SvelteKit 2.x + Svelte 5 (runes), Tailwind v4, ECharts     |
| Storage  | SQLite via `tauri-plugin-sql`, migrations at startup       |
| IPC      | Tauri commands + events (typed)                            |
| Plugins  | `opener`, `dialog`, `sql`, `notification`, `updater`, `process` |
| Bundler  | Tauri MSI (WiX) — Windows 10/11 x64                       |

## Features

- **Clock-based tracking** — every app switch is recorded with real `start_time` / `end_time`. No heartbeat counters, no drift. The in-progress session flushes every 30s so a crash loses at most 30s.
- **System tray + GPU tear-down** — closing the X button destroys the webview, the tracker keeps running, GPU drops to 0%. Reopen from the tray with a fresh webview in <100ms.
- **Special Apps (app splitting)** — rename a (process, window title pattern) pair into a virtual app for clean analytics. e.g. `Brave + youtube` → `YouTube`.
- **Lock-in mode** — fullscreen block overlay on unproductive apps (category) or window-title matches (custom rules). Rust-side evaluator runs every 3s while the window is in the tray, so the block auto-fires even if the user isn't looking.
- **In-tray auto-block** — when the window is hidden, the Rust tracker detects the block, recreates the window fullscreen, fires a Windows toast, and the frontend picks up the `lockin-blocked` event on mount.
- **Manual backup / sync** — bundles the SQLite DB, the audio file, and metadata into a single zip. Sync merges from a previous backup; nothing is overwritten, tracking time adds up.
- **Update channel** — built-in self-updater (`tauri-plugin-updater` + `tauri-plugin-process`).
- **Tray-resident focus timer** — adjustable HH:MM:SS Pomodoro with a HUD-styled clock face (ticks, status badge, total/elapsed readouts).

## Install

Download the latest `.msi` from the releases page and double-click. The MSI installs to `Program Files\LOCKIN` and creates the per-user data folder at `%APPDATA%\com.epicn.lockin\`.

No admin tools, no services, no auto-start on boot.

## Update system

LOCKIN uses [`tauri-plugin-updater`](https://v2.tauri.app/plugin/updater/) for self-update. The flow is:

1. App boots. The Settings → **Updates** panel exposes a **Check for Updates** button.
2. The app GETs the manifest URL configured in `src-tauri/tauri.conf.json`:
   ```json
   "plugins": {
     "updater": {
       "active": true,
       "endpoints": ["https://github.com/OWNER/REPO/releases/latest/download/latest.json"],
       "pubkey": "<hex public key from `tauri signer sign`>"
     }
   }
   ```
3. The manifest returns the latest version + download URL. If newer than the running build, the UI shows release notes + a **Download and Install** button.
4. `downloadAndInstall` streams the new MSI to a temp dir, then on the next `relaunch` the OS swaps to the new binary.
5. The app data directory is **never touched** by the updater — all DB rows, locks, tasks, settings, and the audio file survive every update.

### Generate signing keys (one-time)

```bash
# Private key (KEEP SECRET, used to sign every release)
npx @tauri-apps/cli signer generate --password <pwd>

# Public key goes into tauri.conf.json (the `pubkey` field)
# Public key is also embedded in latest.json next to each release
```

The public key is committed to the repo. The private key should be in CI secrets.

## Data — where it lives, how to back it up

Everything LOCKIN stores lives in **one** place, per Windows user:

```
%APPDATA%\com.epicn.lockin\
  ├── lockin.db               ← SQLite: tracking, sessions, daily totals,
  │                            categories, renames, split rules, lock-in
  │                            rules, lock-in settings
  ├── backups\                 ← auto-created by Create Backup if no
  │                            custom folder is set
  └── lockin_audio.<ext>      ← the uploaded lock-in audio (any format
                               supported by the OS)
```

This path is owned by the **bundle identifier** (`com.epicn.lockin`), not by the version number. As long as the bundle ID stays the same across releases, every version of LOCKIN reads and writes the same data.

### What is **not** in that folder

The frontend mirrors the user's tasks, locks, and live settings in `localStorage` so they survive a webview crash without a DB round-trip. The Rust tracker is fed from the SQLite mirror, not from `localStorage`. So `localStorage` is a **cache** — the SQLite DB is the source of truth. Re-creating the webview reads the SQLite mirror back into `localStorage` and the app continues.

### Backup

Settings → **Backup & Data → Create Backup Now** produces a single zip like `lockin-backup-2026-06-05.zip` containing:

- `manifest.json` — schema version, app version, timestamp
- `lockin.db` — full SQLite file
- `lockin_audio.<ext>` — the audio file (if any)
- `localstorage.json` — a snapshot of the three localStorage keys

See [BACKUP.md](BACKUP.md) for the full spec (migrations, sync rules, format changes).

### Sync from backup

Settings → **Backup & Data → Sync From Backup** picks a zip, runs migrations if needed, and merges:
- Tracking time: **adds** (never overwrites)
- App renames: **zip wins** (rename is a global identity)
- Categories: **zip wins** (categorisation is a global identity)
- Tasks / locks / split rules: **local wins** (additive — duplicates by fingerprint are skipped)
- Lock-in mode + locks: **zip-wins for `lockin_settings_kv`, local-wins for `lockin_locks`**

After merge, the Settings page re-pushes `replace_lockin_locks` + `set_lockin_mode_kv` so the Rust in-tray evaluator mirrors the frontend.

## Clean uninstall

The standard MSI uninstall removes the **program files** but **preserves the app data directory** — your settings, tracking history, and audio survive.

For a guided uninstall that asks "keep data or remove everything", use Settings → **Clean Uninstall**. Two paths:

### Path A — Keep my data (recommended)

1. Click **Backup & Open Apps & Features**
2. LOCKIN runs the same Create Backup flow → produces a fresh zip in your chosen location
3. Windows Settings → **Apps** opens (`ms-settings:appsfeatures`)
4. Click **Uninstall** there. The OS removes the program files; your app data stays in `%APPDATA%\com.epicn.lockin\`.
5. Install a future build → it picks up the existing data automatically.

### Path B — Remove everything (fresh start)

1. Click **Reset & Open Apps & Features** (requires a second click within 5s to confirm — protects against a stray click)
2. LOCKIN wipes `%APPDATA%\com.epicn.lockin\` recursively
3. Windows Settings → **Apps** opens
4. Click **Uninstall** there. The OS removes the program files. Nothing is left behind.
5. The next install starts as a clean install.

> **Implementation note:** we don't intercept the MSI uninstaller to prompt inline (that would require a custom WiX uninstaller binary). The in-app flow gets you the same outcome with a friendlier UI.

## Cross-version compatibility

LOCKIN guarantees compatibility across all `1.x` builds. The contract is:

| Rule                                | How                                                                                       |
|-------------------------------------|-------------------------------------------------------------------------------------------|
| Same bundle ID                      | `com.epicn.lockin` in `tauri.conf.json`. Do **not** change this between releases.         |
| Data path                           | `%APPDATA%\com.epicn.lockin\`. Stable across the bundle ID.                               |
| DB migrations                       | Run on `lockin.db` open; idempotent. New migrations can be added freely; never break old. |
| Backup format                       | Versioned via `manifest.json` + a `migrations` table. Forward + backward compatible.      |
| Frontend mirror → Rust mirror       | `localStorage` mirrors into `lockin_settings_kv` + `lockin_locks` so the in-tray Rust evaluator is always in sync. |
| `BACKUP.md`                         | Authoritative spec. Any schema change MUST be documented there.                          |

If you have multiple LOCKIN installs (e.g. a dev build with a different bundle ID + a release build with `com.epicn.lockin`), each one has its own data folder. That's intentional and isolated.

## Build a release

Prerequisites: Rust stable, Node 20+, Visual Studio Build Tools 2022 (with "Desktop development with C++"), WebView2 runtime (preinstalled on Windows 11).

```bash
# Install JS deps
npm install

# (optional) generate a signing keypair if you haven't already
npx @tauri-apps/cli signer generate --password <pwd>
# → paste the PUBLIC key into src-tauri/tauri.conf.json under plugins.updater.pubkey

# Run in dev (hot-reload)
npm run tauri dev

# Build a release MSI + NSIS
npm run tauri build
```

The MSI lands at:

```
src-tauri\target\release\bundle\msi\LOCKIN_1.2.0-0_x64_en-US.msi
```

The NSIS installer at:

```
src-tauri\target\release\bundle\nsis\LOCKIN_1.2.0-0_x64-setup.exe
```

Bump the version in **all three** of these places (search for `0.4.0-0` or the current version):

- `package.json` → `"version"`
- `src-tauri/Cargo.toml` → `version`
- `src-tauri/tauri.conf.json` → `version`

> The MSI bundler requires the pre-release identifier to be **numeric** (`-0`, `-1`, etc.), not `-alpha`/`-beta`. Non-numeric suffixes break the MSI build.

## Publish an update

Once you've built the new MSI and have the signing key set up, host `latest.json` and the MSI on a public endpoint (GitHub Releases is the most common pattern).

### 1. Build the release MSI

```bash
npm run tauri build
```

### 2. Sign and generate `latest.json`

`tauri-plugin-updater` ships with a CLI signer:

```bash
# Outputs latest.json next to the MSI; embed the public key for clients
npx @tauri-apps/cli signer sign \
  --private-key <path to private.key or env:TAURI_SIGNING_PRIVATE_KEY> \
  --password "<pwd>" \
  src-tauri/target/release/bundle/msi/LOCKIN_<NEW_VERSION>_x64_en-US.msi
```

The output is `latest.json` shaped like:

```json
{
  "version": "1.3.0-0",
  "pub_date": "2026-07-01T12:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<base64 signature>",
      "url": "https://github.com/OWNER/REPO/releases/download/v1.3.0-0/LOCKIN_1.3.0-0_x64_en-US.msi"
    }
  }
}
```

### 3. Upload both files to a release

If using GitHub Releases: create a tag `v1.3.0-0`, upload the MSI as a release asset, and upload `latest.json` to the same tag (or `releases/latest/download/`).

### 4. Users get the update

The next time a user opens Settings → **Updates** and clicks **Check for Updates**, the app:

1. GETs `latest.json` from the endpoint configured in `tauri.conf.json`
2. Verifies the signature against the embedded public key
3. If `version > 1.2.0-0`, shows release notes + a **Download and Install** button
4. Streams the MSI to a temp dir
5. On **Restart Now**, exits the running process and the new MSI is applied

User data is untouched at every step.

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│  Svelte 5 frontend  (SvelteKit + Tailwind v4)                │
│  ─────────────────────────────────────────                   │
│  • $state + $derived runes, no Svelte stores                 │
│  • localStorage mirrors for tasks / locks / settings         │
│  • 3s tick + window-switch → evaluateLockin()                │
│  • GPU paused when document.hidden                           │
└──────────────────────────────────────────────────────────────┘
                            ↕ tauri commands + events
┌──────────────────────────────────────────────────────────────┐
│  Rust backend  (single process, tokio runtime)               │
│  ─────────────────────────────────────────                   │
│  • Tracker thread — Windows API for foreground window,      │
│    1s iteration, 30s checkpoint flush                        │
│  • Lock-in Rust evaluator — 3s tick when window is in tray   │
│  • 6 migrations on `lockin.db` open                         │
│  • tray-icon plugin (Show / Exit)                            │
│  • close-to-tray destroys webview, keeps tracker alive       │
│  • `show_or_create_main_window` rebuilds webview on demand   │
│  • `force_main_window_fullscreen` for lock-in auto-block     │
└──────────────────────────────────────────────────────────────┘
                            ↕ sqlx + SQLite
                  %APPDATA%\com.epicn.lockin\lockin.db
```

See `BACKUP.md` for the DB schema + migrations table.

## Backup format spec

See [BACKUP.md](BACKUP.md). It is the **authoritative** spec for:

- The `manifest.json` schema inside every backup zip
- The `migrations` array (forward + backward compat policy)
- Per-table sync rules (local-wins vs zip-wins)
- `localstorage.json` snapshot keys
- Changelog for every released backup format version

Any change to the backup format must be documented in `BACKUP.md` before it's released.

## Troubleshooting

### "Update check failed: ..."

- The endpoint in `tauri.conf.json` doesn't resolve. Check the URL.
- The public key in `tauri.conf.json` doesn't match the one in `latest.json`. Regenerate with `tauri signer sign`.
- CORS / TLS. GitHub Releases work out of the box; other hosts need to serve `latest.json` over HTTPS with the right `Content-Type`.

### "I lost my data after an update"

You didn't — the data folder is `com.epicn.lockin`-keyed and the updater never touches it. If the app starts empty, check `%APPDATA%\com.epicn.lockin\lockin.db` directly. If it's there, relaunch the app; if it's missing, restore from a backup zip via Settings → **Sync From Backup**.

### "The MSI build fails with `0x8007000B` or a version error"

The version field contains a non-numeric pre-release. Use `1.2.0-0`, not `1.2.0-alpha`.

### "Rust compile errors after `npm install`"

`@tauri-apps/cli` was updated. Run `cargo clean` once, then `npm run tauri build` to rebuild with the matching Rust-side version.

### "The dev build is running, but no app data folder exists"

`%APPDATA%\com.epicn.lockin` is created on first launch. The first boot of the dev build creates it; subsequent boots reuse it. Use Settings → **Reveal Data Folder in Explorer** to find it.

### "I want to wipe everything"

Settings → **Clean Uninstall → Reset & Open Apps & Features** (click twice to confirm). Or, manually: delete `%APPDATA%\com.epicn.lockin\`, then uninstall via Apps & Features.

---

## License

MIT. See `LICENSE` if present, or treat the repo as MIT-licensed by default.
