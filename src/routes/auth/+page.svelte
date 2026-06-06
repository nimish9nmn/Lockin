<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";

  let loading = $state(false);

  async function login() {
    loading = true;
    // Simulate Google Login
    setTimeout(() => {
      localStorage.setItem("lockin_auth", "true");
      goto("/");
    }, 2000);
  }
</script>

<div class="fixed inset-0 bg-black z-[100] flex items-center justify-center p-6">
  <div class="absolute inset-0 bg-gradient-to-tr from-blue-600/20 via-transparent to-purple-600/20 pointer-events-none"></div>
  
  <div class="w-full max-w-md bg-zinc-900 border border-zinc-800 p-10 rounded-[2.5rem] shadow-2xl relative overflow-hidden text-center">
    <div class="mb-8">
      <h1 class="text-5xl font-black tracking-tighter mb-2">LOCKIN</h1>
      <p class="text-zinc-500 text-sm">Focus. Track. Achieve.</p>
    </div>

    <div class="space-y-6">
      <h2 class="text-2xl font-bold">Welcome Back</h2>
      <p class="text-zinc-400 text-sm leading-relaxed">
        Sign in to synchronize your productivity data, tasks, and settings across your devices.
      </p>

      <button 
        onclick={login}
        disabled={loading}
        class="w-full flex items-center justify-center space-x-3 bg-white text-black hover:bg-zinc-200 font-bold py-4 rounded-2xl transition-all active:scale-[0.98] disabled:opacity-50"
      >
        {#if loading}
          <div class="w-5 h-5 border-2 border-black/20 border-t-black rounded-full animate-spin"></div>
          <span>Connecting...</span>
        {:else}
          <svg class="w-5 h-5" viewBox="0 0 24 24">
            <path fill="currentColor" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="currentColor" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="currentColor" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
            <path fill="currentColor" d="M12 5.38c1.62 0 3.06.56 4.21 1.66l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
          </svg>
          <span>Sign in with Google</span>
        {/if}
      </button>

      <div class="pt-4">
        <button class="text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
          Continue Offline (Local Only)
        </button>
      </div>
    </div>
  </div>
</div>
