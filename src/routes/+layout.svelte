<script lang="ts">
  import "../app.css";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import Titlebar from "$lib/components/Titlebar.svelte";
  import { page } from "$app/state";
  import { listen } from "@tauri-apps/api/event";
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { settings } from "$lib/settingsStore";
  import { renames } from "$lib/renamesStore.svelte";
  import { liveSession } from "$lib/liveSession.svelte";
  import { locksStore } from "$lib/locksStore.svelte";
  import { Menu } from "@lucide/svelte";
  import LockinOverlay from "$lib/components/LockinOverlay.svelte";
  import { addTask } from "$lib/tasksStore.svelte";
  import { incrementBlockCount } from "$lib/blockCountStore.svelte";

  let { children } = $props();
  let isSidebarOpen = $state(false);
  let mainEl: HTMLElement | undefined = $state();

  let showLockinScreen = $state(false);
  let snoozeUntil = $state(0);
  // Local $state mirrors $settings.lockinMode. The mirror is
  // initialised from settings on mount and re-synced whenever settings
  // change (covers the close-to-tray destroy/recreate case where the
  // in-memory $state would otherwise reset to false).
  let isLockinMode = $state(false);
  let lastCheckedApp = $state('');
  let lockinAppName = $state(''); // original (for category lookup)
  let lockinDisplayName = $derived(renames.displayName(lockinAppName));
  let lockinKind = $state<'category' | 'title' | ''>('');
  let lockinTag = $state('');

  // ─── Fast Add Modal ───
  let showFastAdd = $state(false);
  let fastAddTitle = $state("");
  let fastAddNotes = $state("");
  let fastAddPriority = $state<"low" | "medium" | "high" | "extreme">("medium");

  function focusFastAdd(node: HTMLElement) {
    setTimeout(() => node.focus(), 50);
  }

  function handleGlobalKey(e: KeyboardEvent) {
    if (e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const isTyping = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      
      if (!showFastAdd && !isTyping) {
        e.preventDefault();
        showFastAdd = true;
        fastAddTitle = "";
        fastAddNotes = "";
        fastAddPriority = "medium";
      } else if (showFastAdd && !isTyping) {
        e.preventDefault();
        showFastAdd = false;
      }
    } else if (e.key === 'Escape' && showFastAdd) {
      showFastAdd = false;
    }
  }

  function submitFastAdd(e: Event) {
    e.preventDefault();
    if (fastAddTitle.trim()) {
      const today = new Date();
      const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      addTask(fastAddTitle.trim(), dateStr, fastAddPriority, fastAddNotes.trim());
    }
    showFastAdd = false;
  }

  // ─── Live current-session tracking ───
  // The Rust tracker records every window-switch; we capture the start
  // time of the *current* session in `liveSession` and tick a 1s timer
  // to update `now`. No DB writes happen in the renderer.

  /** Centralised trigger so polling-tick and window-switch share logic. */
  async function evaluateLockin(appName: string, originalAppName: string, windowTitle: string) {
    if (!isLockinMode || showLockinScreen || Date.now() < snoozeUntil) return;
    let blocked = false;
    try {
      const { getAppCategory } = await import("$lib/db");
      // Category check. Two cases:
      //
      //   a) A Special Apps (split) rule was applied (the
      //      resolved and original names differ): the virtual
      //      app's category is the source of truth. The
      //      original's category is shadowed. This is the
      //      "opt-in virtual" model — by creating a split, the
      //      user is saying "treat this combo as a separate app,
      //      judge it on its own category". Un-marked virtuals
      //      default to 'neutral' so the user has to explicitly
      //      mark them 'unproductive' to enable a block.
      //
      //   b) No split: the original app's category is the
      //      source of truth. Un-marked apps default to 'neutral'.
      const isSplit = !!(originalAppName && originalAppName !== appName);
      const catSource = isSplit ? appName : (originalAppName || appName);
      const category = await getAppCategory(catSource);
      if (category === 'unproductive') {
        lockinAppName = appName;
        lockinKind = 'category';
        lockinTag = '';
        showLockinScreen = true;
        blocked = true;
      } else {
        // Then check user-defined title locks against BOTH display
        // names (resolved + original). The lock's `appName` is keyed
        // off whatever name the user picked in the UI (typically the
        // display / renamed name).
        const { matchLock } = await import("$lib/locksStore.svelte");
        const displayResolved = renames.displayName(appName);
        const displayOriginal = originalAppName && originalAppName !== appName
          ? renames.displayName(originalAppName)
          : '';
        const hit = matchLock(displayResolved, windowTitle)
          || (displayOriginal ? matchLock(displayOriginal, windowTitle) : null);
        if (hit) {
          lockinAppName = appName;
          lockinKind = 'title';
          lockinTag = hit.tag;
          showLockinScreen = true;
          blocked = true;
        }
      }
      // If a lock triggered while the window was in the tray (or just
      // hidden behind another app), force the main window to the front
      // AND fullscreen it so the user can't miss the block. The
      // overlay's dismiss handler restores normal state.
      if (blocked) {
        invoke("show_main_window").catch(console.error);
        invoke("set_main_window_fullscreen", { fullscreen: true }).catch(console.error);
        // Also tell Rust the user is mid-block so its in-tray
        // evaluator doesn't fire a duplicate toast for the same app.
        invoke("set_lockin_snooze", { untilMs: 0 }).catch(console.error);
      }
    } catch (e) { console.error("Lockin evaluation error:", e); }
  }

  // ─── Instant lock-in: poll current app every 3s when lock-in mode is on ───
  // The Rust tracker already emits `window-switch` for the common case;
  // this poll is a backstop in case an event is dropped. We also use it
  // to detect when the focused window title changes within the same app
  // (which the switch event won't fire for). Paused entirely while the
  // window is hidden in the tray so we don't burn GPU/CPU on work the
  // user can't see; resumed the moment the window reappears.
  $effect(() => {
    if (!isLockinMode) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (!isLockinMode || showLockinScreen || Date.now() < snoozeUntil) {
        timer = setTimeout(tick, 3000);
        return;
      }
      if (typeof document === "undefined" || document.hidden) {
        // Window is in the tray — wait until it's visible again.
        timer = setTimeout(tick, 1000);
        return;
      }
      try {
        const [appName, originalAppName, windowTitle] = await invoke<[string, string, string]>("get_current_app");
        if (!appName || appName === lastCheckedApp) {
          // noop
        } else {
          lastCheckedApp = appName;
          await evaluateLockin(appName, originalAppName ?? appName, windowTitle);
        }
      } catch (e) { /* ignore */ }
      timer = setTimeout(tick, 3000);
    };
    tick();
    return () => { if (timer) clearTimeout(timer); };
  });

  // ─── Scroll Reset ───
  $effect(() => {
    const _path = page.url.pathname;
    if (mainEl) mainEl.scrollTop = 0;
  });

  // ─── Backup Settings Sync (initial + on change) ───
  $effect(() => {
    const loc = $settings.backupLocation;
    if (loc) {
      invoke("set_backup_location", { path: loc }).catch(console.error);
    }
  });

  // ─── Lock-in Mode Sync (initial + on change) ───
  // Mirrors the lockinMode boolean to the Rust tracker so the
  // in-tray evaluator knows whether to fire. The tracker can't
  // see the frontend's localStorage, hence the mirror.
  $effect(() => {
    const mode = $settings.lockinMode === true;
    invoke("set_lockin_mode_kv", { enabled: mode }).catch(console.error);
  });

  // ─── Locks Sync (initial + on change) ───
  // The locks live in localStorage. The Rust tracker needs them
  // in SQLite (`lockin_locks` mirror) to evaluate title-based
  // locks while the webview is destroyed. The store's
  // `syncLocksToRust` does the actual work — we just trigger it
  // on every change AND on initial mount (which is why this
  // $effect runs eagerly).
  $effect(() => {
    // Touch the reactive value so $effect re-runs on change.
    const _ = $state.snapshot(locksStore.locks);
    import("$lib/locksStore.svelte").then(({ syncLocksToRust }) =>
      syncLocksToRust()
    ).catch(console.error);
  });

  // ─── Event Listeners ───
  onMount(() => {
    // Hydrate the in-memory lock-in flag from the persisted store on
    // every mount. This is the fix for "close-to-tray then reopen
    // reverts to Normal mode" — the webview is destroyed and recreated
    // with a fresh in-memory state, so we have to re-read from
    // localStorage (which the settings store already did via
    // settings.init()).
    isLockinMode = $settings.lockinMode === true;
    // Keep them in sync if anything else ever flips the persisted
    // flag (e.g. future settings UI).
    const unsubSettings = settings.subscribe((v) => {
      isLockinMode = v.lockinMode === true;
    });

    // Seed the Rust-side lock-in mirrors eagerly so the in-tray
    // evaluator sees the right state on its very first read. The
    // $effects above also keep them in sync on subsequent changes.
    invoke("set_lockin_mode_kv", { enabled: $settings.lockinMode === true })
      .catch(console.error);
    import("$lib/locksStore.svelte").then(({ syncLocksToRust }) =>
      syncLocksToRust()
    ).catch(console.error);

    const setupListeners = async () => {
      // One-time backfill of app_daily_usage from historical activity_sessions
      // (data tracked before the aggregate table existed). Safe & idempotent.
      import("$lib/db").then(({ backfillDailyUsage }) =>
        backfillDailyUsage().then(({ rowsAdded }) => {
          if (rowsAdded > 0) console.log(`DB: backfilled ${rowsAdded} daily-usage rows from history.`);
        }).catch(console.error)
      );

      // Load app display-name renames into the reactive store
      renames.load().catch(console.error);

      // 1s tick: keeps the current-session elapsed counter ticking.
      // Implemented as a self-rescheduling setTimeout so we can pause it
      // entirely when the window is hidden in the tray (we don't even
      // fire the function). The Tauri tracker keeps running regardless.
      let liveTickTimer: ReturnType<typeof setTimeout> | null = null;
      const liveTick = () => {
        liveSession.now = Date.now();
        const tickMs = $settings.cpuUsage === 'low' ? 10000 : ($settings.cpuUsage === 'medium' ? 3000 : 1000);
        liveTickTimer = setTimeout(liveTick, tickMs);
      };
      liveTickTimer = setTimeout(liveTick, 1000);

      // Freeze all CSS animations + transitions when the window is
      // hidden in the tray, so the GPU has nothing to composite.
      // Tailwind's `animate-*` classes + any custom keyframes all stop.
      const applyPausedState = () => {
        if (document.hidden) document.documentElement.setAttribute("data-paused", "");
        else {
          document.documentElement.removeAttribute("data-paused");
          // Force an immediate tick on resume so the live counter
          // doesn't show a stale "X minutes" value for up to 1 second.
          liveSession.now = Date.now();
          if (liveTickTimer) { clearTimeout(liveTickTimer); liveTick(); }
        }
      };
      document.addEventListener("visibilitychange", applyPausedState);
      applyPausedState();

      window.addEventListener("keydown", handleGlobalKey);

      const unlistenActive = await listen("window-active", () => {});

      const unlistenSwitch = await listen("window-switch", async (event) => {
        const appName = (event.payload as any).app_name;
        const originalAppName = (event.payload as any).original_app_name ?? appName;
        const windowTitle = (event.payload as any).title ?? '';
        // Record the start of the *new* session for the live tick.
        liveSession.appName = appName;
        liveSession.start = Date.now();
        window.dispatchEvent(new CustomEvent("lockin-refresh"));

        if (isLockinMode && Date.now() > snoozeUntil && !showLockinScreen) {
          await evaluateLockin(appName, originalAppName, windowTitle);
        }
      });

      // Rust-side in-tray lock-in evaluator fires this event when the
      // webview is alive too — but by then the frontend's
      // `window-switch` listener has usually already handled it. We
      // still wire it up so a block that fires *between* events
      // (e.g. while the user is on a different page) still shows.
      const unlistenBlock = await listen<{
        app_name: string;
        kind: 'category' | 'title';
        tag: string;
        ts_ms: number;
      }>("lockin-blocked", async (event) => {
        if (!isLockinMode || showLockinScreen || Date.now() < snoozeUntil) return;
        const p = event.payload;
        incrementBlockCount();
        lockinAppName = p.app_name;
        lockinKind = p.kind;
        lockinTag = p.tag;
        showLockinScreen = true;
        invoke("show_main_window").catch(console.error);
        invoke("set_main_window_fullscreen", { fullscreen: true }).catch(console.error);
      });

      // Pick up any block that the Rust tracker queued while the
      // webview was destroyed (i.e. close-to-tray). One-shot — the
      // Rust side clears its pending block as soon as we read it.
      try {
        const pending = await invoke<{
          app_name: string;
          kind: 'category' | 'title';
          tag: string;
          ts_ms: number;
        } | null>("consume_lockin_block");
        if (pending && isLockinMode) {
          lockinAppName = pending.app_name;
          lockinKind = pending.kind;
          lockinTag = pending.tag;
          showLockinScreen = true;
          invoke("show_main_window").catch(console.error);
          invoke("set_main_window_fullscreen", { fullscreen: true }).catch(console.error);
        }
      } catch (e) { /* ignore */ }

      return () => {
        if (liveTickTimer) clearTimeout(liveTickTimer);
        document.removeEventListener("visibilitychange", applyPausedState);
        window.removeEventListener("keydown", handleGlobalKey);
        unlistenActive();
        unlistenSwitch();
        unlistenBlock();
      };
    };

    const cleanupPromise = setupListeners();
    settings.init();

    // Decide whether to show the main window on startup.
    // tauri.conf.json sets "visible": false so it starts hidden by default
    // to prevent a white flash. We only keep it hidden if the user enabled
    // "Start minimized" OR if it was launched by the OS autostart (--minimized).
    invoke<string[]>("get_launch_args")
      .then(args => {
        const isOsAutostart = args.includes("--minimized");
        if ($settings.startMinimized || isOsAutostart) {
            // Keep it hidden in tray
            console.log("App started minimized");
        } else {
            invoke("show_main_window").catch(console.error);
        }
      })
      .catch(console.error);

    return () => {
      unsubSettings();
      cleanupPromise.then((cleanup) => cleanup());
      settings.flush();
    };
  });

  const routeToTab: Record<string, string> = {
    "/": "Pulse",
    "/tasks": "Tasks",
    "/planner": "Planner",
    "/locks": "Locks",
    "/settings": "Settings",
    "/about": "About",
  };

  let activeTab = $derived(routeToTab[page.url.pathname] || "Pulse");
</script>

<svelte:head>
  {#if $settings.theme.preset === 'single'}
    {@const color = $settings.theme.singleColor}
    {@html `<style>
      :root {
        --color-accent-blue: var(--color-base-${color}) !important;
        --color-accent-blue-soft: var(--color-base-${color}-soft) !important;
        --color-accent-red: var(--color-base-${color}) !important;
        --color-accent-red-soft: var(--color-base-${color}-soft) !important;
        --color-accent-green: var(--color-base-${color}) !important;
        --color-accent-green-soft: var(--color-base-${color}-soft) !important;
        --color-accent-yellow: var(--color-base-${color}) !important;
        --color-accent-yellow-soft: var(--color-base-${color}-soft) !important;
        --color-accent-purple: var(--color-base-${color}) !important;
        --color-accent-purple-soft: var(--color-base-${color}-soft) !important;
        --color-accent-orange: var(--color-base-${color}) !important;
        --color-accent-orange-soft: var(--color-base-${color}-soft) !important;
        --color-accent-cyan: var(--color-base-${color}) !important;
        --color-accent-cyan-soft: var(--color-base-${color}-soft) !important;
        --color-accent-pink: var(--color-base-${color}) !important;
        --color-accent-pink-soft: var(--color-base-${color}-soft) !important;
      }
    </style>`}
  {:else if $settings.theme.preset === 'white'}
    {@html `<style>
      :root {
        /* Invert UI Backgrounds (Warm Eye-Comfort White) */
        --color-canvas: #f5f5f4 !important;
        --color-surface: #fafaf9 !important;
        --color-surface-elevated: #e7e5e4 !important;
        --color-surface-card: #fafaf9 !important;
        --color-button-fg: #fafaf9 !important;

        /* Invert Typography */
        --color-ink: #09090b !important;
        --color-body: #3f3f46 !important;
        --color-charcoal: #52525b !important;
        --color-mute: #71717a !important;
        --color-ash: #a1a1aa !important;
        --color-stone: #d4d4d8 !important;
        --color-on-dark: #000000 !important;
        --color-on-dark-mute: rgba(0, 0, 0, 0.72) !important;

        /* Invert Borders */
        --color-hairline: #e4e4e7 !important;
        --color-hairline-soft: rgba(0, 0, 0, 0.05) !important;
        --color-hairline-strong: rgba(0, 0, 0, 0.12) !important;

        /* Invert Primary Button */
        --color-primary: #000000 !important;
        --color-primary-pressed: #27272a !important;
        --color-on-primary: #ffffff !important;

        /* Keep default colorful accents for visibility on light backgrounds */
      }
    </style>`}
  {:else if $settings.theme.preset === 'custom'}
    {@html `<style>
      :root {
        --color-accent-blue: var(--color-base-${$settings.theme.customMapping.primaryUI}) !important;
        --color-accent-blue-soft: var(--color-base-${$settings.theme.customMapping.primaryUI}-soft) !important;
        --color-accent-cyan: var(--color-base-${$settings.theme.customMapping.rangeTotal}) !important;
        --color-accent-cyan-soft: var(--color-base-${$settings.theme.customMapping.rangeTotal}-soft) !important;
        --color-accent-pink: var(--color-base-${$settings.theme.customMapping.appsUsed}) !important;
        --color-accent-pink-soft: var(--color-base-${$settings.theme.customMapping.appsUsed}-soft) !important;
        --color-accent-green: var(--color-base-${$settings.theme.customMapping.tasksLeft}) !important;
        --color-accent-green-soft: var(--color-base-${$settings.theme.customMapping.tasksLeft}-soft) !important;
        --color-accent-yellow: var(--color-base-${$settings.theme.customMapping.productive}) !important;
        --color-accent-yellow-soft: var(--color-base-${$settings.theme.customMapping.productive}-soft) !important;
        --color-accent-red: var(--color-base-${$settings.theme.lockinModeColor}) !important;
        --color-accent-red-soft: var(--color-base-${$settings.theme.lockinModeColor}-soft) !important;
      }
    </style>`}
  {/if}
</svelte:head>

<div class="relative flex h-screen overflow-hidden bg-canvas text-body font-sans">

  <!-- ─── Edge Hover Zone (wider + clickable) ─── -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    role="button"
    tabindex="-1"
    aria-label="Open sidebar"
    onmouseenter={() => isSidebarOpen = true}
    onclick={() => isSidebarOpen = true}
    onkeydown={() => isSidebarOpen = true}
    class="fixed top-0 left-0 w-3 h-screen z-[200] cursor-pointer"
  ></div>



  <Sidebar {activeTab} bind:isOpen={isSidebarOpen} />
  <Titlebar />

  <!-- ─── Main Content ─── -->
  <main bind:this={mainEl} class="w-full h-full overflow-y-auto relative bg-canvas">
    <!-- Mode Toggle -->
    <div class="fixed top-10 sm:top-11 left-1/2 -translate-x-1/2 z-[100] flex p-1 bg-surface border border-hairline rounded-full animate-slide-up w-[260px] sm:w-[300px]">
      <div class="relative flex w-full">
        <div
          class="absolute top-0 bottom-0 rounded-full"
          style="
            left: {isLockinMode ? '50%' : '0%'};
            right: {isLockinMode ? '0%' : '50%'};
            background-color: {isLockinMode ? `var(--color-accent-${$settings.theme.lockinModeColor}-soft)` : 'var(--color-hairline-soft)'};
            border: 1px solid {isLockinMode ? `var(--color-accent-${$settings.theme.lockinModeColor})` : 'var(--color-hairline)'};
            transition-property: left, right, background-color, border-color;
            transition-duration: {isLockinMode ? '450ms, 300ms, 400ms, 400ms' : '300ms, 450ms, 400ms, 400ms'};
            transition-timing-function: {isLockinMode 
              ? 'cubic-bezier(0.5,0,0.5,1.5), ease-out, ease, ease' 
              : 'ease-out, cubic-bezier(0.5,0,0.5,1.5), ease, ease'};
          "
        ></div>

        <button
          onclick={() => { isLockinMode = false; settings.update((s) => ({ ...s, lockinMode: false })); }}
          class="relative flex-1 py-2 text-[11px] sm:text-caption-sm font-bold tracking-[0.15em] uppercase transition-colors duration-500 z-10 cursor-pointer {!isLockinMode ? 'text-ink' : 'text-mute hover:text-ink'}"
        >
          Normal
        </button>

        <button
          onclick={() => { isLockinMode = true; settings.update((s) => ({ ...s, lockinMode: true })); }}
          class="relative flex-1 py-2 text-[11px] sm:text-caption-sm font-bold tracking-[0.15em] uppercase transition-colors duration-500 z-10 cursor-pointer {isLockinMode ? '' : 'text-mute hover:text-ink'}"
          style="{isLockinMode ? `color: var(--color-accent-${$settings.theme.lockinModeColor})` : ''}"
        >
          Lock-in
        </button>
      </div>
    </div>

    <div class="relative z-10 p-6 sm:p-8 pt-24 sm:pt-26 w-full">
      {@render children()}
    </div>
  </main>

  {#if showLockinScreen}
    <LockinOverlay
      appName={lockinDisplayName}
      kind={lockinKind}
      tag={lockinTag}
      onDismiss={() => {
        showLockinScreen = false;
        invoke("set_main_window_fullscreen", { fullscreen: false }).catch(console.error);
        // Short snooze (5s) so the user can switch apps. If they
        // don't switch, the Rust tracker re-fires the block on its
        // next 3s tick — the block is unmissable.
        const until = Date.now() + 5_000;
        snoozeUntil = until;
        invoke("set_lockin_snooze", { untilMs: until }).catch(console.error);
      }}
      onSnooze={() => {
        showLockinScreen = false;
        // 60s explicit snooze for "I really need to do this thing
        // real quick". After that, the block can fire again.
        const until = Date.now() + 60_000;
        snoozeUntil = until;
        invoke("set_main_window_fullscreen", { fullscreen: false }).catch(console.error);
        invoke("set_lockin_snooze", { untilMs: until }).catch(console.error);
      }}
    />
  {/if}

  {#if showFastAdd}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
    <div class="fixed inset-0 bg-black/70 z-[300] flex items-center justify-center p-4 animate-fade-in" onclick={(e) => { if (e.target === e.currentTarget) showFastAdd = false; }}>
      <div class="card rounded-2xl w-full max-w-md p-8 shadow-2xl animate-slide-up relative">
        <h2 class="text-heading-xl mb-6 text-ink font-bold flex justify-between items-center">
          Fast Add Task
          <span class="text-caption-sm text-mute font-normal bg-surface-elevated px-2 py-1 rounded-md">Press Esc to cancel</span>
        </h2>
        <form onsubmit={submitFastAdd} class="space-y-4">
          <input
            type="text"
            bind:value={fastAddTitle}
            class="w-full card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 py-3 text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-green transition-colors font-medium"
            placeholder="What needs to be done today?"
            required
            use:focusFastAdd
          />
          <textarea
            bind:value={fastAddNotes}
            class="w-full card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 py-3 text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-green transition-colors min-h-[80px] resize-none"
            placeholder="Optional notes..."
          ></textarea>
          <div class="flex items-center gap-3">
            <select bind:value={fastAddPriority} class="flex-1 h-12 card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 text-body-md text-ink focus:outline-none focus:!border-accent-green transition-colors cursor-pointer">
              <option value="low" class="bg-surface">Low</option>
              <option value="medium" class="bg-surface">Medium</option>
              <option value="high" class="bg-surface">High</option>
              <option value="extreme" class="bg-surface">Extreme</option>
            </select>
            <button type="submit" class="gpu px-6 h-12 rounded-xl bg-accent-green text-canvas hover:bg-green-400 transition-colors text-body-strong cursor-pointer shadow-sm">
              Add Task
            </button>
          </div>
        </form>
      </div>
    </div>
  {/if}
</div>

<style>
  :global(body) {
    margin: 0;
    padding: 0;
    overflow: hidden;
  }
</style>
