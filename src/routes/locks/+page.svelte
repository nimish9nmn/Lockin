<script lang="ts">
  import { locksStore, addLock, deleteLock, describeLockTag } from "$lib/locksStore.svelte";
  import { renames } from "$lib/renamesStore.svelte";
  import { getAllAppTotals } from "$lib/db";
  import { onMount } from "svelte";
  import { Plus, Trash2, Lock, Tag, AppWindow, ShieldAlert } from "@lucide/svelte";

  let newAppName = $state("");
  let newTag = $state("");
  let knownApps = $state<string[]>([]);

  onMount(async () => {
    try {
      const totals = await getAllAppTotals();
      knownApps = totals.map(t => renames.displayName(t.app_name)).sort((a, b) => a.localeCompare(b));
    } catch (e) {
      console.error("Locks: failed to load known apps:", e);
    }
  });

  function handleAdd(e: Event) {
    e.preventDefault();
    if (!newAppName.trim() || !newTag.trim()) return;
    addLock(newAppName.trim(), newTag.trim());
    newAppName = "";
    newTag = "";
  }

  // Sort/unique so newly renamed apps surface in the datalist predictably.
  let appSuggestions = $derived(
    Array.from(new Set(knownApps)).sort((a, b) => a.localeCompare(b))
  );

  let formError = $derived(
    newAppName.trim() && newTag.trim()
      ? ""
      : !newAppName.trim() && !newTag.trim()
      ? ""
      : !newAppName.trim()
      ? "App name is required"
      : "At least one tag is required"
  );
</script>

<div class="space-y-6">
  <header class="animate-slide-up">
    <h1 class="text-heading-xl text-ink flex items-center gap-3">
      <Lock size={28} class="text-accent-red" /> Locks
    </h1>
    <p class="text-body-sm text-mute mt-1">
      Block specific pages inside specific apps. The lock fires (fullscreen + alert sound) when the renamed app name matches and any of the tags appear in the window title.
    </p>
  </header>

  <!-- Add form -->
  <div class="card rounded-2xl p-6 animate-slide-up" style="animation-delay: 50ms;">
    <h2 class="text-heading-md text-ink mb-4">Add a lock</h2>
    <form onsubmit={handleAdd} class="space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label for="lock-app" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">
            App name
          </label>
          <input
            id="lock-app"
            type="text"
            list="known-apps"
            bind:value={newAppName}
            placeholder="e.g. Brave Browser"
            class="w-full h-11 px-4 card !bg-surface-elevated/50 !border-hairline-strong rounded-xl text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-red transition-colors"
            autocomplete="off"
          />
          <datalist id="known-apps">
            {#each appSuggestions as name}
              <option value={name}></option>
            {/each}
          </datalist>
          <p class="text-caption-sm text-mute mt-1.5">
            Use the <em>renamed</em> app name (the one shown in Pulse) if you've renamed it.
          </p>
        </div>
        <div>
          <label for="lock-tag" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">
            Block tags
          </label>
          <input
            id="lock-tag"
            type="text"
            bind:value={newTag}
            placeholder="YouTube, Instagram, Reels"
            class="w-full h-11 px-4 card !bg-surface-elevated/50 !border-hairline-strong rounded-xl text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-red transition-colors"
            autocomplete="off"
          />
          <p class="text-caption-sm text-mute mt-1.5">
            Comma-separated. Blocks if <em>any</em> tag appears in the window title.
          </p>
        </div>
      </div>
      <div class="flex items-center justify-between pt-2">
        <div class="text-caption-sm text-accent-yellow min-h-[1rem]">{formError}</div>
        <button
          type="submit"
          disabled={!newAppName.trim() || !newTag.trim()}
          class="px-5 h-10 rounded-xl bg-accent-red text-white font-semibold flex items-center gap-2 transition-all duration-200 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <Plus size={16} strokeWidth={2.5} />
          <span>Add Lock</span>
        </button>
      </div>
    </form>
  </div>

  <!-- Lock list -->
  <div class="card rounded-2xl p-6 animate-slide-up" style="animation-delay: 100ms;">
    <div class="flex items-center justify-between mb-4">
      <h2 class="text-heading-md text-ink">Active locks</h2>
      <span class="text-caption-sm text-mute font-mono">
        {locksStore.locks.length} {locksStore.locks.length === 1 ? 'lock' : 'locks'}
      </span>
    </div>

    {#if locksStore.locks.length === 0}
      <div class="py-10 flex flex-col items-center justify-center text-mute text-center">
        <ShieldAlert size={36} strokeWidth={1.4} class="mb-3 opacity-60" />
        <p class="text-body-md">No locks yet.</p>
        <p class="text-caption-sm mt-1">Add a lock above to start blocking.</p>
      </div>
    {:else}
      <div class="space-y-2">
        {#each locksStore.locks as lock (lock.id)}
          <div class="flex items-center gap-3 p-3 rounded-xl bg-surface-elevated/50 border border-hairline hover:border-hairline-strong transition-colors group">
            <div class="flex items-center gap-2.5 flex-shrink-0 min-w-0 max-w-[40%]">
              <AppWindow size={16} class="text-accent-red flex-shrink-0" />
              <span class="text-body-md text-ink font-medium truncate" title={lock.appName}>
                {lock.appName}
              </span>
            </div>
            <span class="text-mute flex-shrink-0">›</span>
            <div class="flex items-center gap-2 flex-1 min-w-0">
              <Tag size={14} class="text-accent-yellow flex-shrink-0" />
              <span class="text-body-sm text-mute truncate" title={lock.tag}>
                {describeLockTag(lock.tag)}
              </span>
            </div>
            <button
              type="button"
              onclick={() => deleteLock(lock.id)}
              class="w-8 h-8 rounded-lg flex items-center justify-center text-mute hover:text-accent-red hover:bg-accent-red-soft transition-all cursor-pointer flex-shrink-0 opacity-50 group-hover:opacity-100"
              aria-label="Delete lock"
              title="Delete"
            >
              <Trash2 size={15} />
            </button>
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>
