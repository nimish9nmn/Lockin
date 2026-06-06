<script lang="ts">
  import { onMount } from "svelte";
  import { getSummary, getStats, setCategory, getTrackingHistory, getAllAppTotals, getAppDailyHistory, type TimeRange } from "$lib/db";
  import { liveSession } from "$lib/liveSession.svelte";
  import { taskStore } from "$lib/tasksStore.svelte";
  import { renames } from "$lib/renamesStore.svelte";
  import { settings } from "$lib/settingsStore";
  import { Clock, LayoutGrid, CheckCircle2, Zap, History, TrendingUp, TrendingDown, Minus, Pencil, RotateCcw, Check, X, Calendar, Activity, ShieldAlert } from "@lucide/svelte";
  import RollingText from "$lib/components/RollingText.svelte";
  import { blockCountStore } from "$lib/blockCountStore.svelte";

  let activities: { app_name: string; count: number; category: string }[] = $state([]);
  let history: { app_name: string; window_title: string; start_time: string; duration: number | null }[] = $state([]);
  let stats = $state({ total_seconds: 0, app_count: 0, productive_seconds: 0 });
  let leftContainerHeight = $state(0);
  let selectedRange: TimeRange = $state('today');
  let dateInputEl: HTMLInputElement | undefined = $state();
  let isPickedDate = $derived(/^\d{4}-\d{2}-\d{2}$/.test(selectedRange));
  let pickedDateLabel = $derived(isPickedDate ? selectedRange : '');

  // Animated tabs state
  let rangePrevIndex = $state(0);
  const rangeOptions: { label: string, value: TimeRange }[] = [
    { label: 'Today', value: 'today' },
    { label: 'Yesterday', value: 'yesterday' },
    { label: 'Week', value: 'week' },
    { label: 'Month', value: 'month' },
    { label: 'Year', value: 'year' },
    { label: '5Y', value: '5y' }
  ];
  let rangeActiveIndex = $derived(rangeOptions.findIndex(o => o.value === selectedRange));
  let rangeButtonEls = $state<(HTMLElement | null)[]>([]);
  let rangeContainerWidth = $state(0);
  let rangeActiveRect = $derived.by(() => {
    const _w = rangeContainerWidth;
    const el = rangeButtonEls[rangeActiveIndex];
    if (!el || !el.offsetParent) return null;
    return {
      left: el.offsetLeft,
      right: el.offsetLeft + el.offsetWidth,
      top: el.offsetTop,
      height: el.offsetHeight
    };
  });

  function openDatePicker() {
    if (dateInputEl?.showPicker) {
      dateInputEl.showPicker();
    } else {
      dateInputEl?.click();
    }
  }

  function onDateChange(e: Event) {
    const v = (e.currentTarget as HTMLInputElement).value;
    if (v) selectedRange = v;
  }

  function clearPickedDate() {
    selectedRange = 'today';
  }

  // Friendly format: "2025-09-15" -> "Sep 15, 2025" for the active chip
  let pickedDatePretty = $derived.by(() => {
    if (!isPickedDate) return '';
    const [y, m, d] = selectedRange.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  });

  let mounted = $state(false);

  // ─── Live Clock ───
  let now: Date = $state(new Date());

  let clockTime = $derived.by(() => {
    const h = now.getHours();
    const m = now.getMinutes();
    const s = now.getSeconds();

    let hoursStr = '';
    let ampm = '';

    if ($settings.clockFormat === '24h') {
      hoursStr = String(h).padStart(2, '0');
    } else {
      const hh = h % 12 || 12;
      hoursStr = String(hh).padStart(2, '0');
      ampm = h >= 12 ? 'PM' : 'AM';
    }

    return {
      hours: hoursStr,
      minutes: String(m).padStart(2, '0'),
      seconds: String(s).padStart(2, '0'),
      ampm
    };
  });

  let dateString = $derived(
    now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  );

  let greeting = $derived.by(() => {
    const h = now.getHours();
    if (h >= 5 && h < 12) return 'Good Morning';
    if (h >= 12 && h < 17) return 'Good Afternoon';
    if (h >= 17 && h < 21) return 'Good Evening';
    return 'Good Night';
  });

  // Productivity score: ratio of productive seconds to total seconds (0-100)
  let productivityScore = $derived.by(() => {
    if (stats.total_seconds === 0) return 0;
    return Math.round((stats.productive_seconds / stats.total_seconds) * 100);
  });

  // SVG ring constants
  const RING_RADIUS = 58;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  let ringOffset = $derived(RING_CIRCUMFERENCE - (productivityScore / 100) * RING_CIRCUMFERENCE);

  let contextMenu = $state({ show: false, x: 0, y: 0, appName: '' });
  let contextMenuTotal = $state<number | null>(null);
  let contextMenuEditing = $state(false);
  let contextMenuRenameValue = $state('');
  let renameInputEl: HTMLInputElement | undefined = $state();

  // Top apps with all-time totals + recent history
  let topAppsAllTime = $state<{ app_name: string; total_seconds: number; category: string; last_seen: string | null }[]>([]);
  let topAppsTrend = $state<Record<string, { date: string; seconds: number }[]>>({});
  let contextMenuTrend = $state<{ date: string; seconds: number }[]>([]);
  let contextMenuTrendLoading = $state(false);

  function formatDuration(seconds: number) {
    seconds = Math.floor(seconds);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  async function loadData() {
    try {
      const [act, st, hist, totals] = await Promise.all([
        getSummary(selectedRange).catch(() => []),
        getStats(selectedRange).catch(() => ({ total_seconds: 0, app_count: 0, productive_seconds: 0 })),
        getTrackingHistory(20).catch(() => []),
        getAllAppTotals().catch(() => [])
      ]);
      activities = act;
      stats = st;
      history = hist;
      topAppsAllTime = totals.slice(0, 3);
    } catch (e) {
      console.error("LOAD ERROR:", e);
    }
  }

  async function loadAppTrend(appName: string) {
    contextMenuTrendLoading = true;
    try {
      contextMenuTrend = await getAppDailyHistory(appName, 30);
    } catch {
      contextMenuTrend = [];
    } finally {
      contextMenuTrendLoading = false;
    }
  }

  async function updateCategory(cat: string) {
    if (!contextMenu.appName) return;
    await setCategory(contextMenu.appName, cat);
    contextMenu.show = false;
    await loadData();
  }

  // Estimated context menu dimensions (w-72 = 288px, approx height)
  const MENU_W = 292;
  const MENU_H = 420;

  function handleContextMenu(e: MouseEvent, appName: string) {
    e.preventDefault();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = e.clientX + MENU_W > vw ? Math.max(0, vw - MENU_W - 4) : e.clientX;
    const y = e.clientY + MENU_H > vh ? Math.max(0, vh - MENU_H - 4) : e.clientY;
    contextMenu = { show: true, x, y, appName };
    contextMenuEditing = false;
    contextMenuRenameValue = renames.displayName(appName);
    const total = topAppsAllTime.find(t => t.app_name === appName);
    contextMenuTotal = total ? total.total_seconds : null;
    loadAppTrend(appName);
  }

  function toggleRename() {
    if (contextMenuEditing) {
      commitRename();
    } else {
      contextMenuRenameValue = renames.displayName(contextMenu.appName);
      contextMenuEditing = true;
      queueMicrotask(() => {
        renameInputEl?.focus();
        renameInputEl?.select();
      });
    }
  }

  async function commitRename() {
    if (!contextMenu.appName) return;
    await renames.set(contextMenu.appName, contextMenuRenameValue);
    contextMenuEditing = false;
  }

  function cancelRename() {
    contextMenuEditing = false;
  }

  async function resetCurrentName() {
    if (!contextMenu.appName) return;
    await renames.reset(contextMenu.appName);
    contextMenuEditing = false;
  }

  function dismissContextMenu(e: MouseEvent) {
    // Don't dismiss if the click was inside the context menu itself.
    const target = e.target as HTMLElement | null;
    if (target && target.closest('[data-context-menu]')) return;
    contextMenu.show = false;
    contextMenuEditing = false;
  }

  function closeContextMenuOnScroll() {
    if (contextMenu.show) {
      contextMenu.show = false;
      contextMenuEditing = false;
    }
  }

  onMount(() => {
    loadData();
    window.addEventListener("lockin-refresh", loadData);
    window.addEventListener("click", dismissContextMenu);
    window.addEventListener("wheel", closeContextMenuOnScroll, { passive: true });
    window.addEventListener("scroll", closeContextMenuOnScroll, { passive: true, capture: true });

    setTimeout(() => mounted = true, 50);

    return () => {
      window.removeEventListener("lockin-refresh", loadData);
      window.removeEventListener("click", dismissContextMenu);
      window.removeEventListener("wheel", closeContextMenuOnScroll);
      window.removeEventListener("scroll", closeContextMenuOnScroll, { capture: true });
    };
  });

  $effect(() => {
    if (!mounted) return;
    const tickMs = $settings.cpuUsage === 'low' ? 10000 : ($settings.cpuUsage === 'medium' ? 3000 : 1000);
    const clockInterval = setInterval(() => {
      now = new Date();
    }, tickMs);

    const dataInterval = setInterval(loadData, 10000);

    return () => {
      clearInterval(clockInterval);
      clearInterval(dataInterval);
    };
  });

  let lastLoadedRange: TimeRange | null = null;
  $effect(() => {
    if (selectedRange && selectedRange !== lastLoadedRange) {
      lastLoadedRange = selectedRange;
      loadData();
    }
  });

  // Calculate bar percentages
  let barSegments = $derived.by(() => {
    const total = activities.reduce((acc, a) => acc + a.count, 0);
    if (total === 0) return [];
    
    const topApps = [];
    let otherCount = 0;

    for (const a of activities) {
      const percentage = (a.count / total) * 100;
      // Keep distinct if it's among the first 8 and >= 3% of total time
      if (topApps.length < 8 && percentage >= 3.0) {
        topApps.push(a);
      } else {
        otherCount += a.count;
      }
    }

    const bgClasses = [
      'bg-accent-blue',
      'bg-accent-purple',
      'bg-accent-pink',
      'bg-accent-red',
      'bg-accent-orange',
      'bg-accent-yellow',
      'bg-accent-green',
      'bg-accent-cyan'
    ];

    const segments = topApps.map((a, i) => ({
      name: a.app_name,
      percentage: (a.count / total) * 100,
      bgClass: bgClasses[i % bgClasses.length],
      durationStr: formatDuration(a.count)
    }));

    if (otherCount > 0) {
      segments.push({
        name: 'Other',
        percentage: (otherCount / total) * 100,
        bgClass: bgClasses[topApps.length % bgClasses.length],
        durationStr: formatDuration(otherCount)
      });
    }

    return segments;
  });

  // Category color helpers
  function categoryDotColor(category: string): string {
    if (category === 'productive') return 'bg-accent-green';
    if (category === 'unproductive') return 'bg-accent-red';
    return 'bg-stone';
  }

  function categoryLabel(category: string): string {
    if (category === 'productive') return 'Productive';
    if (category === 'unproductive') return 'Unproductive';
    return 'Neutral';
  }

  let scoreColor = $derived(
    productivityScore < 30 ? `var(--color-base-${$settings.theme.lockinModeColor})` :
    productivityScore < 60 ? 'var(--color-accent-yellow)' :
    'var(--color-accent-blue)'
  );

  // Helpers for tasks left calculation
  function toDateStr(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  let tasksLeftCount = $derived.by(() => {
    const topPending = taskStore.tasks.filter(t => !t.parentId && !t.deletedAt && !t.done);
    if (!topPending.length) return "0";
    
    if (/^\d{4}-\d{2}-\d{2}$/.test(selectedRange)) {
      return topPending.filter(t => t.dateStr <= selectedRange).length.toString();
    }

    switch (selectedRange) {
      case 'today':
      case 'yesterday': {
        const d = new Date();
        if (selectedRange === 'yesterday') d.setDate(d.getDate() - 1);
        const targetStr = toDateStr(d);
        return topPending.filter(t => t.dateStr <= targetStr).length.toString();
      }
      case 'week': {
        const d = new Date();
        const diff = (d.getDay() === 0 ? -6 : 1 - d.getDay());
        d.setDate(d.getDate() + diff + 6); // End of week
        return topPending.filter(t => t.dateStr <= toDateStr(d)).length.toString();
      }
      case 'month': {
        const d = new Date();
        d.setMonth(d.getMonth() + 1, 0); // End of month
        return topPending.filter(t => t.dateStr <= toDateStr(d)).length.toString();
      }
      case 'year': {
        const d = new Date();
        d.setMonth(11, 31); // End of year
        return topPending.filter(t => t.dateStr <= toDateStr(d)).length.toString();
      }
      case '5y':
      default:
        return topPending.length.toString();
    }
  });
</script>

<div class="space-y-8 pb-10 relative font-sans pt-2">

  <!-- ═══════════════════════════════════════════════════ -->
  <!-- 1. PREMIUM CLOCK HERO SECTION                      -->
  <!-- ═══════════════════════════════════════════════════ -->
  <div class="card rounded-2xl p-8 md:p-10 animate-slide-up overflow-hidden relative">
    <!-- Subtle radial glow background -->
    <div class="absolute inset-0 pointer-events-none opacity-40" style="background: radial-gradient(ellipse at 30% 50%, var(--color-accent-blue-soft) 0%, transparent 60%);"></div>
    
    <div class="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-8">
      <!-- Left: Clock + Greeting -->
      <div class="flex flex-col items-center lg:items-start text-center lg:text-left gap-3">
        <!-- Greeting -->
        <span class="text-body-lg text-mute tracking-wide">{greeting}</span>

        <!-- Time Display -->
        <div class="flex items-baseline gap-1">
          <span class="text-display-xl text-ink tabular-nums font-display">
            {clockTime.hours}<span class="{$settings.cpuUsage === 'default' ? 'animate-pulse-glow' : ''}">:</span>{clockTime.minutes}
          </span>
          <div class="flex items-baseline ml-2 gap-1.5">
            <span class="text-heading-sm text-accent-blue font-mono tabular-nums">{clockTime.seconds}</span>
            {#if clockTime.ampm}
              <span class="text-caption-sm text-mute uppercase tracking-widest">{clockTime.ampm}</span>
            {/if}
          </div>
        </div>

        <!-- Date -->
        <span class="text-body-md text-ash tracking-wide">{dateString}</span>

        <!-- Live current-session ticker -->
        {#if liveSession.hasSession}
          <div class="mt-2 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-accent-blue-soft border border-accent-blue/30 animate-slide-up">
            <span class="relative flex h-2 w-2">
              <span class="absolute inline-flex h-full w-full rounded-full bg-accent-blue opacity-75 {$settings.cpuUsage === 'default' ? 'animate-ping' : ''}"></span>
              <span class="relative inline-flex rounded-full h-2 w-2 bg-accent-blue"></span>
            </span>
            <Activity size={12} class="text-accent-blue" />
            <span class="text-caption-sm text-ink font-medium">{renames.displayName(liveSession.appName)}</span>
            <span class="text-caption-sm text-accent-blue font-mono tabular-nums font-semibold">
              {Math.floor(liveSession.elapsed / 60)}m {liveSession.elapsed % 60}s
            </span>
          </div>
        {/if}
      </div>

      <!-- Right: Productivity Score Ring -->
      <div class="flex flex-col items-center gap-3">
        <div class="relative w-[140px] h-[140px]">
          <svg viewBox="0 0 140 140" class="w-full h-full -rotate-90">
            <!-- Background ring -->
            <circle
              cx="70" cy="70" r={RING_RADIUS}
              fill="none"
              stroke="var(--color-hairline-strong)"
              stroke-width="6"
            />
            <!-- Score ring -->
            <circle
              cx="70" cy="70" r={RING_RADIUS}
              fill="none"
              stroke={scoreColor}
              stroke-width="6"
              stroke-linecap="round"
              stroke-dasharray={RING_CIRCUMFERENCE}
              stroke-dashoffset={mounted ? ringOffset : RING_CIRCUMFERENCE}
              class="transition-all duration-[2000ms] ease-out"
            />
          </svg>
          <!-- Center label -->
          <div class="absolute inset-0 flex flex-col items-center justify-center">
            <span class="text-display-md text-ink font-display">{productivityScore}</span>
            <span class="text-caption-sm text-mute uppercase tracking-widest -mt-1">Score</span>
          </div>
        </div>
        <span class="text-caption-sm text-ash uppercase tracking-widest">Productivity</span>
      </div>
    </div>
  </div>


  <!-- ═══════════════════════════════════════════════════ -->
  <!-- 2. STATS CARDS                                     -->
  <!-- ═══════════════════════════════════════════════════ -->
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
    {#each [
      { glow: 'glow-cyan', accent: 'text-accent-cyan', accentBg: 'bg-accent-cyan-soft', icon: Clock, label: 'Range Total', value: formatDuration(stats.total_seconds), sub: 'Screen time in period' },
      { glow: 'glow-pink', accent: 'text-accent-pink', accentBg: 'bg-accent-pink-soft', icon: LayoutGrid, label: 'Apps Used', value: Math.floor(stats.app_count).toString(), sub: 'Unique applications' },
      { glow: 'glow-green', accent: 'text-accent-green', accentBg: 'bg-accent-green-soft', icon: CheckCircle2, label: 'Tasks Left', value: tasksLeftCount, sub: 'Pending objectives' },
      { glow: 'glow-yellow', accent: 'text-accent-yellow', accentBg: 'bg-accent-yellow-soft', icon: Zap, label: 'Productive', value: formatDuration(stats.productive_seconds), sub: 'Time on focus apps' }
    ] as card, i}
      <div
        class="card {card.glow} rounded-xl p-6 flex flex-col h-full animate-slide-up"
        style="animation-delay: {100 + i * 75}ms;"
      >
        <!-- Icon + label -->
        <div class="flex items-center gap-3 mb-5">
          <div class="w-9 h-9 rounded-lg {card.accentBg} flex items-center justify-center">
            <card.icon size={18} strokeWidth={1.8} class="{card.accent}" />
          </div>
          <span class="text-caption-sm uppercase tracking-wider text-mute">{card.label}</span>
        </div>
        <!-- Value -->
        <div class="text-display-lg text-ink mb-1 leading-tight flex items-start flex-1">
          <RollingText text={card.value} />
        </div>
        <!-- Sub label -->
        <div class="text-body-sm text-ash mt-auto pt-3">{card.sub}</div>
      </div>
    {/each}
  </div>


  <!-- ═══════════════════════════════════════════════════ -->
  <!-- 3. ACTIVITY DISTRIBUTION + 4. DETAILED BREAKDOWN   -->
  <!-- ═══════════════════════════════════════════════════ -->
  <div class="flex flex-col lg:flex-row gap-6 items-stretch">

    <!-- Left: Activity Distribution -->
    <div 
      class="w-full lg:w-2/3 card rounded-2xl p-6 sm:p-8 flex flex-col animate-slide-up delay-200"
      bind:clientHeight={leftContainerHeight}
    >
      <h2 class="text-heading-xl text-ink mb-6">Activity Distribution</h2>

      <!-- Large Horizontal Proportional Bar -->
      <div class="w-full h-[56px] flex bg-surface-elevated/50 group/bar rounded-xl border border-hairline-soft overflow-hidden">
        {#each barSegments as seg, i}
          <div
            class="h-full relative transition-all duration-[700ms] ease-out opacity-100 group-hover/bar:opacity-30 hover:!opacity-100 hover:scale-y-110 hover:shadow-2xl cursor-crosshair z-0 hover:z-20 group/seg shrink-0 {seg.bgClass} {($settings.theme.preset !== 'default' && $settings.theme.preset !== 'white') ? 'border-r-2 border-surface-card last:border-r-0' : ''}"
            style="width: {mounted ? `calc(${seg.percentage}% + ${i === barSegments.length - 1 ? 5 : 0}px)` : '0%'};"
            title="{renames.displayName(seg.name)}: {seg.durationStr} ({seg.percentage.toFixed(1)}%){renames.isRenamed(seg.name) ? ` (was: ${seg.name})` : ''}"
          >
            {#if seg.percentage > 3}
              <div class="absolute inset-0 flex items-center justify-center opacity-0 group-hover/seg:opacity-100 transition-opacity pointer-events-none">
                <span class="text-caption-sm text-ink bg-surface px-2.5 py-1 rounded-lg truncate max-w-[95%] whitespace-nowrap border border-hairline">
                  {renames.displayName(seg.name)} • {seg.durationStr}
                </span>
              </div>
            {/if}
          </div>
        {/each}
        {#if barSegments.length === 0}
          <div class="w-full h-full flex items-center justify-center text-ash text-body-sm italic">
            No activity data for this period
          </div>
        {/if}
      </div>

      <!-- Time Range -->
      <div class="mt-6 flex flex-wrap items-center gap-2">
        <div class="relative flex flex-wrap gap-1 p-1 rounded-xl card !bg-surface-elevated/30 inline-flex" bind:clientWidth={rangeContainerWidth}>
          {#if rangeActiveRect && rangeActiveIndex !== -1}
            {@const isMovingRight = rangeActiveIndex >= rangePrevIndex}
            <div
              class="absolute rounded-lg bg-primary shadow-sm z-0"
              style="
                top: {rangeActiveRect.top}px;
                height: {rangeActiveRect.height}px;
                left: {rangeActiveRect.left}px;
                right: {rangeContainerWidth - rangeActiveRect.right}px;
                transition-property: left, right, top, height;
                transition-duration: {isMovingRight ? '500ms, 300ms, 300ms, 300ms' : '300ms, 500ms, 300ms, 300ms'};
                transition-timing-function: {isMovingRight 
                  ? 'cubic-bezier(0.34,1.56,0.64,1), ease-out, ease, ease' 
                  : 'ease-out, cubic-bezier(0.34,1.56,0.64,1), ease, ease'};
              "
            ></div>
          {/if}

          {#each rangeOptions as opt, i}
            <button
              bind:this={rangeButtonEls[i]}
              onclick={() => { rangePrevIndex = rangeActiveIndex === -1 ? i : rangeActiveIndex; selectedRange = opt.value; }}
              class="relative z-10 px-4 py-1.5 rounded-lg text-body-sm transition-colors duration-200
              {selectedRange === opt.value
                ? 'text-on-primary'
                : 'bg-transparent text-mute hover:text-ink hover:bg-surface-card/60'}"
            >
              {opt.label}
            </button>
          {/each}
        </div>

        <!-- Date picker: jump to any specific day (works for past, today, future; future returns 0) -->
        <input
          type="date"
          bind:this={dateInputEl}
          onchange={onDateChange}
          max="2099-12-31"
          class="absolute opacity-0 pointer-events-none w-0 h-0"
          tabindex="-1"
          aria-hidden="true"
        />
        <button
          type="button"
          onclick={openDatePicker}
          class="px-3 py-1.5 rounded-lg text-body-sm transition-all duration-200 flex items-center gap-1.5
            {isPickedDate
              ? 'bg-accent-blue-soft text-accent-blue border border-accent-blue/40'
              : 'bg-transparent text-mute hover:text-ink hover:bg-surface-card/60 border border-hairline'}"
          title="Jump to a specific day (any date since you started tracking)"
        >
          <Calendar size={13} strokeWidth={2.2} />
          <span class="font-mono">
            {isPickedDate ? pickedDatePretty : 'Pick date'}
          </span>
          {#if isPickedDate}
            <span
              role="button"
              tabindex="0"
              onclick={(e) => { e.stopPropagation(); clearPickedDate(); }}
              onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clearPickedDate(); } }}
              class="ml-0.5 -mr-1 w-4 h-4 rounded-sm flex items-center justify-center hover:bg-accent-blue/20 cursor-pointer"
              title="Clear and go back to Today"
            >
              <X size={10} strokeWidth={2.5} />
            </span>
          {/if}
        </button>
      </div>

      <!-- Top Apps mini-list (all-time totals) -->
      {#if topAppsAllTime.length > 0}
        <div class="mt-8 pt-6 border-t border-hairline-soft">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-heading-md text-ink">Top Apps · All Time</h3>
            <span class="text-caption-sm text-mute uppercase tracking-wider">Since first install</span>
          </div>
          <div class="space-y-1.5">
            {#each topAppsAllTime as app, i}
              <div
                class="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-surface-elevated/40 border border-hairline-soft hover:bg-surface-card/40 transition-colors cursor-pointer"
                oncontextmenu={(e) => handleContextMenu(e, app.app_name)}
              >
                <span class="w-5 text-caption-sm font-mono text-mute text-center">{i + 1}</span>
                <span class="w-2 h-2 rounded-full flex-shrink-0 {categoryDotColor(app.category)}"></span>
                <span class="text-body-md text-ink truncate flex-1" title={renames.isRenamed(app.app_name) ? `Original: ${app.app_name}` : app.app_name}>
                  {renames.displayName(app.app_name)}
                </span>
                <span class="text-caption-sm text-mute">{categoryLabel(app.category)}</span>
                <span class="font-mono text-body-sm text-ink tabular-nums">{formatDuration(app.total_seconds)}</span>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      <!-- Blocker trigger count -->
      <div class="mt-4 flex items-center gap-3 px-3 py-2.5 rounded-lg bg-accent-red-soft/30 border border-accent-red/20">
        <div class="w-7 h-7 rounded-md bg-accent-red-soft flex items-center justify-center flex-shrink-0">
          <ShieldAlert size={15} class="text-accent-red" />
        </div>
        <div class="flex-1 min-w-0">
          <div class="text-caption-sm text-mute uppercase tracking-wider">Blocker Triggered Today</div>
          <div class="text-body-md text-ink font-semibold tabular-nums">
            {blockCountStore.count} {blockCountStore.count === 1 ? 'time' : 'times'}
          </div>
        </div>
        {#if blockCountStore.count > 0}
          <div class="flex gap-0.5">
            {#each Array(Math.min(blockCountStore.count, 8)) as _}
              <div class="w-1.5 h-4 rounded-sm bg-accent-red/60"></div>
            {/each}
            {#if blockCountStore.count > 8}
              <div class="w-1.5 h-4 rounded-sm bg-accent-red/30"></div>
            {/if}
          </div>
        {/if}
      </div>
    </div>

    <!-- Right: Detailed Breakdown Sidebar -->
    <div class="w-full lg:w-1/3 animate-slide-up delay-300 flex">
      <div 
        class="card rounded-2xl p-6 flex flex-col w-full"
        style="{leftContainerHeight ? `max-height: ${leftContainerHeight}px;` : ''}"
      >
        <h2 class="text-heading-xl mb-5 text-ink">Breakdown</h2>

        <div 
          class="flex-1 min-h-0 overflow-y-auto px-1 pb-8 custom-scrollbar space-y-0.5"
          style="-webkit-mask-image: linear-gradient(to bottom, black 85%, transparent 100%); mask-image: linear-gradient(to bottom, black 85%, transparent 100%);"
        >
          {#each activities.slice(0, 50) as app}
            <div
              oncontextmenu={(e) => handleContextMenu(e, app.app_name)}
              class="px-3 py-2.5 rounded-lg flex items-center justify-between group cursor-pointer transition-colors duration-200 w-full box-border bg-transparent hover:bg-surface-card/50"
            >
              <div class="flex items-center gap-3 min-w-0 flex-1 mr-3">
                <!-- Category dot -->
                <span class="w-2 h-2 rounded-full flex-shrink-0 {categoryDotColor(app.category)}"></span>
                <div class="flex flex-col min-w-0">
                  <span class="text-body-md text-ink truncate" title={renames.isRenamed(app.app_name) ? `Original: ${app.app_name}` : app.app_name}>
                    {renames.displayName(app.app_name)}
                  </span>
                  <span class="text-caption-sm text-ash">{categoryLabel(app.category)}</span>
                </div>
              </div>
              <div class="text-right flex-shrink-0">
                <div class="font-mono text-body-sm text-body tabular-nums">
                  {formatDuration(app.count)}
                </div>
              </div>
            </div>
          {/each}
          {#if activities.length === 0}
            <p class="text-center text-ash text-body-sm italic py-10">No activities tracked yet...</p>
          {/if}
        </div>
      </div>
    </div>
  </div>


  <!-- ═══════════════════════════════════════════════════ -->
  <!-- 5. TRACKING HISTORY                                -->
  <!-- ═══════════════════════════════════════════════════ -->
  <div class="card rounded-2xl p-6 sm:p-8 animate-slide-up delay-400">
    <div class="flex items-center gap-4 mb-6">
      <div class="w-10 h-10 rounded-xl bg-accent-purple-soft flex items-center justify-center">
        <History size={20} strokeWidth={1.8} class="text-accent-purple" />
      </div>
      <div>
        <h2 class="text-heading-lg text-ink">Tracking History</h2>
        <p class="text-caption-sm text-ash mt-0.5 uppercase tracking-wider">Chronological activity log</p>
      </div>
    </div>

    <div class="overflow-hidden rounded-xl border border-hairline-soft">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="border-b border-hairline bg-surface-elevated/40">
            <th class="px-5 py-3 text-caption-sm text-ash uppercase tracking-wider font-medium">Time</th>
            <th class="px-5 py-3 text-caption-sm text-ash uppercase tracking-wider font-medium">Application</th>
            <th class="px-5 py-3 text-caption-sm text-ash uppercase tracking-wider font-medium">Window Title</th>
            <th class="px-5 py-3 text-caption-sm text-ash uppercase tracking-wider font-medium text-right">Duration</th>
          </tr>
        </thead>
        <tbody>
          {#each history as item, i}
            <tr class="group transition-colors duration-200 hover:bg-surface-card/40 {i % 2 === 0 ? 'bg-transparent' : 'bg-surface-elevated/20'}">
              <td class="px-5 py-3 font-mono text-caption-md text-mute whitespace-nowrap tabular-nums">{item.start_time}</td>
              <td class="px-5 py-3 text-body-sm text-ink font-medium whitespace-nowrap">{item.app_name}</td>
              <td class="px-5 py-3 text-body-sm text-ash truncate max-w-xs">{item.window_title}</td>
              <td class="px-5 py-3 text-right font-mono text-caption-md text-body tabular-nums">
                {item.duration !== null ? formatDuration(item.duration) : 'Active...'}
              </td>
            </tr>
          {/each}
          {#if history.length === 0}
            <tr>
              <td colspan="4" class="px-5 py-10 text-center text-ash text-body-sm italic">
                No tracking history yet...
              </td>
            </tr>
          {/if}
        </tbody>
      </table>
    </div>
  </div>
</div>


<!-- ═══════════════════════════════════════════════════ -->
<!-- CONTEXT MENU                                       -->
<!-- ═══════════════════════════════════════════════════ -->
{#if contextMenu.show}
  <div
    data-context-menu
    class="fixed z-[100] w-72 py-2 rounded-xl card border border-hairline-strong shadow-2xl"
    style="left: {contextMenu.x}px; top: {contextMenu.y}px"
    onclick={(e) => e.stopPropagation()}
    onmousedown={(e) => e.stopPropagation()}
  >
    <div class="px-4 py-2 border-b border-hairline mb-1">
      <div class="flex items-center justify-between gap-2">
        <div class="text-caption-sm text-ash uppercase tracking-widest">Set Category</div>
        <button
          type="button"
          onclick={toggleRename}
          class="w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer
            {contextMenuEditing
              ? 'text-accent-green bg-accent-green-soft hover:bg-accent-green-soft/70'
              : 'text-ash hover:text-accent-blue hover:bg-accent-blue-soft'}"
          aria-label={contextMenuEditing ? "Confirm rename" : "Rename app"}
          title={contextMenuEditing ? "Confirm (Enter)" : "Rename"}
        >
          {#if contextMenuEditing}
            <Check size={14} strokeWidth={2.8} />
          {:else}
            <Pencil size={12} strokeWidth={2.2} />
          {/if}
        </button>
      </div>

      {#if contextMenuEditing}
        <input
          bind:this={renameInputEl}
          bind:value={contextMenuRenameValue}
          onkeydown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
            else if (e.key === 'Escape') { e.preventDefault(); cancelRename(); }
          }}
          class="mt-1.5 w-full px-2 py-1 rounded-md bg-surface text-body-sm text-ink border border-hairline-strong focus:border-accent-blue focus:outline-none"
          placeholder={contextMenu.appName}
        />
      {:else}
        <div class="text-body-sm text-ink font-semibold mt-0.5 truncate" title={renames.isRenamed(contextMenu.appName) ? `Original: ${contextMenu.appName}` : contextMenu.appName}>
          {renames.displayName(contextMenu.appName)}
        </div>
        {#if renames.isRenamed(contextMenu.appName)}
          <button
            type="button"
            onclick={resetCurrentName}
            class="mt-1 text-caption-sm text-mute hover:text-accent-blue flex items-center gap-1 transition-colors"
            title="Reset to original name"
          >
            <RotateCcw size={11} /> <span>Reset to "{contextMenu.appName}"</span>
          </button>
        {/if}
      {/if}

      {#if contextMenuTotal !== null}
        <div class="text-caption-sm text-mute mt-1 font-mono">Total: {formatDuration(contextMenuTotal)}</div>
      {/if}
    </div>
    <button
      onclick={() => updateCategory('productive')}
      class="w-full px-4 py-2.5 text-left text-body-sm flex items-center gap-3 transition-colors hover:bg-surface-card/60 text-ink"
    >
      <TrendingUp size={15} class="text-accent-green" /> <span>Productive</span>
    </button>
    <button
      onclick={() => updateCategory('neutral')}
      class="w-full px-4 py-2.5 text-left text-body-sm flex items-center gap-3 transition-colors hover:bg-surface-card/60 text-ink"
    >
      <Minus size={15} class="text-stone" /> <span>Neutral</span>
    </button>
    <button
      onclick={() => updateCategory('unproductive')}
      class="w-full px-4 py-2.5 text-left text-body-sm flex items-center gap-3 transition-colors hover:bg-surface-card/60 text-ink"
    >
      <TrendingDown size={15} class="text-accent-red" /> <span>Unproductive</span>
    </button>
    {#if contextMenuTrend.length > 0}
      {@const trendMax = Math.max(...contextMenuTrend.map(t => t.seconds), 1)}
      <div class="px-4 pt-2 pb-3 border-t border-hairline mt-1">
        <div class="text-caption-sm text-ash uppercase tracking-widest mb-2">Last 30 days</div>
        <div class="flex items-end gap-0.5 h-10">
          {#each contextMenuTrend as t}
            <div
              class="flex-1 rounded-sm bg-accent-blue/60 min-w-[2px]"
              style="height: {Math.max(2, (t.seconds / trendMax) * 100)}%"
              title="{t.date}: {formatDuration(t.seconds)}"
            ></div>
          {/each}
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 5px;
  }
  .custom-scrollbar::-webkit-scrollbar-track {
    background: transparent;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: var(--color-hairline-soft);
    border-radius: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb:hover {
    background: var(--color-hairline-strong);
  }
</style>
