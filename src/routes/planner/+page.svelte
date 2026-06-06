<script lang="ts">
  import { CalendarDays, ChevronLeft, ChevronRight, Clock, CheckCircle2, Circle, Plus, X, CheckSquare, Calendar, Trash2, BarChart3 } from "@lucide/svelte";
  import { Plane, Calendar as CalIcon, Gift, Dumbbell, Coffee, Briefcase, Heart, Music, Home, Car, AlertCircle, Utensils, BookOpen, Monitor, Star } from "@lucide/svelte";
  import { taskStore, toggleTask, addTask, eventStore, addEvent, deleteEvent } from "$lib/tasksStore.svelte";
  import { getDateRangeSummary, getDateRangeStats } from "$lib/db";
  import { renames } from "$lib/renamesStore.svelte";
  import { onMount } from "svelte";

  const EVENT_ICONS: Record<string, any> = {
    "Star": Star, "Plane": Plane, "CalIcon": CalIcon, "Gift": Gift,
    "Dumbbell": Dumbbell, "Coffee": Coffee, "Briefcase": Briefcase,
    "Heart": Heart, "Music": Music, "Home": Home, "Car": Car,
    "AlertCircle": AlertCircle, "Utensils": Utensils, "BookOpen": BookOpen, "Monitor": Monitor,
  };

  function focusInput(node: HTMLElement) {
    setTimeout(() => node.focus(), 50);
  }

  let showModal = $state(false);
  let newTaskTitle = $state("");
  let newTaskNotes = $state("");
  let newTaskPriority: "low" | "medium" | "high" | "extreme" = $state("medium");

  let showEventModal = $state(false);
  let newEventTitle = $state("");
  let newEventNotes = $state("");
  let newEventIcon = $state("Star");
  let newEventColor = $state("text-accent-blue");

  function handleAddTask(e: Event) {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    for (const d of selectedDates) {
      addTask(newTaskTitle, d, newTaskPriority, newTaskNotes);
    }
    newTaskTitle = "";
    newTaskNotes = "";
    newTaskPriority = "medium";
    showModal = false;
  }

  function handleAddEvent(e: Event) {
    e.preventDefault();
    if (!newEventTitle.trim()) return;
    for (const d of selectedDates) {
      addEvent(newEventTitle, d, newEventIcon, newEventColor, newEventNotes);
    }
    newEventTitle = "";
    newEventNotes = "";
    newEventIcon = "Star";
    newEventColor = "text-accent-blue";
    showEventModal = false;
  }

  let currentDate = $state(new Date());

  // Selection
  const todayStr = new Date().toISOString().split('T')[0];
  let selectedDates = $state<string[]>([todayStr]);
  let lastSelectedDate = $state<string>(todayStr);
  let isDragging = $state(false);

  let contextMenu = $state({ show: false, x: 0, y: 0, dateStr: '' });

  // ─── Analytics modal ───
  let showAnalyticsModal = $state(false);
  let analyticsLoading = $state(false);
  let analyticsData = $state<{ app_name: string; total_seconds: number; category: string }[]>([]);
  let analyticsStats = $state({ total_seconds: 0, app_count: 0, productive_seconds: 0 });

  function openAnalytics() {
    contextMenu.show = false;
    showAnalyticsModal = true;
  }

  function closeAnalytics() {
    showAnalyticsModal = false;
  }

  $effect(() => {
    if (showAnalyticsModal) {
      loadAnalytics();
    }
  });

  async function loadAnalytics() {
    if (selectedDates.length === 0) {
      analyticsData = [];
      analyticsStats = { total_seconds: 0, app_count: 0, productive_seconds: 0 };
      return;
    }
    analyticsLoading = true;
    try {
      const [summary, stats] = await Promise.all([
        getDateRangeSummary(selectedDates),
        getDateRangeStats(selectedDates)
      ]);
      analyticsData = summary;
      analyticsStats = stats;
    } catch (e) {
      console.error("Planner: loadAnalytics failed:", e);
      analyticsData = [];
      analyticsStats = { total_seconds: 0, app_count: 0, productive_seconds: 0 };
    } finally {
      analyticsLoading = false;
    }
  }

  function formatDuration(seconds: number): string {
    seconds = Math.floor(seconds);
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m}m`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
  }

  function categoryDotColor(category: string): string {
    if (category === 'productive') return 'bg-accent-green';
    if (category === 'unproductive') return 'bg-accent-red';
    return 'bg-stone';
  }

  function categoryBarColor(category: string): string {
    if (category === 'productive') return 'bg-accent-green';
    if (category === 'unproductive') return 'bg-accent-red';
    return 'bg-stone';
  }

  let analyticsDateRangeLabel = $derived.by(() => {
    if (selectedDates.length === 0) return "No dates";
    if (selectedDates.length === 1) {
      const [y, m, d] = selectedDates[0].split('-').map(Number);
      return new Date(y, m - 1, d).toLocaleDateString('en-US', {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
      });
    }
    const sorted = [...selectedDates].sort();
    const [y1, m1, d1] = sorted[0].split('-').map(Number);
    const [y2, m2, d2] = sorted[sorted.length - 1].split('-').map(Number);
    const firstDate = new Date(y1, m1 - 1, d1);
    const lastDate = new Date(y2, m2 - 1, d2);
    const fmtShort = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (firstDate.getFullYear() === lastDate.getFullYear()) {
      return `${selectedDates.length} dates · ${fmtShort(firstDate)} – ${fmtShort(lastDate)}, ${firstDate.getFullYear()}`;
    }
    return `${selectedDates.length} dates · ${fmtShort(firstDate)}, ${firstDate.getFullYear()} – ${fmtShort(lastDate)}, ${lastDate.getFullYear()}`;
  });

  // Tooltip
  let tooltip = $state({ show: false, x: 0, y: 0, notes: '', priority: 'medium' as 'low' | 'medium' | 'high' | 'extreme' });

  function showTooltip(e: MouseEvent, task: any) {
    if (!task.notes) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tooltip = {
      show: true,
      x: rect.left,
      y: rect.bottom + 6,
      notes: task.notes,
      priority: task.priority || 'medium'
    };
  }

  function hideTooltip() {
    tooltip = { ...tooltip, show: false };
  }

  onMount(() => {
    const handleWindowClick = (e: MouseEvent) => {
      // Don't close the context menu if the click was inside it.
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-planner-context-menu]')) return;
      contextMenu.show = false;
    };
    const handleWindowMouseUp = () => (isDragging = false);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showAnalyticsModal) showAnalyticsModal = false;
    };
    const closeOnScroll = () => { contextMenu.show = false; };
    window.addEventListener("click", handleWindowClick);
    window.addEventListener("mouseup", handleWindowMouseUp);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("wheel", closeOnScroll, { passive: true });
    window.addEventListener("scroll", closeOnScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener("click", handleWindowClick);
      window.removeEventListener("mouseup", handleWindowMouseUp);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("wheel", closeOnScroll);
      window.removeEventListener("scroll", closeOnScroll, { capture: true });
    };
  });

  function nextMonth() {
    currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
  }

  function prevMonth() {
    currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
  }

  let daysInMonth = $derived.by(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();
    
    const totalCells = firstDay + daysInCurrentMonth > 35 ? 42 : 35;
    
    return Array.from({ length: totalCells }, (_, i) => {
      const dayOffset = i - firstDay + 1;
      let dStr = "";
      let isCurrent = false;
      let dayNum = 0;

      if (dayOffset <= 0) {
          const d = new Date(year, month - 1, daysInPrevMonth + dayOffset);
          dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          dayNum = daysInPrevMonth + dayOffset;
      } else if (dayOffset > daysInCurrentMonth) {
          const d = new Date(year, month + 1, dayOffset - daysInCurrentMonth);
          dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          dayNum = dayOffset - daysInCurrentMonth;
      } else {
          dStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayOffset).padStart(2, '0')}`;
          isCurrent = true;
          dayNum = dayOffset;
      }
      
      let events = taskStore.tasks.filter(t => t.dateStr === dStr && !t.parentId && !t.deletedAt);
      let plannerEvents = eventStore.events.filter(e => e.dateStr === dStr);
      
      return { current: isCurrent, day: dayNum, dateStr: dStr, events, plannerEvents };
    });
  });

  function handleDateMouseDown(e: MouseEvent, day: any) {
    // Only handle left-button mousedown. Right/middle clicks should not
    // touch the selection — the contextmenu handler will decide what to do.
    if (e.button !== 0) return;

    // Modifier keys (ctrl/shift) keep their existing click-based semantics.
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;

    // Prevent text selection + button focus during drag.
    e.preventDefault();

    isDragging = true;
    selectedDates = [day.dateStr];
    lastSelectedDate = day.dateStr;
  }

  function handleDateMouseEnter(day: any) {
    if (!isDragging) return;
    if (!selectedDates.includes(day.dateStr)) {
      selectedDates.push(day.dateStr);
    }
  }

  function handleDateClick(e: MouseEvent, day: any) {
    if (e.ctrlKey || e.metaKey) {
      if (selectedDates.includes(day.dateStr)) {
        selectedDates = selectedDates.filter(d => d !== day.dateStr);
      } else {
        selectedDates.push(day.dateStr);
      }
      lastSelectedDate = day.dateStr;
    } else if (e.shiftKey) {
      const allDates = daysInMonth.map(d => d.dateStr);
      const startIndex = allDates.indexOf(lastSelectedDate);
      const endIndex = allDates.indexOf(day.dateStr);
      if (startIndex !== -1 && endIndex !== -1) {
        const start = Math.min(startIndex, endIndex);
        const end = Math.max(startIndex, endIndex);
        const range = allDates.slice(start, end + 1);
        for (const d of range) {
          if (!selectedDates.includes(d)) selectedDates.push(d);
        }
      }
      lastSelectedDate = day.dateStr;
    } else {
      // Plain click: mousedown already set the selection. Auto-navigate
      // to the other month only if this was a single, stationary click.
      if (selectedDates.length === 1 && selectedDates[0] === day.dateStr && !day.current) {
        if (day.day > 20) prevMonth(); else nextMonth();
      }
    }
  }

  const PLANNER_MENU_W = 200;
  const PLANNER_MENU_H = 130;

  function handleRightClick(e: MouseEvent, dateStr: string) {
    e.preventDefault();
    if (!selectedDates.includes(dateStr)) {
      selectedDates = [dateStr];
      lastSelectedDate = dateStr;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const x = e.clientX + PLANNER_MENU_W > vw ? Math.max(0, vw - PLANNER_MENU_W - 4) : e.clientX;
    const y = e.clientY + PLANNER_MENU_H > vh ? Math.max(0, vh - PLANNER_MENU_H - 4) : e.clientY;
    contextMenu = { show: true, x, y, dateStr };
  }

  let selectedTasks = $derived(taskStore.tasks
    .filter(t => selectedDates.includes(t.dateStr) && !t.parentId && !t.deletedAt)
    .sort((a, b) => {
      const order = { extreme: 0, high: 1, medium: 2, low: 3 } as const;
      const ap = order[a.priority || 'medium'];
      const bp = order[b.priority || 'medium'];
      if (ap !== bp) return ap - bp;
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.dateStr !== b.dateStr) return a.dateStr < b.dateStr ? -1 : 1;
      return 0;
    }));
  let selectedEvents = $derived(eventStore.events
    .filter(e => selectedDates.includes(e.dateStr))
    .sort((a, b) => a.dateStr < b.dateStr ? -1 : 1));

  let monthYearString = $derived(currentDate.toLocaleString('default', { month: 'long', year: 'numeric' }));
  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  let headerDateString = $derived(() => {
    if (selectedDates.length === 0) return "No Date Selected";
    if (selectedDates.length === 1) return new Date(selectedDates[0] + "T12:00:00").toLocaleDateString('default', { weekday: 'long', month: 'long', day: 'numeric' });
    return `${selectedDates.length} Dates Selected`;
  });
</script>

<div class="h-[calc(100vh-8rem)] flex flex-col lg:flex-row font-sans pb-4 gap-6">
  <!-- Left Side: Calendar -->
  <div class="flex-1 flex flex-col min-w-0 relative">
    <header class="flex justify-between items-center mb-6 shrink-0 animate-slide-up">
      <div>
        <h1 class="text-heading-xl text-ink">Calendar</h1>
        <p class="text-body-sm text-mute mt-1">Schedule and timeline</p>
      </div>
      <div class="flex items-center space-x-4">
        <div class="flex items-center bg-surface border border-hairline rounded-md p-1">
          <button onclick={prevMonth} class="p-1.5 hover:bg-surface-elevated rounded-sm text-mute hover:text-on-dark transition-colors cursor-pointer"><ChevronLeft size={16} /></button>
          <span class="w-40 text-center text-body-strong text-on-dark">{monthYearString}</span>
          <button onclick={nextMonth} class="p-1.5 hover:bg-surface-elevated rounded-sm text-mute hover:text-on-dark transition-colors cursor-pointer"><ChevronRight size={16} /></button>
        </div>
      </div>
    </header>

    <div class="flex-1 bg-surface border border-hairline rounded-xl flex flex-col overflow-hidden min-h-0 animate-slide-up" style="animation-delay: 50ms;">
      <!-- Header -->
      <div class="grid grid-cols-7 border-b border-hairline-strong bg-surface-elevated shrink-0">
        {#each weekDays as day}
          <div class="py-3 text-center text-caption-sm text-mute uppercase tracking-widest">{day}</div>
        {/each}
      </div>
      
      <!-- Grid -->
      <div class="flex-1 grid grid-cols-7 grid-rows-5 bg-hairline gap-px overflow-y-auto">
        {#each daysInMonth as day, i}
          <button
            onmousedown={(e) => handleDateMouseDown(e, day)}
            onmouseenter={() => handleDateMouseEnter(day)}
            onclick={(e) => handleDateClick(e, day)}
            oncontextmenu={(e) => handleRightClick(e, day.dateStr)}
            class="bg-surface p-2 flex flex-col items-center hover:bg-surface-card transition-colors min-h-[80px] animate-slide-up relative focus:outline-none select-none
            {isDragging ? 'cursor-grabbing' : 'cursor-pointer'}
            {selectedDates.includes(day.dateStr) ? 'ring-2 ring-inset ring-accent-blue z-10' : ''}"
            style="animation-delay: {100 + (i % 7) * 15 + Math.floor(i / 7) * 15}ms;">
            
            <div class="w-full text-right mb-1 h-6 flex items-center justify-end">
              {#if day.plannerEvents && day.plannerEvents.length > 0}
                <div class="flex items-center space-x-1">
                  {#each day.plannerEvents as pe}
                    {@const IconComp = EVENT_ICONS[pe.iconName] || EVENT_ICONS["Star"]}
                    <div class="w-[18px] h-[18px] flex items-center justify-center {pe.color} drop-shadow-sm">
                      <IconComp size={14} strokeWidth={2.5} />
                    </div>
                  {/each}
                </div>
              {:else}
                <span class="text-caption-md {day.current ? 'text-on-dark' : 'text-mute/50'} {day.day === new Date().getDate() && day.current && new Date().getMonth() === currentDate.getMonth() && new Date().getFullYear() === currentDate.getFullYear() ? 'bg-accent-blue text-canvas px-1.5 py-0.5 rounded-sm font-medium' : ''}">
                  {day.day}
                </span>
              {/if}
            </div>
            
            <div class="flex-1 w-full flex items-center justify-start flex-wrap-reverse gap-1 px-1 content-start">
              {#each day.events.filter(t => !t.done) as task}
                <div
                  class="rounded-full flex-shrink-0 shadow-sm
                    {task.priority === 'extreme' ? 'w-3 h-3 bg-accent-red' : 
                     task.priority === 'high' ? 'w-2.5 h-2.5 bg-accent-yellow' : 
                     task.priority === 'low' ? 'w-1.5 h-1.5 bg-mute' : 
                     'w-2 h-2 bg-accent-blue'}"
                  title="{task.title}"
                ></div>
              {/each}
            </div>
          </button>
        {/each}
      </div>
    </div>
  </div>

  <!-- Right Side: Panel -->
  <div class="w-full lg:w-80 flex flex-col shrink-0 animate-slide-up delay-200 mt-6 lg:mt-0">
    <div class="mb-6 lg:pt-2">
       <h2 class="text-heading-lg text-ink">{headerDateString()}</h2>
    </div>
    
    <div class="flex-1 bg-surface border border-hairline rounded-xl overflow-hidden flex flex-col min-h-[300px]">
       <div class="px-4 py-3 border-b border-hairline-strong bg-surface-elevated flex items-center justify-between">
         <div class="flex items-center">
           <button 
             onclick={() => showModal = true}
             class="mr-3 p-1 rounded-md text-on-dark bg-surface border border-hairline hover:bg-surface-card hover:border-hairline-strong transition-all cursor-pointer shadow-sm"
             title="Add task for selected date(s)"
           >
             <Plus size={14} strokeWidth={2.5} />
           </button>
           <span class="text-caption-sm text-mute uppercase tracking-widest">Tasks & Events</span>
         </div>
       </div>
       <div class="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
         
         <!-- Events -->
         {#each selectedEvents as event (event.id)}
           {@const IconComp = EVENT_ICONS[event.iconName] || EVENT_ICONS["Star"]}
           <div class="p-3 rounded-md border border-hairline bg-surface-elevated flex items-start space-x-3 transition-colors hover:bg-surface-card group text-left">
             <div class="mt-0.5 flex-shrink-0 w-7 h-7 rounded-full bg-surface border border-hairline flex items-center justify-center {event.color} shadow-sm">
               <IconComp size={14} strokeWidth={2} />
             </div>
             <div class="flex-1 min-w-0 pt-1">
               <div class="text-body-strong leading-none truncate text-on-dark">{event.title}</div>
               {#if event.notes}
                 <span class="text-caption-sm text-mute truncate block mt-1">{event.notes}</span>
               {/if}
             </div>
             <button onclick={() => deleteEvent(event.id)} class="text-mute hover:text-accent-red opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer mt-0.5">
               <Trash2 size={16} />
             </button>
           </div>
         {/each}

           <!-- Tasks -->
          {#each selectedTasks as task (task.id)}
            <div
              class="p-3 rounded-md border border-hairline bg-surface-elevated flex items-center space-x-3 transition-colors hover:bg-surface-card hover:border-hairline-strong text-left cursor-default"
              onmouseenter={(e) => showTooltip(e, task)}
              onmouseleave={hideTooltip}
              role="article"
            >
              <button onclick={() => toggleTask(task.id)} class="flex-shrink-0 text-mute hover:text-accent-blue transition-colors cursor-pointer">
                {#if task.done}
                  <CheckCircle2 size={16} class="text-accent-green" />
                {:else}
                  <Circle size={16} />
                {/if}
              </button>
              {#if task.priority}
                <div
                  class="flex-shrink-0 w-1.5 h-1.5 rounded-full {task.priority === 'extreme' ? 'bg-accent-red' : task.priority === 'high' ? 'bg-accent-yellow' : task.priority === 'low' ? 'bg-mute' : 'bg-accent-blue'}"
                  title="{task.priority} priority"
                ></div>
              {/if}
              <div class="flex-1 min-w-0 text-body-strong truncate {task.done ? 'text-mute line-through' : task.priority === 'extreme' && !task.done ? 'text-accent-red' : 'text-on-dark'}">{task.title}</div>
              {#if task.notes}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-shrink-0 text-mute opacity-60"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              {/if}
            </div>
          {/each}
         
         {#if selectedTasks.length === 0 && selectedEvents.length === 0}
           <div class="h-full flex flex-col items-center justify-center text-mute italic text-body-sm p-6 text-center">
             Nothing scheduled for {selectedDates.length > 1 ? 'these dates' : 'this date'}.
           </div>
         {/if}
       </div>
    </div>
  </div>

  <!-- Context Menu UI -->
  {#if contextMenu.show}
    <div
      data-planner-context-menu
      class="fixed z-[200] bg-surface-elevated border border-hairline rounded-lg shadow-2xl py-1 min-w-[180px]"
      style="top: {contextMenu.y}px; left: {contextMenu.x}px"
      onclick={(e) => e.stopPropagation()}
      onmousedown={(e) => e.stopPropagation()}
    >
      <button onclick={() => { showModal = true; contextMenu.show = false; }} class="w-full text-left px-4 py-2 hover:bg-surface-card transition-colors text-body-md text-on-dark flex items-center space-x-2 cursor-pointer">
        <CheckSquare size={16}/><span>Add Task</span>
      </button>
      <button onclick={() => { showEventModal = true; contextMenu.show = false; }} class="w-full text-left px-4 py-2 hover:bg-surface-card transition-colors text-body-md text-on-dark flex items-center space-x-2 cursor-pointer">
        <Calendar size={16}/><span>Add Event</span>
      </button>
      <div class="border-t border-hairline my-1"></div>
      <button onclick={openAnalytics} class="w-full text-left px-4 py-2 hover:bg-surface-card transition-colors text-body-md text-on-dark flex items-center space-x-2 cursor-pointer">
        <BarChart3 size={16}/><span>Analytics</span>
      </button>
    </div>
  {/if}

  <!-- Notes Tooltip -->
  {#if tooltip.show}
    <div
      class="fixed z-[500] w-72 p-3 rounded-lg bg-surface-elevated border border-hairline-strong shadow-2xl pointer-events-none animate-fade-in"
      style="left: {tooltip.x}px; top: {tooltip.y}px;"
    >
      <div class="text-caption-sm text-mute uppercase tracking-wider font-medium mb-1.5">Notes</div>
      <div class="text-body-sm text-ink leading-relaxed whitespace-pre-wrap break-words">{tooltip.notes}</div>
      <div class="mt-2 pt-2 border-t border-hairline-soft text-caption-sm text-mute flex items-center gap-1.5">
        <div class="w-1.5 h-1.5 rounded-full {tooltip.priority === 'extreme' ? 'bg-accent-red' : tooltip.priority === 'high' ? 'bg-accent-yellow' : tooltip.priority === 'low' ? 'bg-mute' : 'bg-accent-blue'}"></div>
        <span class="capitalize">{tooltip.priority} priority</span>
      </div>
    </div>
  {/if}

  <!-- New Task Modal -->
  {#if showModal}
    <div class="fixed inset-0 bg-black/70 z-[300] flex items-center justify-center p-4">
      <div class="bg-surface border border-hairline rounded-xl w-full max-w-md p-6 shadow-2xl animate-slide-up relative">
        <button onclick={() => showModal = false} class="absolute top-4 right-4 text-mute hover:text-ink transition-colors cursor-pointer">
          <X size={20} />
        </button>
        <h2 class="text-heading-lg mb-2 text-ink">New Task</h2>
        <p class="text-body-sm text-mute mb-6">Creating for {selectedDates.length} selected date(s)</p>
        <form onsubmit={handleAddTask} class="space-y-4">
          <div>
            <label class="block text-caption-sm text-mute mb-1.5">Task Name</label>
            <input type="text" bind:value={newTaskTitle} class="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink placeholder:text-mute focus:outline-none focus:border-hairline-strong transition-colors" placeholder="What needs to be done?" required use:focusInput />
          </div>
          <div>
            <label class="block text-caption-sm text-mute mb-1.5">Notes</label>
            <textarea bind:value={newTaskNotes} class="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink placeholder:text-mute focus:outline-none focus:border-hairline-strong transition-colors min-h-[80px] resize-none" placeholder="Add any details here..."></textarea>
          </div>
          <div>
            <label class="block text-caption-sm text-mute mb-1.5">Priority</label>
            <select bind:value={newTaskPriority} class="w-full h-[42px] bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink focus:outline-none focus:border-hairline-strong transition-colors cursor-pointer">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="extreme">Extreme</option>
            </select>
          </div>
          <div class="flex justify-end space-x-3 mt-8 pt-4 border-t border-hairline">
            <button type="button" onclick={() => showModal = false} class="px-4 py-2 rounded-md text-mute hover:text-ink transition-colors cursor-pointer text-body-strong">Cancel</button>
            <button type="submit" class="gpu px-5 py-2 rounded-md bg-on-dark text-canvas hover:bg-mute transition-colors text-body-strong cursor-pointer">Create Task</button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- New Event Modal -->
  {#if showEventModal}
    <div class="fixed inset-0 bg-black/70 z-[300] flex items-center justify-center p-4">
      <div class="bg-surface border border-hairline rounded-xl w-full max-w-md p-6 shadow-2xl animate-slide-up relative">
        <button onclick={() => showEventModal = false} class="absolute top-4 right-4 text-mute hover:text-ink transition-colors cursor-pointer">
          <X size={20} />
        </button>
        <h2 class="text-heading-lg mb-2 text-ink">New Event</h2>
        <p class="text-body-sm text-mute mb-6">Creating for {selectedDates.length} selected date(s)</p>
        <form onsubmit={handleAddEvent} class="space-y-4">
          <div>
            <label class="block text-caption-sm text-mute mb-1.5">Event Name</label>
            <input type="text" bind:value={newEventTitle} class="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink placeholder:text-mute focus:outline-none focus:border-hairline-strong transition-colors" placeholder="e.g., Vacation, Birthday" required use:focusInput />
          </div>
          <div>
            <label class="block text-caption-sm text-mute mb-1.5">Notes</label>
            <textarea bind:value={newEventNotes} class="w-full bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink placeholder:text-mute focus:outline-none focus:border-hairline-strong transition-colors min-h-[60px] resize-none" placeholder="Location, time, etc..."></textarea>
          </div>
          <div class="grid grid-cols-2 gap-4">
            <div class="col-span-2">
              <label class="block text-caption-sm text-mute mb-2">Event Icon</label>
              <div class="grid grid-cols-5 gap-2">
                {#each Object.entries(EVENT_ICONS) as [name, IconComp]}
                  <button 
                    type="button"
                    onclick={() => newEventIcon = name}
                    class="h-10 flex items-center justify-center rounded-md border transition-all cursor-pointer
                    {newEventIcon === name ? 'bg-surface-card border-accent-blue text-accent-blue shadow-sm' : 'bg-surface border-hairline text-mute hover:text-on-dark hover:border-hairline-strong'}"
                  >
                    <IconComp size={18} />
                  </button>
                {/each}
              </div>
            </div>
            <div class="col-span-2">
              <label class="block text-caption-sm text-mute mb-1.5">Color</label>
              <select bind:value={newEventColor} class="w-full h-[42px] bg-surface-elevated border border-hairline rounded-md px-3 py-2 text-body-md text-ink focus:outline-none focus:border-hairline-strong transition-colors cursor-pointer">
                <option value="text-accent-blue">Blue</option>
                <option value="text-accent-red">Red</option>
                <option value="text-accent-green">Green</option>
                <option value="text-accent-yellow">Yellow</option>
                <option value="text-on-dark">White</option>
              </select>
            </div>
          </div>
          <div class="flex justify-end space-x-3 mt-8 pt-4 border-t border-hairline">
            <button type="button" onclick={() => showEventModal = false} class="px-4 py-2 rounded-md text-mute hover:text-ink transition-colors cursor-pointer text-body-strong">Cancel</button>
            <button type="submit" class="gpu px-5 py-2 rounded-md bg-on-dark text-canvas hover:bg-mute transition-colors text-body-strong cursor-pointer">Create Event</button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  <!-- Analytics Modal -->
  {#if showAnalyticsModal}
    <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
    <div
      class="fixed inset-0 bg-black/70 z-[400] flex items-center justify-center p-4"
      onclick={closeAnalytics}
    >
      <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
      <div
        role="dialog"
        aria-modal="true"
        class="bg-surface border border-hairline rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl animate-slide-up"
        onclick={(e) => e.stopPropagation()}
      >
        <div class="px-6 py-4 border-b border-hairline-strong flex items-start justify-between flex-shrink-0">
          <div class="min-w-0">
            <h2 class="text-heading-lg text-ink flex items-center gap-2">
              <BarChart3 size={20} class="text-accent-blue" /> Analytics
            </h2>
            <p class="text-body-sm text-mute mt-1 truncate">{analyticsDateRangeLabel}</p>
          </div>
          <button onclick={closeAnalytics} class="text-mute hover:text-ink transition-colors cursor-pointer flex-shrink-0 ml-3" aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto custom-scrollbar px-6 py-5 min-h-0">
          {#if analyticsLoading}
            <div class="text-center text-mute py-12 text-body-md">Loading…</div>
          {:else if analyticsData.length === 0}
            <div class="text-center text-mute italic py-12 text-body-md">
              No activity data for this period.
            </div>
          {:else}
            <!-- Summary stats -->
            <div class="grid grid-cols-3 gap-3 mb-5">
              <div class="card rounded-lg p-3 text-center">
                <div class="text-caption-sm text-mute uppercase tracking-wider">Total</div>
                <div class="text-heading-md text-ink mt-1 font-mono">{formatDuration(analyticsStats.total_seconds)}</div>
              </div>
              <div class="card rounded-lg p-3 text-center">
                <div class="text-caption-sm text-mute uppercase tracking-wider">Apps</div>
                <div class="text-heading-md text-ink mt-1 font-mono">{analyticsStats.app_count}</div>
              </div>
              <div class="card rounded-lg p-3 text-center">
                <div class="text-caption-sm text-mute uppercase tracking-wider">Productive</div>
                <div class="text-heading-md text-ink mt-1 font-mono">{formatDuration(analyticsStats.productive_seconds)}</div>
              </div>
            </div>

            <!-- Per-app list -->
            <div class="space-y-1.5">
              {#each analyticsData as app (app.app_name)}
                {@const max = analyticsData[0]?.total_seconds || 1}
                {@const barPct = (app.total_seconds / max) * 100}
                {@const sharePct = analyticsStats.total_seconds > 0 ? (app.total_seconds / analyticsStats.total_seconds) * 100 : 0}
                <div class="flex items-center gap-3 p-2.5 rounded-lg bg-surface-elevated/40 hover:bg-surface-card/50 transition-colors">
                  <span class="w-2 h-2 rounded-full flex-shrink-0 {categoryDotColor(app.category)}"></span>
                  <span
                    class="text-body-sm text-ink truncate flex-1 min-w-0"
                    title={renames.isRenamed(app.app_name) ? `Original: ${app.app_name}` : app.app_name}
                  >
                    {renames.displayName(app.app_name)}
                  </span>
                  <div class="w-32 h-1.5 bg-surface rounded-full overflow-hidden flex-shrink-0">
                    <div class="h-full {categoryBarColor(app.category)} transition-all duration-500" style="width: {barPct}%"></div>
                  </div>
                  <span class="text-caption-md font-mono text-mute tabular-nums w-16 text-right flex-shrink-0">
                    {formatDuration(app.total_seconds)}
                  </span>
                  <span class="text-caption-sm text-ash w-10 text-right flex-shrink-0">{sharePct.toFixed(0)}%</span>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  {/if}

</div>

<style>
  .custom-scrollbar::-webkit-scrollbar {
    width: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: var(--color-hairline);
    border-radius: var(--radius-pill);
  }
</style>
