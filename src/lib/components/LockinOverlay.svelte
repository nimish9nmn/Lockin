<script lang="ts">
  import { settings } from "$lib/settingsStore";
  import { mimeFromName } from "$lib/audio";
  import { ShieldAlert, VolumeX } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";

  let { appName = '', kind = 'category' as 'category' | 'title' | '', tag = '', onDismiss, onSnooze } = $props<{
    appName?: string;
    kind?: 'category' | 'title' | '';
    tag?: string;
    onDismiss: () => void;
    onSnooze: () => void;
  }>();

  let audioElem: HTMLAudioElement | undefined;
  let audioUrl: string | null = null;
  let audioBlocked = $state(false);
  let pulseScale = $state(1);

  async function tryStartAudio() {
    if (audioElem || !$settings.lockinAudio) return;
    try {
      const bytes = (await invoke("read_file", { name: $settings.lockinAudio })) as number[];
      const blob = new Blob([new Uint8Array(bytes)], { type: mimeFromName($settings.lockinAudio) });
      audioUrl = URL.createObjectURL(blob);
      const a = new Audio(audioUrl);
      a.loop = true;
      audioElem = a;
      await a.play();
      audioBlocked = false;
    } catch (e) {
      console.warn("Audio play blocked; waiting for user gesture:", e);
      audioBlocked = true;
    }
  }

  function onOverlayClick() {
    if (audioBlocked && audioElem) {
      audioElem.play()
        .then(() => { audioBlocked = false; })
        .catch((e) => console.warn("Still blocked:", e));
    }
  }

  onMount(() => {
    invoke("force_fullscreen").catch(console.error);
    console.info("Lock-in overlay shown for:", $settings.lockinAudio ?? "(no audio)");

    tryStartAudio();

    const onGesture = () => {
      if (audioBlocked) tryStartAudio();
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);

    const pulseInterval = setInterval(() => {
      pulseScale = 1.08;
      setTimeout(() => pulseScale = 1, 600);
    }, 1200);

    return () => {
      clearInterval(pulseInterval);
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
      if (audioElem) {
        audioElem.pause();
        audioElem.currentTime = 0;
        audioElem.src = "";
      }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      invoke("unforce_fullscreen").catch(() => {});
    };
  });
</script>

<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions a11y_interactive_supports_focus -->
<div
  class="fixed inset-0 z-[9999] flex flex-col items-center justify-center p-8 animate-fade-in overflow-hidden"
  role="alertdialog"
  aria-modal="true"
  tabindex="-1"
  onclick={onOverlayClick}
>
  <div class="absolute inset-0" style="background-color: color-mix(in srgb, var(--color-base-{$settings.theme.lockinModeColor}) 15%, #050505);"></div>

  <div class="relative flex flex-col items-center text-center max-w-3xl z-10" style="transform: scale(1.12);">
    <div
      class="w-28 h-28 rounded-full flex items-center justify-center mb-10 transition-transform duration-500 ease-out border"
      style="transform: scale({pulseScale}); background-color: var(--color-base-{$settings.theme.lockinModeColor}-soft); border-color: var(--color-base-{$settings.theme.lockinModeColor});"
    >
      <ShieldAlert size={56} strokeWidth={1.2} style="color: var(--color-base-{$settings.theme.lockinModeColor});" />
    </div>

    <h1 class="text-[4.5rem] sm:text-[6.5rem] font-black text-white leading-none tracking-tighter mb-8" style="font-family: 'Outfit', 'Inter', sans-serif;">
      {$settings.lockinMessage || "LOCK IN."}
    </h1>

    <p class="text-heading-sm text-white/60 mb-8 max-w-lg mx-auto font-medium">
      {#if kind === 'title'}
        You opened a blocked page{#if appName} in <span class="text-white font-semibold">{appName}</span>{/if}: <span class="text-white font-semibold">{tag}</span>. Stay focused.
      {:else}
        You switched to an unproductive application{#if appName}, <span class="text-white font-semibold">{appName}</span>{/if}. Stay focused.
      {/if}
    </p>

    {#if audioBlocked}
      <p class="text-caption-md text-white/50 mb-8 flex items-center gap-2 font-medium">
        <VolumeX size={14} /> Click anywhere to enable alert sound
      </p>
    {:else}
      <div class="mb-8"></div>
    {/if}

    <div class="flex flex-col sm:flex-row items-center gap-5 w-full justify-center">
      <button
        onclick={onDismiss}
        class="gpu w-full sm:w-auto px-12 py-4 text-white text-heading-sm font-bold rounded-2xl transition-all duration-300 cursor-pointer hover:brightness-110"
        style="background-color: var(--color-base-{$settings.theme.lockinModeColor});"
      >
        OK, I'm back.
      </button>
      <button
        onclick={onSnooze}
        class="w-full sm:w-auto px-10 py-4 text-white/60 text-heading-sm font-semibold rounded-2xl border border-white/20 hover:text-white hover:border-white/40 hover:bg-white/10 transition-colors duration-300 cursor-pointer"
      >
        Give me 10 sec
      </button>
    </div>
  </div>
</div>

