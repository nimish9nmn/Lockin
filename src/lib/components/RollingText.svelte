<script lang="ts">
  import { onMount } from "svelte";

  let { text } = $props<{ text: string }>();
  let groups = $derived(text.split(' '));
  let mounted = $state(false);

  onMount(() => {
    // Slight delay to allow CSS transitions to trigger on mount
    setTimeout(() => {
      mounted = true;
    }, 50);
  });
</script>

<div class="flex flex-wrap items-center gap-[0.25em]">
  {#each groups as group, gIndex}
    <div class="flex flex-nowrap items-center">
      {#each group.split('') as char, i}
        {#if /[0-9]/.test(char)}
          <div 
            class="inline-flex flex-col h-[1.2em] relative justify-start overflow-hidden"
            style="mask-image: linear-gradient(to bottom, transparent, black 15%, black 85%, transparent); -webkit-mask-image: linear-gradient(to bottom, transparent, black 15%, black 85%, transparent);"
          >
            <div 
              class="flex flex-col transition-transform duration-[2000ms]" 
              style="transform: translateY(calc(-10% * {mounted ? parseInt(char) : 0})); transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);"
            >
              {#each [0,1,2,3,4,5,6,7,8,9] as n}
                <div class="h-[1.2em] flex items-center justify-center">{n}</div>
              {/each}
            </div>
          </div>
        {:else}
          <div class="inline-flex h-[1.2em] items-center justify-center">{char}</div>
        {/if}
      {/each}
    </div>
  {/each}
</div>
