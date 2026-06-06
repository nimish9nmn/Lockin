<script lang="ts">
  import { page } from '$app/state';
</script>

<div class="fixed inset-0 flex flex-col items-center justify-center bg-canvas p-10 z-[9999]">
  <h1 class="text-3xl text-accent-red font-bold mb-4">Error Boundary Reached!</h1>
  <p class="text-white text-xl bg-red-900/50 p-4 rounded-xl border border-red-500 font-mono">
    {page.error?.message}
  </p>
  <pre class="text-stone text-sm mt-4 p-4 bg-black rounded-lg max-w-full overflow-auto">
    {(page.error as any)?.stack ?? ''}
  </pre>
</div>
