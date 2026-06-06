<script lang="ts">
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import type { UnlistenFn } from "@tauri-apps/api/event";
  import { X, Minus, Square, Copy } from "@lucide/svelte";
  import { onMount } from "svelte";

  let isMaximized = $state(false);
  let isAlwaysOnTop = $state(false);
  let unlisten: UnlistenFn;

  async function toggleAlwaysOnTop() {
    try {
      const appWindow = getCurrentWindow();
      isAlwaysOnTop = !isAlwaysOnTop;
      await appWindow.setAlwaysOnTop(isAlwaysOnTop);
    } catch (e) {
      console.error("Always on top error:", e);
      isAlwaysOnTop = !isAlwaysOnTop;
    }
  }

  async function toggleMaximize() {
    try {
      const appWindow = getCurrentWindow();
      await appWindow.toggleMaximize();
      isMaximized = await appWindow.isMaximized();
    } catch (e) {
      console.error("Maximize error:", e);
    }
  }

  async function minimize() {
    try {
      const appWindow = getCurrentWindow();
      await appWindow.minimize();
    } catch (e) {
      console.error("Minimize error:", e);
    }
  }

  async function close() {
    try {
      const appWindow = getCurrentWindow();
      await appWindow.close();
    } catch (e) {
      console.error("Close error:", e);
    }
  }

  onMount(() => {
    const setup = async () => {
      try {
        const appWindow = getCurrentWindow();
        isMaximized = await appWindow.isMaximized();
        unlisten = await appWindow.onResized(async () => {
          isMaximized = await appWindow.isMaximized();
        });
      } catch (e) {
        console.error("Titlebar setup error:", e);
      }
    };
    
    setup();

    return () => {
      if (unlisten) unlisten();
    };
  });
</script>

<div class="fixed top-0 left-0 right-0 h-12 z-[500] flex items-center justify-end select-none pointer-events-none">
  <!-- Drag Region -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div 
    data-tauri-drag-region
    class="absolute top-0 bottom-0 left-16 right-[180px] pointer-events-auto cursor-default"
  ></div>

  <!-- Window Controls -->
  <div class="flex items-center gap-1 pr-2 pointer-events-auto relative z-20">
    <button 
      type="button"
      onclick={toggleAlwaysOnTop}
      class="w-10 h-10 flex items-center justify-center rounded-lg transition-all duration-200 cursor-pointer
      {isAlwaysOnTop 
        ? 'bg-accent-blue/15 text-accent-blue shadow-[0_0_8px_rgba(87,193,255,0.2)]' 
        : 'text-white/30 hover:text-white/60 hover:bg-white/5'}"
      title="Always on Top"
    >
      <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill={isAlwaysOnTop ? "currentColor" : "none"} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>
    </button>
    <button 
      type="button"
      onclick={minimize}
      class="w-10 h-10 flex items-center justify-center rounded-lg text-white/30 hover:text-white/60 hover:bg-white/5 transition-all duration-200 cursor-pointer"
    >
      <Minus size={16} strokeWidth={2.5} />
    </button>
    <button 
      type="button"
      onclick={toggleMaximize}
      class="w-10 h-10 flex items-center justify-center rounded-lg text-white/30 hover:text-white/60 hover:bg-white/5 transition-all duration-200 cursor-pointer"
    >
      {#if isMaximized}
        <Copy size={14} strokeWidth={2.5} />
      {:else}
        <Square size={14} strokeWidth={2.5} />
      {/if}
    </button>
    <button 
      type="button"
      onclick={close}
      class="w-10 h-10 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400 hover:bg-rose-500/10 transition-all duration-200 cursor-pointer"
    >
      <X size={16} strokeWidth={2.5} />
    </button>
  </div>
</div>
