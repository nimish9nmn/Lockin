<script lang="ts">
  import {
    Activity,
    CheckSquare,
    CalendarDays,
    Lock,
    Settings,
    Info,
    X,
  } from "@lucide/svelte";
  import { onMount } from "svelte";

  let {
    activeTab = "Pulse",
    isOpen = $bindable(false),
  }: {
    activeTab?: string;
    isOpen?: boolean;
  } = $props();

  const menus = [
    { name: "Pulse", icon: Activity, href: "/", accent: "accent-blue" },
    { name: "Tasks", icon: CheckSquare, href: "/tasks", accent: "accent-green" },
    { name: "Planner", icon: CalendarDays, href: "/planner", accent: "accent-yellow" },
    { name: "Locks", icon: Lock, href: "/locks", accent: "accent-red" },
    { name: "Settings", icon: Settings, href: "/settings", accent: "accent-purple" },
    { name: "About", icon: Info, href: "/about", accent: "accent-cyan" },
  ] as const;

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) isOpen = false;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
</script>

<!-- Backdrop overlay -->
{#if isOpen}
  <button
    aria-label="Close sidebar"
    class="fixed inset-0 z-[55] h-full w-full cursor-default bg-black/70 transition-opacity duration-300"
    onclick={() => (isOpen = false)}
  ></button>
{/if}

<!-- Sidebar -->
<aside
  onmouseleave={() => (isOpen = false)}
  class="fixed top-0 left-0 z-[60] flex h-screen w-72 flex-col bg-surface border-r border-hairline transition-transform duration-300
    {isOpen ? 'translate-x-0' : '-translate-x-full'}"
>
  <!-- Inner container -->
  <div class="flex h-full flex-col overflow-hidden rounded-r-2xl">
    <!-- ─── Header ─── -->
    <div class="px-8 pt-10 pb-2 animate-slide-up flex items-start justify-between">
      <div>
        <h1 class="text-display-md text-ink select-none">LOCKIN</h1>
        <p class="text-caption-md mt-1.5 uppercase tracking-[0.2em] text-mute">
          Deep Work Engine
        </p>
      </div>
    </div>

    <!-- Separator -->
    <div class="mx-6 my-4 h-px bg-hairline"></div>

    <!-- ─── Navigation ─── -->
    <nav class="flex-1 space-y-0.5 overflow-y-auto px-3">
      {#each menus as menu, i}
        {@const isActive = activeTab === menu.name}
        <a
          href={menu.href}
          onclick={() => (isOpen = false)}
          class="flex items-center gap-3.5 rounded-xl px-4 py-3 transition-colors duration-200 animate-slide-up
            {isActive
              ? 'bg-accent-blue-soft text-ink'
              : 'text-mute hover:text-body hover:bg-white/5'}"
          style="animation-delay: {100 + i * 60}ms"
        >
          <!-- Icon -->
          <menu.icon
            size={22}
            strokeWidth={isActive ? 2.2 : 1.8}
            class={isActive ? "text-accent-blue" : "text-stone"}
          />

          <!-- Label -->
          <span class="text-body-md font-medium">
            {menu.name}
          </span>
        </a>
      {/each}
    </nav>

    <!-- ─── Footer ─── -->
    <div class="mx-3 mb-4 mt-2 animate-slide-up delay-400">
      <div class="bg-surface-elevated border border-hairline rounded-xl px-4 py-3">
        <div class="flex items-center justify-between">
          <span class="text-caption-sm text-stone font-mono">v4.2.0</span>
        </div>
      </div>
    </div>
  </div>
</aside>
