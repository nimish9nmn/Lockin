<script lang="ts">
  import { Sparkles, Target, Info, GitBranch, Globe } from '@lucide/svelte';
  import { openUrl } from '@tauri-apps/plugin-opener';
</script>

<div class="w-full px-6 sm:px-8 py-8 space-y-10 pb-24">
  <section class="animate-slide-up">
    <span class="font-bold text-caption-md uppercase tracking-wider text-mute block mb-1">About</span>
    <h2 class="text-heading-lg font-bold text-ink mb-4">Built by Nimish</h2>
    <p class="text-body-md text-mute">
      I built this because I want focus, discipline, and deep work to feel practical, visual, and possible in real life.
    </p>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8">
      <div class="p-5 rounded-xl border border-hairline bg-surface-elevated/30 flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <Sparkles size={16} class="text-ink" />
          <span class="text-body-strong font-bold text-ink">About Me</span>
        </div>
        <p class="text-caption-sm text-mute leading-relaxed">
          I spend my time learning through video editing, motion design, coding, and development. I like building things that feel clean, useful, and real, and I want my work to keep getting better across every field I care about.
        </p>
      </div>
      
      <div class="p-5 rounded-xl border border-hairline bg-surface-elevated/30 flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <Target size={16} class="text-ink" />
          <span class="text-body-strong font-bold text-ink">Why I Made This</span>
        </div>
        <p class="text-caption-sm text-mute leading-relaxed">
          This is the first app I'm launching open-source. I made this for people who want to do meaningful work but drift or struggle to stay consistent. I want this app to help you see where your time goes, get back on track faster, and build stronger focus without feeling heavy.
        </p>
      </div>
    </div>

    <div class="mt-4 p-5 rounded-xl border border-hairline bg-surface-elevated/30 flex flex-col gap-3">
      <div class="flex items-center gap-2">
        <Info size={16} class="text-ink" />
        <span class="text-body-strong font-bold text-ink">Find Me Online</span>
      </div>
      <p class="text-caption-sm text-mute">
        You can follow the project, check updates, and open the public pages right from here.
      </p>
      <div class="flex items-center gap-3 mt-1">
        <button type="button" onclick={() => openUrl('https://github.com/nimishnaman/lockin')} class="px-4 py-2.5 bg-surface-elevated hover:bg-surface-elevated/80 border border-hairline rounded-lg text-body-sm font-medium text-ink transition-colors flex items-center gap-2 cursor-pointer">
          <GitBranch size={16} /> GitHub
        </button>
        <button type="button" onclick={() => openUrl('https://nimishnaman.com')} class="px-4 py-2.5 bg-surface-elevated hover:bg-surface-elevated/80 border border-hairline rounded-lg text-body-sm font-medium text-ink transition-colors flex items-center gap-2 cursor-pointer">
          <Globe size={16} /> Website
        </button>
      </div>
    </div>
  </section>
</div>