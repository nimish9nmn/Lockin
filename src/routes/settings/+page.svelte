<script lang="ts">
import { onMount, onDestroy } from 'svelte';
  import { settings } from '$lib/settingsStore';
  import { mimeFromName } from '$lib/audio';
  import { ShieldAlert, Clock, Music, Sparkles, Play, Square, Database, FolderOpen, Save, FileAudio, CheckCircle2, AlertCircle, RefreshCw, Split, Trash2, X, Plus, Download, RotateCw, ExternalLink, Package, Palette } from '@lucide/svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
  import { openUrl, openPath } from '@tauri-apps/plugin-opener';
  import { check as checkUpdate, type Update } from '@tauri-apps/plugin-updater';
  import { relaunch } from '@tauri-apps/plugin-process';
  import { enable as enableAutostart, disable as disableAutostart } from '@tauri-apps/plugin-autostart';
  import { snapshotLocalStorage, parseLocalStorageSnapshot, mergeTasks, mergeLocks } from '$lib/backupHelper';
  import { taskStore, setTasks, type Task } from '$lib/tasksStore.svelte';
  import { locksStore, setLocks, type Lock } from '$lib/locksStore.svelte';
  import { renames } from '$lib/renamesStore.svelte';
  import { splits, type SplitRule } from '$lib/splitsStore.svelte';
  import { getAllAppTotals, closeDb } from '$lib/db';

  // ─── Audio upload ───
  async function handleAudioUpload(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) {
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const ext = file.name.split('.').pop() || 'mp3';
        const name = `lockin_audio.${ext}`;
        await invoke("save_file", { name, data: Array.from(bytes) });
        $settings.lockinAudio = name;
        // Reset the input so the same file can be re-selected
        (e.target as HTMLInputElement).value = '';
      } catch (e) {
        console.error("Save audio error:", e);
        alert("Failed to save audio to AppData. " + e);
      }
    }
  }

  // ─── Audio playback (plays full file; converts to Stop while playing) ───
  let audioElem: HTMLAudioElement | undefined = $state();
  let audioUrl: string | null = null;
  let isPlaying = $state(false);

  async function startAudio() {
    if (isPlaying || !$settings.lockinAudio) return;
    try {
      const bytes = await invoke("read_file", { name: $settings.lockinAudio }) as number[];
      const blob = new Blob([new Uint8Array(bytes)], { type: mimeFromName($settings.lockinAudio) });
      audioUrl = URL.createObjectURL(blob);
      const a = new Audio(audioUrl);
      audioElem = a;
      a.onended = () => stopAudio();
      a.onerror = () => { stopAudio(); console.error("Audio playback error"); };
      await a.play();
      isPlaying = true;
    } catch (e) {
      console.error("Audio play error:", e);
      isPlaying = false;
    }
  }

  function stopAudio() {
    if (audioElem) {
      audioElem.pause();
      audioElem.currentTime = 0;
      audioElem.src = "";
      audioElem = undefined;
    }
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      audioUrl = null;
    }
    isPlaying = false;
  }

  onDestroy(() => stopAudio());

  // ─── Backup ───
  let backupBusy = $state(false);
  let backupMessage = $state<{ kind: 'ok' | 'err', text: string } | null>(null);
  let syncBusy = $state(false);
  let syncMessage = $state<{ kind: 'ok' | 'err', text: string } | null>(null);
  let resolvedLocation = $state('');

  // ─── Update ───
  // The @tauri-apps/plugin-updater API. `check()` returns null if
  // the running build is already the latest, or an Update object
  // with the manifest payload. `downloadAndInstall` streams the
  // MSI then `relaunch` swaps to the new binary.
  let currentVersion = $state('—');
  let updateCheckBusy = $state(false);
  let updateInstallBusy = $state(false);
  let updateDownloaded = $state(false);
  let updateAvailable = $state<Update | null>(null);
  let updateError = $state<string | null>(null);
  let updateCheckedAt = $state<string>('');

  onMount(async () => {
    try { currentVersion = await invoke('get_app_version'); } catch { /* ignore */ }
  });

  async function checkForUpdate() {
    updateCheckBusy = true;
    updateError = null;
    updateCheckedAt = new Date().toLocaleTimeString();
    try {
      const u = await checkUpdate();
      updateAvailable = u;
      if (!u) {
        // Up to date — leave a friendly note in the message slot
        updateError = null;
      }
    } catch (e: any) {
      updateError = `Update check failed: ${e?.message ?? e}`;
      updateAvailable = null;
    } finally {
      updateCheckBusy = false;
    }
  }

  async function installUpdate() {
    if (!updateAvailable) return;
    updateInstallBusy = true;
    updateError = null;
    try {
      await updateAvailable.downloadAndInstall();
      updateDownloaded = true;
    } catch (e: any) {
      updateError = `Install failed: ${e?.message ?? e}`;
    } finally {
      updateInstallBusy = false;
    }
  }

  async function relaunchApp() {
    try {
      await relaunch();
    } catch (e: any) {
      updateError = `Relaunch failed: ${e?.message ?? e}`;
    }
  }

  // Sync Start with OS setting
  $effect(() => {
    if ($settings.startWithOS) {
      enableAutostart().catch(e => console.error("Failed to enable autostart", e));
    } else {
      disableAutostart().catch(e => console.error("Failed to disable autostart", e));
    }
  });

  // ─── Clean Uninstall ───
  // We can't intercept the standard MSI uninstall to prompt for
  // "keep data or remove everything" (would require a custom WiX
  // uninstaller). Instead, we expose a fully-guided in-app flow
  // that performs the chosen action BEFORE the user clicks
  // Uninstall in Windows Apps & Features:
  //   • "Backup & Uninstall" → run Create Backup, then open Apps
  //   • "Reset & Uninstall"  → wipe app data dir, then open Apps
  // Either way, when the user clicks Uninstall the OS removes
  // program files; the app data dir is either already gone (reset)
  // or survives (backup) and is picked up by the next install
  // of the same bundle identifier.
  let uninstallConfirmReset = $state(false);
  let uninstallBusy = $state(false);
  let uninstallMessage = $state<{ kind: 'ok' | 'err', text: string } | null>(null);

  async function backupAndOpenAppsFeatures() {
    uninstallBusy = true;
    uninstallMessage = null;
    try {
      // Reuse the existing Create Backup flow
      await createBackup();
      // Then open Windows Apps & Features for the user to click Uninstall
      try { await openUrl('ms-settings:appsfeatures'); }
      catch { /* non-fatal: user can navigate manually */ }
      uninstallMessage = {
        kind: 'ok',
        text: 'Backup created. Windows Settings → Apps is open. Click "Uninstall" there to finish.'
      };
    } catch (e: any) {
      uninstallMessage = { kind: 'err', text: `Backup failed: ${e?.message ?? e}` };
    } finally {
      uninstallBusy = false;
    }
  }

  async function factoryResetApp() {
    if (!uninstallConfirmReset) {
      uninstallConfirmReset = true;
      setTimeout(() => { uninstallConfirmReset = false; }, 5000);
      return;
    }
    uninstallBusy = true;
    uninstallMessage = null;
    try {
      await closeDb();
      await invoke('reset_all_data');
      localStorage.clear();
      await relaunchApp();
    } catch (e: any) {
      uninstallMessage = { kind: 'err', text: `Reset failed: ${e?.message ?? e}` };
      uninstallBusy = false;
      uninstallConfirmReset = false;
    }
  }

  async function openDataFolder() {
    try {
      const dir = await invoke<string>('get_app_data_dir');
      await openPath(dir);
    } catch (e: any) {
      uninstallMessage = { kind: 'err', text: `Open folder failed: ${e?.message ?? e}` };
    }
  }

  // ─── Special Apps (app-split rules) ───
  let splitModalOpen = $state(false);
  let splitApps: string[] = $state([]);
  let splitForm = $state({
    sourceApp: '',
    matchTag: '',
    virtualApp: '',
    targetMinutes: '',
  });
  let splitFormError = $state<string | null>(null);
  let splitFormBusy = $state(false);

  async function openSplitModal() {
    splitModalOpen = true;
    splitFormError = null;
    splitForm = { sourceApp: '', matchTag: '', virtualApp: '', targetMinutes: '' };
    splits.load().catch(console.error);
    // Load every known app name once for the datalist. We only need
    // the names, not the totals, so derive from getAllAppTotals.
    try {
      const totals = await getAllAppTotals();
      const seen = new Set<string>();
      for (const row of totals as Array<{ app_name: string }>) {
        if (row.app_name) seen.add(row.app_name);
      }
      // Also include any virtual apps that already exist from previous
      // rules (so the user can chain splits / re-use them).
      for (const r of splits.rules) {
        seen.add(r.virtual_app);
      }
      splitApps = Array.from(seen).sort((a, b) => a.localeCompare(b));
    } catch (e) {
      console.error("Failed to load app list for split modal:", e);
      splitApps = [];
    }
  }

  function closeSplitModal() {
    splitModalOpen = false;
  }

  async function submitSplit(e: Event) {
    e.preventDefault();
    splitFormError = null;
    const src = splitForm.sourceApp.trim();
    const tag = splitForm.matchTag.trim();
    const virt = splitForm.virtualApp.trim();
    if (!src || !tag || !virt) {
      splitFormError = "All three fields are required.";
      return;
    }
    if (src.toLowerCase() === virt.toLowerCase()) {
      splitFormError = "The new app name must be different from the source app.";
      return;
    }
    const targetMins = parseInt(splitForm.targetMinutes, 10);
    const targetSeconds = Number.isFinite(targetMins) && targetMins > 0 ? targetMins * 60 : 0;
    splitFormBusy = true;
    try {
      await splits.add({
        source_app: src,
        match_tag: tag,
        virtual_app: virt,
        target_seconds: targetSeconds,
      });
      // Refresh the datalist so the new virtual_app name appears in
      // the source-app suggestions for chained splits.
      if (!splitApps.includes(virt)) {
        splitApps = [...splitApps, virt].sort((a, b) => a.localeCompare(b));
      }
      splitForm = { sourceApp: '', matchTag: '', virtualApp: '', targetMinutes: '' };
    } catch (e) {
      console.error("Failed to add split rule:", e);
      splitFormError = `Failed to add rule: ${e}`;
    } finally {
      splitFormBusy = false;
    }
  }

  async function deleteSplitRule(id: number) {
    try {
      await splits.remove(id);
    } catch (e) {
      console.error("Failed to delete split rule:", e);
    }
  }

  function formatTarget(seconds: number) {
    if (!seconds) return '—';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    if (h > 0) return `${h}h ${m}m / day`;
    if (m > 0) return `${m}m / day`;
    return `${seconds}s / day`;
  }

  // Push the location to the backend on any change
  $effect(() => {
    const v = $settings.backupLocation;
    if (v) {
      invoke("set_backup_location", { path: v })
        .then((p) => { resolvedLocation = String(p); })
        .catch((e) => console.error("Failed to set backup location:", e));
    }
  });

  async function pickBackupFolder() {
    try {
      const result = await openDialog({ directory: true, multiple: false, title: "Choose backup folder" });
      if (typeof result === 'string' && result) {
        $settings.backupLocation = result;
        resolvedLocation = result;
      }
    } catch (e) {
      console.error("Folder pick error:", e);
    }
  }

  async function createBackup() {
    if (backupBusy) return;
    backupBusy = true;
    backupMessage = null;
    try {
      // Build a friendly default filename: lockin_backup_YYYYMMDD_HHMMSS.zip
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const defaultName = `lockin_backup_${stamp}.zip`;

      // Pre-populate the OS save dialog with the configured backup folder
      // (if any) so the user lands where they expect. The user can still
      // navigate anywhere from the dialog.
      const baseDir = $settings.backupLocation || resolvedLocation || '';
      const defaultPath = baseDir ? `${baseDir.replace(/[\\/]+$/, '')}\\${defaultName}` : defaultName;

      const chosen = await saveDialog({
        title: "Save LOCKIN backup as…",
        defaultPath,
        filters: [{ name: "ZIP archive", extensions: ["zip"] }],
      });
      if (!chosen) {
        // User cancelled — leave the section quiet, no error to show.
        return;
      }

      const snapshot = snapshotLocalStorage();
      const path = await invoke("create_backup_to", { path: chosen, localStorage: snapshot }) as string;
      backupMessage = { kind: 'ok', text: `Backup created:\n${path}` };
      console.info("Backup created:", path);
    } catch (e) {
      console.error("Backup failed:", e);
      backupMessage = { kind: 'err', text: `Backup failed: ${e}` };
    } finally {
      backupBusy = false;
    }
  }

  async function openBackupFolder() {
    try {
      let folder = $settings.backupLocation;
      if (!folder) {
        folder = await invoke("get_backup_location") as string;
        resolvedLocation = folder;
      }
      await invoke("open_path", { path: folder });
    } catch (e) {
      console.error("Open folder error:", e);
    }
  }

  /**
   * Sync from a user-selected backup zip.
   * Asks for a .zip, hands it to the Rust sync_backup command, and applies
   * the returned localStorage snapshot to the task + lock stores using
   * fingerprint-based dedup. Nothing in the live data is ever overwritten.
   */
  async function syncFromBackup() {
    if (syncBusy) return;
    syncBusy = true;
    syncMessage = null;
    try {
      const chosen = await openDialog({
        title: "Choose a LOCKIN backup to sync from…",
        multiple: false,
        directory: false,
        filters: [{ name: "ZIP archive", extensions: ["zip"] }],
      });
      if (!chosen || typeof chosen !== 'string') {
        return; // user cancelled
      }

      const report = await invoke("sync_backup", { zipPath: chosen }) as {
        daily_usage_upserted: number;
        total_usage_upserted: number;
        categories_replaced: number;
        renames_replaced: number;
        sessions_inserted: number;
        sessions_skipped: number;
        log_inserted: number;
        log_skipped: number;
        tables_missing_in_zip: number;
        local_storage_json: string | null;
        source_path: string;
        split_rules_inserted: number;
        split_rules_skipped: number;
        lockin_locks_inserted: number;
        lockin_locks_skipped: number;
        lockin_settings_kv_replaced: number;
      };


      // ── Apply localStorage snapshot (tasks, locks, settings) ──
      let tasksAdded = 0, tasksDeduped = 0;
      let locksAdded = 0, locksDeduped = 0;
      let lsKey = "";
      if (report.local_storage_json) {
        const snap = parseLocalStorageSnapshot(report.local_storage_json);
        lsKey = "✓ tasks/locks/settings";

        const t = mergeTasks(taskStore.tasks as Task[], snap.tasks);
        if (t.added > 0 || t.deduped > 0) setTasks(t.merged);
        tasksAdded = t.added; tasksDeduped = t.deduped;

        const l = mergeLocks(locksStore.locks as Lock[], snap.locks);
        if (l.added > 0 || l.deduped > 0) setLocks(l.merged);
        locksAdded = l.added; locksDeduped = l.deduped;
      } else {
        lsKey = "— no tasks/locks/settings in this backup";
      }

      // ── Reload the renames store so app-renames from the zip appear ──
      await renames.load().catch(console.error);

      // ── Re-sync Rust-side mirrors ──
      // The Rust tracker reads the mirror tables (lockin_locks,
      // lockin_settings_kv) directly. After a sync we push the
      // updated localStorage state back to Rust so the in-tray
      // evaluator stays consistent.
      invoke("replace_lockin_locks", {
        locks: (locksStore.locks as Lock[]).map((l) => ({
          app_name: l.appName, tag: l.tag,
        })),
      }).catch(console.error);
      invoke("set_lockin_mode_kv", { enabled: $settings.lockinMode === true })
        .catch(console.error);

      const lines: string[] = [];
      lines.push(`Synced from: ${report.source_path}`);
      lines.push("");
      lines.push("Database (lockin.db):");
      lines.push(`  • Daily usage rows merged:    ${report.daily_usage_upserted}`);
      lines.push(`  • Total usage rows merged:    ${report.total_usage_upserted}`);
      lines.push(`  • App categories updated:     ${report.categories_replaced}`);
      lines.push(`  • App renames updated:        ${report.renames_replaced}`);
      lines.push(`  • Sessions inserted/skipped:  ${report.sessions_inserted} / ${report.sessions_skipped}`);
      lines.push(`  • Activity log inserted/skipped: ${report.log_inserted} / ${report.log_skipped}`);
      if (report.split_rules_inserted || report.split_rules_skipped) {
        lines.push(`  • Special Apps rules:           ${report.split_rules_inserted} added / ${report.split_rules_skipped} skipped`);
      }
      if (report.lockin_locks_inserted || report.lockin_locks_skipped) {
        lines.push(`  • Lock-in locks:                ${report.lockin_locks_inserted} added / ${report.lockin_locks_skipped} skipped`);
      }
      if (report.lockin_settings_kv_replaced) {
        lines.push(`  • Lock-in settings (kv):        ${report.lockin_settings_kv_replaced} replaced`);
      }
      if (report.tables_missing_in_zip > 0) {
        lines.push(`  • Tables missing in zip:       ${report.tables_missing_in_zip} (older schema, skipped)`);
      }
      lines.push("");
      lines.push(`Local data (${lsKey}):`);
      lines.push(`  • Tasks added/deduped:        ${tasksAdded} / ${tasksDeduped}`);
      lines.push(`  • Locks added/deduped:        ${locksAdded} / ${locksDeduped}`);

      const total = report.daily_usage_upserted + report.total_usage_upserted
        + report.categories_replaced + report.renames_replaced
        + report.sessions_inserted + report.log_inserted
        + tasksAdded + locksAdded;
      const skipped = report.sessions_skipped + report.log_skipped + tasksDeduped + locksDeduped;
      lines.push("");
      lines.push(`Net effect: ${total} new entries merged, ${skipped} duplicates skipped.`);
      lines.push("Existing local data was not overwritten.");

      syncMessage = { kind: 'ok', text: lines.join("\n") };
    } catch (e) {
      console.error("Sync failed:", e);
      syncMessage = { kind: 'err', text: `Sync failed: ${e}` };
    } finally {
      syncBusy = false;
    }
  }

  // Resolve the displayed location on mount
  onMount(async () => {
    try {
      const loc = await invoke("get_backup_location") as string;
      if (!$settings.backupLocation) resolvedLocation = loc;
      else resolvedLocation = $settings.backupLocation;
    } catch (e) {
      console.error("Failed to resolve backup location:", e);
    }
  });
</script>

<div class="max-w-4xl mx-auto space-y-10 pb-24">
  <header class="animate-slide-up">
    <div class="flex items-center justify-between gap-3 mb-2">
      <div class="flex items-center gap-3">
        <div class="p-2.5 rounded-xl bg-accent-blue-soft">
          <Sparkles size={22} class="text-accent-blue" />
        </div>
        <h1 class="text-heading-xl font-black tracking-tight text-ink">Settings</h1>
      </div>
      <button
        type="button"
        onclick={openSplitModal}
        class="flex items-center gap-2 px-4 h-10 rounded-xl
               bg-accent-purple-soft text-accent-purple border border-accent-purple/30
               hover:bg-accent-purple/20 transition-colors font-semibold text-body-sm"
        title="Split one app's time into multiple virtual apps based on the window title"
      >
        <Split size={16} /> Special Apps
      </button>
    </div>
    <p class="text-body-md text-mute font-medium">Configure lock-in behavior, tracking, and backups.</p>
  </header>

  <div class="grid gap-8">

    <!-- ══════════════════════════════════════════════════ -->
    <!-- Theme Settings                                     -->
    <!-- ══════════════════════════════════════════════════ -->
    <section class="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 animate-slide-up">
      <div class="flex items-center gap-4 mb-8">
        <div class="p-3 bg-accent-purple-soft text-accent-purple rounded-2xl">
          <Palette size={24} />
        </div>
        <div>
          <h2 class="text-heading-md font-bold text-ink">Theme Settings</h2>
          <p class="text-body-sm text-mute">Personalize colors across the UI.</p>
        </div>
      </div>

      <div class="space-y-6">
        <!-- Preset selection -->
        <div class="flex flex-col gap-2">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute">Theme Preset</span>
          <div class="flex gap-2 p-1 bg-surface-elevated border border-hairline rounded-xl">
            {#each [
              { id: 'default', label: 'Default' },
              { id: 'single', label: 'Single Color' },
              { id: 'custom', label: 'Custom' },
              { id: 'white', label: 'White' }
            ] as preset}
              <button
                type="button"
                onclick={() => settings.update(s => ({ ...s, theme: { ...s.theme, preset: preset.id as any } }))}
                class="flex-1 py-2 px-3 text-body-sm font-semibold rounded-lg transition-colors {
                  $settings.theme.preset === preset.id
                  ? 'bg-canvas text-ink border border-hairline shadow-sm'
                  : 'text-mute hover:text-ink hover:bg-surface-card/60 border border-transparent'
                }"
              >
                {preset.label}
              </button>
            {/each}
          </div>
        </div>

        <!-- Single Color Picker -->
        {#if $settings.theme.preset === 'single'}
          <div class="flex flex-col gap-2 pt-4 border-t border-hairline animate-fade-in">
            <span class="font-bold text-caption-md uppercase tracking-wider text-mute">Choose Color</span>
            <div class="flex flex-wrap gap-3 mt-2">
              {#each ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'cyan', 'pink', 'white'] as color}
                <button
                  type="button"
                  onclick={() => settings.update(s => ({ ...s, theme: { ...s.theme, singleColor: color as any } }))}
                  class="w-10 h-10 rounded-full border-2 transition-all {$settings.theme.singleColor === color ? 'border-white scale-110 shadow-lg' : 'border-transparent hover:scale-105'} cursor-pointer"
                  style="background-color: var(--color-base-{color})"
                  aria-label={color}
                  title={color}
                ></button>
              {/each}
            </div>
          </div>
        {/if}

        <!-- Custom Mapping Picker -->
        {#if $settings.theme.preset === 'custom'}
          <div class="flex flex-col gap-6 pt-4 border-t border-hairline animate-fade-in">
            <span class="font-bold text-caption-md uppercase tracking-wider text-mute">Custom UI Mapping</span>
            
            <div class="space-y-4">
              <span class="text-caption-sm text-stone uppercase tracking-widest font-semibold border-b border-hairline-soft pb-1">App Panels</span>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                {#each [
                  { id: 'primaryUI', label: 'Primary (UI)' },
                  { id: 'rangeTotal', label: 'Range Total' },
                  { id: 'appsUsed', label: 'Apps Used' },
                  { id: 'tasksLeft', label: 'Tasks Left' },
                  { id: 'productive', label: 'Productive Time' }
                ] as field}
                  <div class="flex flex-col gap-1.5">
                    <label class="text-caption-sm text-stone font-medium">{field.label}</label>
                    <div class="flex flex-wrap gap-2">
                      {#each ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'cyan', 'pink', 'white'] as color}
                        <button
                          type="button"
                          onclick={() => settings.update(s => ({ ...s, theme: { ...s.theme, customMapping: { ...s.theme.customMapping, [field.id]: color as any } } }))}
                          class="w-6 h-6 rounded-full border-2 transition-all {($settings.theme.customMapping as any)[field.id] === color ? 'border-white scale-110 shadow-sm' : 'border-transparent hover:scale-105'} cursor-pointer"
                          style="background-color: var(--color-base-{color})"
                          aria-label={color}
                          title={color}
                        ></button>
                      {/each}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
            <p class="text-caption-sm text-mute italic">Note: The Alert/Danger color is automatically inherited from your Lock-in Mode Color.</p>
          </div>
        {/if}

      </div>
    </section>

    <!-- ══════════════════════════════════════════════════ -->
    <!-- Lock-in Mode                                       -->
    <!-- ══════════════════════════════════════════════════ -->
    <section class="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 animate-slide-up">
      <div class="flex items-center gap-4 mb-8">
        <div class="p-3 bg-accent-red-soft text-accent-red rounded-2xl">
          <ShieldAlert size={24} />
        </div>
        <div>
          <h2 class="text-heading-md font-bold text-ink">Lock-in Mode</h2>
          <p class="text-body-sm text-mute">What happens when you open an unproductive app.</p>
        </div>
      </div>

      <div class="space-y-6">
        <div class="flex flex-col gap-2">
          <label for="lockin-message" class="font-bold text-caption-md uppercase tracking-wider text-mute">Interception Message</label>
          <input
            id="lockin-message"
            type="text"
            bind:value={$settings.lockinMessage}
            placeholder="e.g. GET BACK TO WORK"
            class="bg-surface-elevated border border-hairline-strong rounded-xl px-4 py-3 text-heading-sm text-ink outline-none focus:border-accent-red w-full font-black"
          />
        </div>

        <div class="flex flex-col gap-3 border-t border-hairline pt-6">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute flex items-center gap-2">
            <Music size={16} /> Alert Audio
          </span>
          <p class="text-caption-sm text-stone">Plays when an unproductive app is blocked.</p>

          <!-- Current file -->
          {#if $settings.lockinAudio}
            <div class="flex items-center gap-3 px-4 py-3 bg-surface-elevated border border-hairline rounded-xl">
              <FileAudio size={18} class="text-accent-blue flex-shrink-0" />
              <div class="flex-1 min-w-0">
                <div class="text-body-sm text-ink font-bold truncate font-mono">{$settings.lockinAudio}</div>
                <div class="text-caption-sm text-ash uppercase tracking-wider">{mimeFromName($settings.lockinAudio).replace('audio/', '')}</div>
              </div>
            </div>
          {/if}

          <div class="flex flex-wrap gap-3 items-center">
            <label class="flex-1 min-w-[180px] bg-surface-elevated border border-dashed border-hairline-strong hover:border-accent-red rounded-xl p-3 text-center cursor-pointer transition-colors">
              <span class="text-body-sm text-mute font-medium">
                {$settings.lockinAudio ? 'Change audio file…' : 'Upload MP3 / WAV / OGG…'}
              </span>
              <input type="file" accept="audio/*" class="hidden" onchange={handleAudioUpload} />
            </label>

            {#if $settings.lockinAudio}
              {#if !isPlaying}
                <button
                  type="button"
                  onclick={startAudio}
                  class="px-4 py-2.5 bg-accent-green-soft border border-accent-green text-accent-green rounded-xl hover:bg-accent-green hover:text-canvas transition-colors text-body-sm font-bold cursor-pointer flex items-center gap-2"
                >
                  <Play size={14} fill="currentColor" /> Test
                </button>
              {:else}
                <button
                  type="button"
                  onclick={stopAudio}
                  class="px-4 py-2.5 bg-accent-red-soft border border-accent-red text-accent-red rounded-xl hover:bg-accent-red hover:text-canvas transition-colors text-body-sm font-bold cursor-pointer flex items-center gap-2"
                >
                  <Square size={14} fill="currentColor" /> Stop
                </button>
              {/if}
              <button
                type="button"
                onclick={() => { stopAudio(); $settings.lockinAudio = ''; }}
                class="px-4 py-2.5 bg-surface-elevated border border-hairline-strong text-accent-red rounded-xl hover:bg-accent-red-soft transition-colors text-body-sm font-bold cursor-pointer"
              >Remove</button>
            {/if}
          </div>
        </div>

        <div class="flex flex-col gap-3 border-t border-hairline pt-6">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute flex items-center gap-2">
            <Palette size={16} /> Mode Color
          </span>
          <p class="text-caption-sm text-stone">The color of the Lock-in toggle when active.</p>
          <div class="flex flex-wrap gap-2 mt-1">
            {#each ['blue', 'red', 'green', 'yellow', 'purple', 'orange', 'cyan', 'pink', 'white'] as color}
              <button
                type="button"
                onclick={() => settings.update(s => ({ ...s, theme: { ...s.theme, lockinModeColor: color as any } }))}
                class="w-8 h-8 rounded-full border-2 transition-all {$settings.theme.lockinModeColor === color ? 'border-white scale-110 shadow-sm' : 'border-transparent hover:scale-105'} cursor-pointer"
                style="background-color: var(--color-base-{color})"
                aria-label={color}
                title={color}
              ></button>
            {/each}
          </div>
        </div>
      </div>
    </section>

    <!-- ══════════════════════════════════════════════════ -->
    <!-- Tracking Engine                                    -->
    <!-- ══════════════════════════════════════════════════ -->
    <section class="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 animate-slide-up">
      <div class="flex items-center gap-4 mb-6">
        <div class="p-3 bg-accent-yellow-soft text-accent-yellow rounded-2xl">
          <Clock size={24} />
        </div>
        <div>
          <h2 class="text-heading-md font-bold text-ink">Tracking Engine</h2>
          <p class="text-body-sm text-mute">Configure how the app monitors your activity.</p>
        </div>
      </div>

      <div class="text-body-sm text-mute space-y-2">
        <p>
          <span class="text-ink font-semibold">Clock-based tracking</span> runs in the background. Data is saved continuously, losing at most 30s of data on a crash.
        </p>
      </div>

      <div class="flex flex-col gap-4 border-t border-hairline pt-6 mt-6">
        <span class="font-bold text-caption-md uppercase tracking-wider text-mute">System Startup</span>
        
        <label class="flex items-center gap-3 cursor-pointer group">
          <input 
            type="checkbox" 
            bind:checked={$settings.startWithOS}
            class="w-5 h-5 rounded border-hairline-strong bg-surface text-accent-blue focus:ring-accent-blue/20 transition-colors"
          />
          <div class="flex flex-col">
            <span class="text-body-strong text-ink group-hover:text-accent-blue transition-colors">Start with Windows</span>
            <span class="text-caption-sm text-mute">Automatically launch LOCKIN when you log in.</span>
          </div>
        </label>

        <label class="flex items-center gap-3 cursor-pointer group">
          <input 
            type="checkbox" 
            bind:checked={$settings.startMinimized}
            class="w-5 h-5 rounded border-hairline-strong bg-surface text-accent-blue focus:ring-accent-blue/20 transition-colors"
          />
          <div class="flex flex-col">
            <span class="text-body-strong text-ink group-hover:text-accent-blue transition-colors">Start Minimized</span>
            <span class="text-caption-sm text-mute">Start silently in the system tray without showing the main window.</span>
          </div>
        </label>
      </div>

      <div class="flex flex-col gap-2 border-t border-hairline pt-6 mt-6">
        <span class="font-bold text-caption-md uppercase tracking-wider text-mute">Clock Format</span>
        <div class="flex gap-2 p-1 bg-surface-elevated border border-hairline rounded-xl mt-2">
          {#each [
            { id: '12h', label: '12-Hour (AM/PM)' },
            { id: '24h', label: '24-Hour' }
          ] as opt}
            <button
              type="button"
              onclick={() => settings.update(s => ({ ...s, clockFormat: opt.id as any }))}
              class="flex-1 py-2 px-3 text-body-sm font-semibold rounded-lg transition-colors {
                $settings.clockFormat === opt.id
                ? 'bg-canvas text-ink border border-hairline shadow-sm'
                : 'text-mute hover:text-ink hover:bg-surface-card/60 border border-transparent'
              }"
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="flex flex-col gap-2 border-t border-hairline pt-6 mt-6">
        <span class="font-bold text-caption-md uppercase tracking-wider text-mute">CPU Usage / Performance</span>
        <div class="flex gap-2 p-1 bg-surface-elevated border border-hairline rounded-xl mt-2">
          {#each [
            { id: 'default', label: 'Default' },
            { id: 'medium', label: 'Medium' },
            { id: 'low', label: 'Low' }
          ] as opt}
            <button
              type="button"
              onclick={() => settings.update(s => ({ ...s, cpuUsage: opt.id as any }))}
              class="flex-1 py-2 px-3 text-body-sm font-semibold rounded-lg transition-colors {
                $settings.cpuUsage === opt.id
                ? 'bg-canvas text-ink border border-hairline shadow-sm'
                : 'text-mute hover:text-ink hover:bg-surface-card/60 border border-transparent'
              }"
            >
              {opt.label}
            </button>
          {/each}
        </div>
        <p class="text-caption-sm text-stone mt-2">
          <strong>Default:</strong> Live tracking updates every 1s with full animations.<br>
          <strong>Medium:</strong> Live tracking updates every 3s, disables continuous pulse animation.<br>
          <strong>Low:</strong> Live tracking updates every 10s, disables continuous pulse animation.
        </p>
      </div>
    </section>

    <!-- ══════════════════════════════════════════════════ -->
    <!-- Backup & Data                                      -->
    <!-- ══════════════════════════════════════════════════ -->
    <section class="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 animate-slide-up">
      <div class="flex items-center gap-4 mb-8">
        <div class="p-3 bg-accent-cyan-soft text-accent-cyan rounded-2xl">
          <Database size={24} />
        </div>
        <div>
          <h2 class="text-heading-md font-bold text-ink">Backup & Data</h2>
          <p class="text-body-sm text-mute">Create a manual backup or sync from a previous one.</p>
        </div>
      </div>

      <div class="space-y-6">
        <!-- Backup location -->
        <div class="flex flex-col gap-2">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute">Default Backup Folder</span>
          <div class="flex gap-2 items-center">
            <div class="flex-1 bg-surface-elevated border border-hairline-strong rounded-xl px-4 py-3 text-body-sm text-ink font-mono truncate" title={resolvedLocation || '(default: app data folder)'}>
              {resolvedLocation || '(default: app data folder)'}
            </div>
            <button
              type="button"
              onclick={pickBackupFolder}
              class="px-4 py-2.5 bg-accent-cyan-soft border border-accent-cyan text-accent-cyan rounded-xl hover:bg-accent-cyan hover:text-canvas transition-colors text-body-sm font-bold cursor-pointer flex items-center gap-2 flex-shrink-0"
            >
              <FolderOpen size={14} /> Change
            </button>
            <button
              type="button"
              onclick={openBackupFolder}
              class="px-4 py-2.5 bg-surface-elevated border border-hairline-strong text-mute hover:text-ink rounded-xl transition-colors text-body-sm font-bold cursor-pointer flex items-center gap-2 flex-shrink-0"
              title="Open backup folder in file explorer"
            >
              <FolderOpen size={14} /> Open
            </button>
          </div>
          <p class="text-caption-sm text-stone font-medium">Pre-fills the folder when the save dialog opens for a manual backup. Leave empty to start in the default <span class="font-mono">appdata/backups/</span> folder.</p>
        </div>

        <!-- Create backup now -->
        <div class="flex flex-col gap-3 border-t border-hairline pt-6">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute flex items-center gap-2">
            <Save size={16} /> Create Backup
          </span>
          <p class="text-caption-sm text-stone">Bundles lockin.db, the alert audio, and metadata into a single zip file. A save dialog will open so you can choose where to save it.</p>

          <button
            type="button"
            onclick={createBackup}
            disabled={backupBusy}
            class="gpu w-full sm:w-auto px-6 py-3 bg-accent-cyan text-canvas rounded-xl hover:bg-cyan-300 transition-colors text-body-strong font-bold cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {#if backupBusy}
              <span class="inline-block w-4 h-4 border-2 border-canvas border-t-transparent rounded-full animate-spin"></span>
              Creating…
            {:else}
              <Save size={16} /> Create Backup Now
            {/if}
          </button>

          {#if backupMessage}
            <div class="flex items-start gap-3 px-4 py-3 rounded-xl border {backupMessage.kind === 'ok' ? 'bg-accent-green-soft border-accent-green text-accent-green' : 'bg-accent-red-soft border-accent-red text-accent-red'}">
              {#if backupMessage.kind === 'ok'}
                <CheckCircle2 size={18} class="flex-shrink-0 mt-0.5" />
              {:else}
                <AlertCircle size={18} class="flex-shrink-0 mt-0.5" />
              {/if}
              <pre class="text-caption-md font-mono whitespace-pre-wrap break-all m-0">{backupMessage.text}</pre>
            </div>
          {/if}
        </div>

        <!-- Sync from backup -->
        <div class="flex flex-col gap-3 border-t border-hairline pt-6">
          <span class="font-bold text-caption-md uppercase tracking-wider text-mute flex items-center gap-2">
            <RefreshCw size={16} /> Sync From Backup
          </span>
          <p class="text-caption-sm text-stone">
            Pick a backup zip and merge it into your live data. Tracking time adds up, app renames and category tags come from the backup, and tasks/locks are added (duplicates are skipped — nothing is overwritten).
          </p>

          <button
            type="button"
            onclick={syncFromBackup}
            disabled={syncBusy || backupBusy}
            class="gpu w-full sm:w-auto px-6 py-3 bg-surface-elevated border border-accent-purple text-accent-purple rounded-xl hover:bg-accent-purple hover:text-canvas transition-colors text-body-strong font-bold cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {#if syncBusy}
              <span class="inline-block w-4 h-4 border-2 border-accent-purple border-t-transparent rounded-full animate-spin"></span>
              Syncing…
            {:else}
              <RefreshCw size={16} /> Sync From Backup…
            {/if}
          </button>

          {#if syncMessage}
            <div class="flex items-start gap-3 px-4 py-3 rounded-xl border {syncMessage.kind === 'ok' ? 'bg-accent-purple-soft border-accent-purple text-accent-purple' : 'bg-accent-red-soft border-accent-red text-accent-red'}">
              {#if syncMessage.kind === 'ok'}
                <CheckCircle2 size={18} class="flex-shrink-0 mt-0.5" />
              {:else}
                <AlertCircle size={18} class="flex-shrink-0 mt-0.5" />
              {/if}
              <pre class="text-caption-md font-mono whitespace-pre-wrap break-all m-0">{syncMessage.text}</pre>
            </div>
          {/if}
        </div>
      </div>
    </section>



    <!-- ══════════════════════════════════════════════════ -->
    <!-- Factory Reset                                      -->
    <!-- ══════════════════════════════════════════════════ -->
    <section class="bg-surface border border-hairline rounded-2xl p-6 sm:p-8 animate-slide-up">
      <div class="flex items-center gap-4 mb-6">
        <div class="p-3 bg-accent-red-soft text-accent-red rounded-2xl">
          <Trash2 size={24} />
        </div>
        <div>
          <h2 class="text-heading-md font-bold text-ink">Factory Reset</h2>
          <p class="text-body-sm text-mute">Wipe all your data and start fresh.</p>
        </div>
      </div>

      <div class="space-y-4">
        <!-- Reveal data folder -->
        <button
          type="button"
          onclick={openDataFolder}
          class="w-full sm:w-auto px-4 py-2.5 bg-surface-elevated border border-hairline-strong text-ink rounded-xl hover:!bg-surface-elevated/80 transition-colors text-body-sm font-bold cursor-pointer flex items-center gap-2"
        >
          <ExternalLink size={14} /> Reveal Data Folder in Explorer
        </button>

        <div class="px-4 py-4 rounded-xl border border-hairline bg-surface-elevated/30 flex flex-col gap-3">
          <div class="flex items-center gap-2">
            <Trash2 size={16} class="text-accent-red" />
            <span class="text-body-strong text-ink font-bold">Remove everything</span>
          </div>
          <p class="text-caption-sm text-mute">
            Wipes the app data folder completely (DB, audio, caches), and restarts the app. <span class="text-accent-red font-bold">This cannot be undone.</span>
          </p>
          <button
            type="button"
            onclick={factoryResetApp}
            disabled={uninstallBusy}
            class="sm:w-max px-4 py-2.5 bg-accent-red text-canvas rounded-xl hover:bg-red-300 transition-colors text-body-sm font-bold cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {#if uninstallBusy}
              <span class="inline-block w-4 h-4 border-2 border-canvas border-t-transparent rounded-full animate-spin"></span>
              Working…
            {:else if uninstallConfirmReset}
              <AlertCircle size={14} /> Click again to confirm wipe
            {:else}
              <Trash2 size={14} /> Reset App
            {/if}
          </button>
        </div>

        {#if uninstallMessage}
          <div class="flex items-start gap-3 px-4 py-3 rounded-xl border {uninstallMessage.kind === 'ok' ? 'bg-accent-green-soft border-accent-green text-accent-green' : 'bg-accent-red-soft border-accent-red text-accent-red'}">
            {#if uninstallMessage.kind === 'ok'}
              <CheckCircle2 size={18} class="flex-shrink-0 mt-0.5" />
            {:else}
              <AlertCircle size={18} class="flex-shrink-0 mt-0.5" />
            {/if}
            <pre class="text-caption-md font-mono whitespace-pre-wrap break-all m-0">{uninstallMessage.text}</pre>
          </div>
        {/if}
      </div>
    </section>

  </div>
</div>

<!-- ════════════════════════════════════════════════════════ -->
<!-- Special Apps modal                                      -->
<!-- ════════════════════════════════════════════════════════ -->
{#if splitModalOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
    onclick={(e) => { if (e.target === e.currentTarget) closeSplitModal(); }}
    role="dialog"
    aria-modal="true"
    aria-label="Special Apps — split one app into multiple"
  >
    <div class="w-full max-w-2xl bg-surface border border-hairline-strong rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
      <div class="flex items-center justify-between px-6 py-4 border-b border-hairline">
        <div class="flex items-center gap-3">
          <div class="p-2 rounded-xl bg-accent-purple-soft text-accent-purple">
            <Split size={18} />
          </div>
          <div>
            <h2 class="text-heading-md font-bold text-ink">Special Apps</h2>
            <p class="text-caption-md text-mute">Split one app into multiple, based on the window title.</p>
          </div>
        </div>
        <button
          type="button"
          onclick={closeSplitModal}
          class="p-1.5 rounded-lg text-mute hover:text-ink hover:bg-surface-elevated transition-colors"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      <form onsubmit={submitSplit} class="px-6 py-5 border-b border-hairline space-y-4">
        <div>
          <label for="split-source" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-1.5">
            Application name
          </label>
          <input
            id="split-source"
            type="text"
            list="split-apps-datalist"
            bind:value={splitForm.sourceApp}
            placeholder="e.g. Brave Browser"
            class="w-full h-10 px-3 rounded-xl bg-canvas border border-hairline-strong text-ink placeholder:text-ash focus:outline-none focus:border-accent-purple transition-colors"
          />
          <datalist id="split-apps-datalist">
            {#each splitApps as a}
              <option value={a}></option>
            {/each}
          </datalist>
          <p class="text-caption-sm text-ash mt-1">The real app the tracker reports (or a renamed display name).</p>
        </div>

        <div>
          <label for="split-tag" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-1.5">
            Specialty tag
          </label>
          <input
            id="split-tag"
            type="text"
            bind:value={splitForm.matchTag}
            placeholder="e.g. YouTube, Reels, Shorts"
            class="w-full h-10 px-3 rounded-xl bg-canvas border border-hairline-strong text-ink placeholder:text-ash focus:outline-none focus:border-accent-purple transition-colors"
          />
          <p class="text-caption-sm text-ash mt-1">Substring matched (case-insensitive) against the window title.</p>
        </div>

        <div>
          <label for="split-virtual" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-1.5">
            New application name
          </label>
          <input
            id="split-virtual"
            type="text"
            bind:value={splitForm.virtualApp}
            placeholder="e.g. YouTube"
            class="w-full h-10 px-3 rounded-xl bg-canvas border border-hairline-strong text-ink placeholder:text-ash focus:outline-none focus:border-accent-purple transition-colors"
          />
          <p class="text-caption-sm text-ash mt-1">Time on <span class="text-ink font-medium">{splitForm.sourceApp || '...'}</span> with a title containing <span class="text-ink font-medium">"{splitForm.matchTag || '...'}"</span> will be counted under <span class="text-accent-purple font-medium">{splitForm.virtualApp || '...'}</span>.</p>
        </div>

        <div>
          <label for="split-target" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-1.5">
            Daily target (minutes) — optional
          </label>
          <input
            id="split-target"
            type="number"
            min="0"
            step="5"
            bind:value={splitForm.targetMinutes}
            placeholder="e.g. 60"
            class="w-full h-10 px-3 rounded-xl bg-canvas border border-hairline-strong text-ink placeholder:text-ash focus:outline-none focus:border-accent-purple transition-colors"
          />
        </div>

        {#if splitFormError}
          <div class="flex items-center gap-2 text-accent-red text-caption-md font-medium">
            <AlertCircle size={14} /> {splitFormError}
          </div>
        {/if}

        <div class="flex justify-end">
          <button
            type="submit"
            disabled={splitFormBusy}
            class="flex items-center gap-2 px-4 h-10 rounded-xl bg-accent-purple text-on-primary font-semibold text-body-sm hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            <Plus size={16} /> Add Rule
          </button>
        </div>
      </form>

      <div class="flex-1 overflow-y-auto px-6 py-4">
        {#if splits.rules.length === 0}
          <p class="text-body-sm text-ash text-center py-8">No special apps yet. Add one above.</p>
        {:else}
          <ul class="space-y-2">
            {#each splits.rules as r (r.id)}
              <li class="flex items-center gap-3 px-4 py-3 rounded-xl bg-surface-elevated border border-hairline group">
                <Split size={14} class="text-accent-purple flex-shrink-0" />
                <div class="flex-1 min-w-0">
                  <div class="text-body-sm text-ink font-medium truncate">
                    <span class="text-mute">{r.source_app}</span>
                    <span class="text-ash mx-1">+</span>
                    <span class="text-accent-yellow">"{r.match_tag}"</span>
                    <span class="text-ash mx-1">→</span>
                    <span class="text-accent-purple">{r.virtual_app}</span>
                  </div>
                  <div class="text-caption-sm text-ash">Target: {formatTarget(r.target_seconds)}</div>
                </div>
                <button
                  type="button"
                  onclick={() => deleteSplitRule(r.id)}
                  class="p-1.5 rounded-lg text-mute hover:text-accent-red hover:bg-accent-red-soft transition-colors opacity-0 group-hover:opacity-100"
                  aria-label="Delete rule"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    </div>
  </div>
{/if}
