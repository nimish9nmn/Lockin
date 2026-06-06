<script lang="ts">
  import {
    CheckSquare, Plus, Circle, CheckCircle2, Trash2, Calendar, X,
    ChevronRight, ChevronLeft, ChevronUp, ChevronDown, AlertCircle, RotateCcw, Trash, Eraser, Pencil, Repeat
  } from "@lucide/svelte";
  import { fly, slide } from "svelte/transition";
  import { flip } from "svelte/animate";
  import { cubicOut } from "svelte/easing";
  import {
    taskStore, addTask, toggleTask, deleteTask, updateTask,
    getSubtasks, getCompletionPercent, getDeletedTasks, restoreTask,
    permanentlyDeleteTask, emptyDeleted, clearCompleted,
    describeRepeat, type Task, type RepeatConfig, type RepeatMode
  } from "$lib/tasksStore.svelte";
  import TaskRow from "$lib/components/TaskRow.svelte";

  // ─── Tabs ───
  type TabKey = "today" | "tomorrow" | "week" | "month" | "all" | "completed" | "deleted";
  let activeTab = $state<TabKey>("today");

  function focusInput(node: HTMLElement) {
    setTimeout(() => node.focus(), 50);
  }

  const tabs: { key: TabKey; label: string }[] = [
    { key: "today", label: "Today" },
    { key: "tomorrow", label: "Tomorrow" },
    { key: "week", label: "This Week" },
    { key: "month", label: "This Month" },
    { key: "all", label: "All" },
    { key: "completed", label: "Completed" },
    { key: "deleted", label: "Deleted" }
  ];

  // Animated tabs state
  let tabPrevIndex = $state(0);
  let tabActiveIndex = $derived(tabs.findIndex(t => t.key === activeTab));
  let tabButtonEls = $state<(HTMLElement | null)[]>([]);
  let tabContainerWidth = $state(0);
  let tabActiveRect = $derived.by(() => {
    const _w = tabContainerWidth;
    const el = tabButtonEls[tabActiveIndex];
    if (!el || !el.offsetParent) return null;
    return {
      left: el.offsetLeft,
      right: el.offsetLeft + el.offsetWidth,
      top: el.offsetTop,
      height: el.offsetHeight
    };
  });

  function toDateStr(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function startOfWeek(d: Date): Date {
    const day = d.getDay();
    const diff = (day === 0 ? -6 : 1 - day);
    const nd = new Date(d);
    nd.setDate(d.getDate() + diff);
    nd.setHours(0, 0, 0, 0);
    return nd;
  }

  function endOfWeek(d: Date): Date {
    const s = startOfWeek(d);
    const e = new Date(s);
    e.setDate(s.getDate() + 6);
    e.setHours(23, 59, 59, 999);
    return e;
  }

  function endOfMonth(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
  }

  function inRange(dateStr: string, start: Date, end: Date): boolean {
    const t = new Date(dateStr + "T00:00:00").getTime();
    return t >= start.getTime() && t <= end.getTime();
  }

  // ─── Live "now" so date-based UI stays current ───
  let now = $state(new Date());
  $effect(() => {
    const interval = setInterval(() => { now = new Date(); }, 60000);
    return () => clearInterval(interval);
  });

  let filteredTasks = $derived.by(() => {
    const todayStr = toDateStr(now);
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(now.getDate() + 1);
    const tomorrowStr = toDateStr(tomorrowDate);
    const sow = startOfWeek(now);
    const eow = endOfWeek(now);
    const eom = endOfMonth(now);

    if (activeTab === "deleted") {
      return getDeletedTasks().top;
    }

    return taskStore.tasks.filter(t => {
      if (t.parentId) return false;
      if (t.deletedAt) return false;
      switch (activeTab) {
        case "today": return t.dateStr <= todayStr;
        case "tomorrow": return t.dateStr === tomorrowStr;
        case "week": return inRange(t.dateStr, sow, eow) && t.dateStr > todayStr;
        case "month": return inRange(t.dateStr, sow, eom) && t.dateStr > todayStr;
        case "all": return true;
        case "completed": return t.done;
        case "deleted": return true;
      }
    }).sort((a, b) => {
      if (activeTab === "completed") {
        if (a.dateStr !== b.dateStr) return a.dateStr < b.dateStr ? 1 : -1;
        const order = { extreme: 0, high: 1, medium: 2, low: 3 } as const;
        return (order[a.priority || 'medium'] - order[b.priority || 'medium']);
      }
      // Incomplete tasks always float above completed ones, then by priority,
      // then by earliest due date.
      if (a.done !== b.done) return a.done ? 1 : -1;
      const order = { extreme: 0, high: 1, medium: 2, low: 3 } as const;
      const ap = order[a.priority || 'medium'];
      const bp = order[b.priority || 'medium'];
      if (ap !== bp) return ap - bp;
      if (a.dateStr !== b.dateStr) return a.dateStr < b.dateStr ? -1 : 1;
      return 0;
    });
  });

  let deletedSubtasks = $derived(activeTab === "deleted" ? getDeletedTasks().subtasks : new Map<number, Task[]>());

  // ─── Date helpers ───
  function getTimeRemaining(dateStr: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const targetDate = new Date(dateStr + "T00:00:00");
    const diffTime = targetDate.getTime() - today.getTime();
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return { text: "Today", overdue: true };
    if (diffDays === 1) return { text: "Tomorrow", overdue: false };
    if (diffDays === -1) return { text: "Yesterday", overdue: true };
    if (diffDays > 0) return { text: `In ${diffDays} days`, overdue: false };
    return { text: `${Math.abs(diffDays)} days ago`, overdue: true };
  }

  function isOverdue(dateStr: string, done: boolean): boolean {
    if (done) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(dateStr + "T00:00:00");
    return target.getTime() < today.getTime();
  }

  function isDueToday(dateStr: string, done: boolean): boolean {
    if (done) return false;
    return dateStr === toDateStr(new Date());
  }

  function deletedAgo(ts: number): string {
    const diff = Math.max(0, now.getTime() - ts);
    const min = Math.floor(diff / 60000);
    if (min < 1) return "just now";
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d ago`;
    const wk = Math.floor(day / 7);
    if (wk < 5) return `${wk}w ago`;
    return new Date(ts).toLocaleDateString();
  }

  function shiftDate(days: number) {
    const d = new Date(formDate + "T00:00:00");
    d.setDate(d.getDate() + days);
    formDate = toDateStr(d);
  }

  function clampDay(year: number, month1: number, day: number): number {
    const lastDay = new Date(year, month1, 0).getDate();
    return Math.min(day, lastDay);
  }

  function shiftDay(delta: number) {
    const [y, m, d] = formDate.split("-").map(Number);
    let newDay = d + delta;
    if (newDay < 1) {
      const prevMonth = m === 1 ? 12 : m - 1;
      const prevYear = m === 1 ? y - 1 : y;
      newDay = clampDay(prevYear, prevMonth, 31);
      const [ny, nm] = prevMonth === 12 ? [prevYear, 12] : [y, prevMonth];
      formDate = `${ny}-${String(nm).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
    } else if (newDay > clampDay(y, m, d === 1 ? m : m)) {
      const last = new Date(y, m, 0).getDate();
      if (newDay > last) {
        newDay = 1;
        const nextMonth = m === 12 ? 1 : m + 1;
        const nextYear = m === 12 ? y + 1 : y;
        formDate = `${nextYear}-${String(nextMonth).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
        return;
      }
      formDate = `${y}-${String(m).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
    } else {
      formDate = `${y}-${String(m).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
    }
  }

  function shiftMonth(delta: number) {
    const [y, m, d] = formDate.split("-").map(Number);
    let newMonth = m + delta;
    let newYear = y;
    if (newMonth < 1) { newMonth = 12; newYear -= 1; }
    else if (newMonth > 12) { newMonth = 1; newYear += 1; }
    const newDay = clampDay(newYear, newMonth, d);
    formDate = `${newYear}-${String(newMonth).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
  }

  function shiftYear(delta: number) {
    const [y, m, d] = formDate.split("-").map(Number);
    const newYear = y + delta;
    const newDay = clampDay(newYear, m, d);
    formDate = `${newYear}-${String(m).padStart(2, "0")}-${String(newDay).padStart(2, "0")}`;
  }

  // ─── Modal (new + edit) ───
  type ModalMode = { kind: 'closed' } | { kind: 'new' } | { kind: 'edit', taskId: number };
  let modal = $state<ModalMode>({ kind: 'closed' });

  let formTitle = $state("");
  let formNotes = $state("");
  let formDate = $state(toDateStr(new Date()));
  let dayParts = $derived(formDate.split("-").map(Number));
  let year = $derived(dayParts[0]);
  let month = $derived(dayParts[1]);
  let day = $derived(dayParts[2]);
  let monthName = $derived(new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'short' }));
  let lastDay = $derived(new Date(year, month, 0).getDate());
  let formPriority: "low" | "medium" | "high" | "extreme" = $state("medium");

  // ─── Repeat form state ───
  let repeatEnabled = $state(false);
  let repeatMode: RepeatMode = $state("daily");
  let repeatEveryN = $state(1);
  let repeatDaysOfWeek = $state<number[]>([]);
  let repeatDatesInput = $state("");

  const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  /**
   * Parse the comma-separated monthly input. Accepts:
   *   "1,5,15"     → [1, 5, 15]
   *   "!1" / "-1"  → [-1]
   *   "!2,4"       → [-2, 4]
   *   "1, 15, !2"  → [1, 15, -2]  (whitespace OK)
   * Returns a clean, deduped, sorted, clamped list. Out-of-range and
   * garbage tokens are dropped (clamped to ±1..±28 for safety).
   */
  function parseMonthlyDates(input: string): number[] {
    const out = new Set<number>();
    for (const raw of input.split(',')) {
      const token = raw.trim();
      if (!token) continue;
      const neg = token.startsWith('!') || token.startsWith('-');
      const num = parseInt(neg ? token.slice(1) : token, 10);
      if (Number.isNaN(num) || num < 1 || num > 28) continue;
      out.add(neg ? -num : num);
    }
    return Array.from(out).sort((a, b) => a - b);
  }

  function formatMonthlyDates(dates: number[]): string {
    return dates
      .slice()
      .sort((a, b) => a - b)
      .map(d => (d < 0 ? `!${-d}` : `${d}`))
      .join(', ');
  }

  /** Build a fresh RepeatConfig from the form state, or undefined when off. */
  function buildRepeatConfig(): RepeatConfig | undefined {
    if (!repeatEnabled) return undefined;
    if (repeatMode === 'daily') {
      const n = Math.max(1, Math.min(365, Math.floor(repeatEveryN) || 1));
      return { mode: 'daily', everyN: n };
    }
    if (repeatMode === 'weekly') {
      const days = Array.from(new Set(repeatDaysOfWeek))
        .filter(d => d >= 0 && d <= 6)
        .sort((a, b) => a - b);
      if (days.length === 0) return undefined;
      return { mode: 'weekly', daysOfWeek: days };
    }
    if (repeatMode === 'monthly') {
      const dates = parseMonthlyDates(repeatDatesInput);
      if (dates.length === 0) return undefined;
      return { mode: 'monthly', dates };
    }
    return undefined;
  }

  function toggleDayOfWeek(d: number) {
    if (repeatDaysOfWeek.includes(d)) {
      repeatDaysOfWeek = repeatDaysOfWeek.filter(x => x !== d);
    } else {
      repeatDaysOfWeek = [...repeatDaysOfWeek, d].sort((a, b) => a - b);
    }
  }

  function openNew() {
    formTitle = "";
    formNotes = "";
    formDate = toDateStr(new Date());
    formPriority = "medium";
    repeatEnabled = false;
    repeatMode = "daily";
    repeatEveryN = 1;
    repeatDaysOfWeek = [];
    repeatDatesInput = "";
    modal = { kind: 'new' };
  }

  function openEdit(t: Task) {
    formTitle = t.title;
    formNotes = t.notes || "";
    formDate = t.dateStr;
    formPriority = t.priority || "medium";
    const r = t.repeat;
    if (r && r.mode !== 'none') {
      repeatEnabled = true;
      repeatMode = r.mode;
      if (r.mode === 'daily') {
        repeatEveryN = Math.max(1, r.everyN ?? 1);
      } else if (r.mode === 'weekly') {
        repeatDaysOfWeek = (r.daysOfWeek ?? []).slice().sort((a, b) => a - b);
      } else if (r.mode === 'monthly') {
        repeatDatesInput = formatMonthlyDates(r.dates ?? []);
      }
    } else {
      repeatEnabled = false;
      repeatMode = "daily";
      repeatEveryN = 1;
      repeatDaysOfWeek = [];
      repeatDatesInput = "";
    }
    modal = { kind: 'edit', taskId: t.id };
  }

  function closeModal() {
    modal = { kind: 'closed' };
  }

  function handleSubmit(e: Event) {
    e.preventDefault();
    if (!formTitle.trim()) return;
    const repeat = buildRepeatConfig();
    if (modal.kind === 'edit') {
      updateTask(modal.taskId, {
        title: formTitle.trim(),
        notes: formNotes.trim(),
        dateStr: formDate,
        priority: formPriority,
        repeat
      });
    } else {
      addTask(formTitle.trim(), formDate, formPriority, formNotes.trim(), undefined, repeat);
    }
    closeModal();
  }

  function deleteFromModal() {
    if (modal.kind === 'edit') {
      deleteTask(modal.taskId);
    }
    closeModal();
  }

  // ─── Subtasks ───
  let expandedIds = $state<Set<number>>(new Set());
  let addingSubtaskFor = $state<number | null>(null);
  let cancelSubtaskNext = $state(false);
  let newSubtaskTitle = $state("");

  function toggleExpand(id: number) {
    const s = new Set(expandedIds);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    expandedIds = s;
  }

  function startAddSubtask(parentId: number) {
    addingSubtaskFor = parentId;
    newSubtaskTitle = "";
    if (!expandedIds.has(parentId)) {
      const s = new Set(expandedIds);
      s.add(parentId);
      expandedIds = s;
    }
  }

  function commitSubtask(parentId: number) {
    const title = newSubtaskTitle.trim();
    if (!title) return;
    const parent = taskStore.tasks.find(t => t.id === parentId);
    if (!parent) return;
    addTask(title, parent.dateStr, parent.priority || 'medium', "", parentId);
    newSubtaskTitle = "";
    addingSubtaskFor = null;
  }

  function cancelSubtask() {
    addingSubtaskFor = null;
    newSubtaskTitle = "";
  }

  // ─── Counters ───
  let counts = $derived.by(() => {
    const todayStr = toDateStr(now);
    const tomorrowDate = new Date(now);
    tomorrowDate.setDate(now.getDate() + 1);
    const tomorrowStr = toDateStr(tomorrowDate);
    const sow = startOfWeek(now);
    const eow = endOfWeek(now);
    const eom = endOfMonth(now);

    const top = taskStore.tasks.filter(t => !t.parentId && !t.deletedAt);
    return {
      today: top.filter(t => t.dateStr === todayStr).length,
      tomorrow: top.filter(t => t.dateStr === tomorrowStr).length,
      // Match the same exclusion as filteredTasks so the badge always
      // matches the visible list (today+overdue live on the Today tab).
      week: top.filter(t => inRange(t.dateStr, sow, eow) && t.dateStr > todayStr).length,
      month: top.filter(t => inRange(t.dateStr, sow, eom) && t.dateStr > todayStr).length,
      all: top.length,
      completed: top.filter(t => t.done).length,
      deleted: taskStore.tasks.filter(t => t.deletedAt && !t.parentId).length
    };
  });

  let completedCount = $derived(filteredTasks.filter(t => t.done).length);
</script>

<div class="h-full flex flex-col font-sans relative pb-10">
  <header class="flex justify-between items-center mb-6 animate-slide-up">
    <div class="flex items-center gap-4">
      <div class="w-12 h-12 rounded-2xl bg-accent-green-soft flex items-center justify-center">
        <CheckSquare size={24} strokeWidth={1.8} class="text-accent-green" />
      </div>
      <div>
        <h1 class="text-heading-xl text-ink font-bold">Tasks</h1>
        <p class="text-body-sm text-ash mt-1 uppercase tracking-wider font-medium">
          {#if activeTab === 'deleted'}
            {filteredTasks.length === 0 ? 'Trash is empty' : `${filteredTasks.length} in trash`}
          {:else if activeTab === 'completed'}
            {filteredTasks.length === 0 ? 'No completed tasks' : `${filteredTasks.length} completed`}
          {:else}
            {filteredTasks.length === 0 ? 'No tasks' : `${completedCount} of ${filteredTasks.length} done`}
          {/if}
        </p>
      </div>
    </div>
    {#if activeTab === 'deleted'}
      <button
        type="button"
        onclick={() => { if (filteredTasks.length > 0 && confirm(`Permanently delete all ${filteredTasks.length} trashed tasks? This cannot be undone.`)) emptyDeleted(); }}
        disabled={filteredTasks.length === 0}
        class="gpu px-5 py-2.5 rounded-xl bg-accent-red text-canvas hover:bg-red-400 transition-colors text-body-strong flex items-center space-x-2 cursor-pointer shadow-[0_0_20px_rgba(239,68,68,0.25)] hover:scale-105 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100"
      >
        <Trash size={18} strokeWidth={2.5} />
        <span>Empty Trash</span>
      </button>
    {:else if activeTab === 'completed'}
      <button
        type="button"
        onclick={() => { if (filteredTasks.length > 0 && confirm(`Permanently delete all ${filteredTasks.length} completed task${filteredTasks.length === 1 ? '' : 's'}? This cannot be undone.`)) clearCompleted(); }}
        disabled={filteredTasks.length === 0}
        class="gpu px-5 py-2.5 rounded-xl bg-accent-red text-canvas hover:bg-red-400 transition-colors text-body-strong flex items-center space-x-2 cursor-pointer shadow-[0_0_20px_rgba(239,68,68,0.25)] hover:scale-105 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100"
      >
        <Eraser size={18} strokeWidth={2.5} />
        <span>Clear Completed</span>
      </button>
    {:else}
      <button
        type="button"
        onclick={openNew}
        class="gpu px-5 py-2.5 rounded-xl bg-accent-green text-canvas hover:bg-green-400 transition-colors text-body-strong flex items-center space-x-2 cursor-pointer shadow-[0_0_20px_rgba(89,212,153,0.25)] hover:scale-105 active:scale-95"
      >
        <Plus size={18} strokeWidth={2.5} />
        <span>New Task</span>
      </button>
    {/if}
  </header>

  <!-- Tabs -->
  <div class="relative flex flex-wrap gap-1 p-1 rounded-xl card !bg-surface-elevated/30 inline-flex mb-6 animate-slide-up delay-100 self-start" bind:clientWidth={tabContainerWidth}>
    {#if tabActiveRect && tabActiveIndex !== -1}
      {@const isMovingRight = tabActiveIndex >= tabPrevIndex}
      <div
        class="absolute rounded-lg bg-primary shadow-sm z-0"
        style="
          top: {tabActiveRect.top}px;
          height: {tabActiveRect.height}px;
          left: {tabActiveRect.left}px;
          right: {tabContainerWidth - tabActiveRect.right}px;
          transition-property: left, right, top, height;
          transition-duration: {isMovingRight ? '450ms, 300ms, 300ms, 300ms' : '300ms, 450ms, 300ms, 300ms'};
          transition-timing-function: {isMovingRight 
            ? 'cubic-bezier(0.5,0,0.5,1.5), ease-out, ease, ease' 
            : 'ease-out, cubic-bezier(0.5,0,0.5,1.5), ease, ease'};
        "
      ></div>
    {/if}

    {#each tabs as tab, i}
      <button
        bind:this={tabButtonEls[i]}
        type="button"
        onclick={() => { tabPrevIndex = tabActiveIndex; activeTab = tab.key; }}
        class="relative z-10 px-4 py-1.5 rounded-lg text-body-sm font-medium transition-colors duration-200 flex items-center gap-2
        {activeTab === tab.key
          ? 'text-on-primary'
          : 'bg-surface-card/0 text-mute hover:text-ink hover:bg-surface-card/60'}"
      >
        {tab.label}
        <span class="text-caption-sm px-1.5 py-0.5 rounded-md transition-colors {activeTab === tab.key ? 'bg-white/0 text-on-primary' : 'bg-white/5 text-mute'}">
          {counts[tab.key]}
        </span>
      </button>
    {/each}
  </div>

  <!-- Task List -->
  <div class="flex-1 card rounded-2xl overflow-hidden flex flex-col animate-slide-up delay-200 p-1 min-h-0">
    <div class="flex items-center px-6 py-4 border-b border-hairline bg-surface-elevated/40 text-caption-sm text-ash uppercase tracking-widest font-medium rounded-t-xl">
      <div class="w-7"></div>
      <div class="w-10"></div>
      <div class="flex-1">{activeTab === 'deleted' ? 'Trashed' : 'Objective'}</div>
      <div class="w-24">{activeTab === 'deleted' ? 'Priority' : 'Priority'}</div>
      <div class="w-40 text-right pr-4">{activeTab === 'deleted' ? 'Deleted' : 'Due'}</div>
    </div>

    <div class="flex-1 overflow-y-auto custom-scrollbar p-3 space-y-1.5">
      {#each filteredTasks as task, i (task.id)}
        {@const subs = activeTab === 'deleted' ? (deletedSubtasks.get(task.id) || []) : getSubtasks(task.id)}
        {@const pct = getCompletionPercent(task.id)}
        {@const overdue = isOverdue(task.dateStr, task.done)}
        {@const dueToday = isDueToday(task.dateStr, task.done)}
        {@const remaining = getTimeRemaining(task.dateStr)}
        {@const isExpanded = expandedIds.has(task.id)}

        <div
          animate:flip={{ duration: 250 }}
          out:slide={{ duration: 250, easing: cubicOut }}
          class="rounded-xl animate-slide-up border {overdue ? 'border-accent-red/40 bg-accent-red-soft/30' : dueToday ? 'border-accent-yellow/40 bg-accent-yellow-soft/20' : task.priority === 'extreme' && !task.done ? 'border-accent-red/20 bg-accent-red-soft/10' : 'border-transparent hover:border-hairline-soft'} hover:bg-surface-card/40 transition-colors"
          style="animation-delay: {Math.min(i, 8) * 40}ms;"
        >
          {#if activeTab === 'deleted'}
            <!-- Deleted row: no swipe, Restore + Delete Forever buttons -->
            <div class="flex items-center px-3 py-3">
              <div class="w-7 flex justify-center">
                <Trash2 size={16} class="text-stone flex-shrink-0" />
              </div>
              <div class="w-10 flex justify-center">
                {#if task.done}
                  <CheckCircle2 size={20} class="text-accent-green flex-shrink-0" />
                {:else}
                  <Circle size={20} class="text-stone flex-shrink-0" />
                {/if}
              </div>

              <div class="flex-1 min-w-0 pr-4">
                <div class="flex items-center gap-2">
                  <span class="text-body-strong truncate block text-ash line-through">
                    {task.title}
                  </span>
                  {#if pct.total > 0}
                    <span class="text-caption-sm font-mono px-1.5 py-0.5 rounded-md bg-surface-elevated text-mute flex-shrink-0">
                      {pct.pct}%
                    </span>
                  {/if}
                  {#if subs.length > 0}
                    <span class="text-caption-sm font-mono px-1.5 py-0.5 rounded-md bg-surface-elevated text-mute flex-shrink-0">
                      +{subs.length}
                    </span>
                  {/if}
                </div>
                {#if task.notes}
                  <span class="text-caption-sm text-stone truncate block mt-1 line-clamp-1">{task.notes}</span>
                {/if}
              </div>

              <div class="w-24">
                <span class="text-caption-sm font-medium flex items-center space-x-2 text-stone">
                  <div class="w-2 h-2 rounded-full {task.priority === 'extreme' ? 'bg-accent-red' : task.priority === 'high' ? 'bg-accent-yellow' : task.priority === 'low' ? 'bg-stone' : 'bg-accent-blue'}"></div>
                  <span class="capitalize">{task.priority || 'medium'}</span>
                </span>
              </div>

              <div class="w-40 flex items-center justify-end gap-2 pr-1">
                <span class="text-caption-md font-mono whitespace-nowrap text-stone">
                  {deletedAgo(task.deletedAt || 0)}
                </span>
                <button
                  type="button"
                  onclick={() => { restoreTask(task.id); }}
                  class="gpu w-8 h-8 rounded-lg flex items-center justify-center text-mute hover:text-accent-green hover:bg-accent-green-soft transition-colors cursor-pointer"
                  aria-label="Restore task"
                  title="Restore"
                >
                  <RotateCcw size={14} />
                </button>
                <button
                  type="button"
                  onclick={() => { if (confirm(`Permanently delete "${task.title}"?${subs.length > 0 ? ` Also ${subs.length} subtask${subs.length === 1 ? '' : 's'}.` : ''} This cannot be undone.`)) permanentlyDeleteTask(task.id); }}
                  class="gpu w-8 h-8 rounded-lg flex items-center justify-center text-mute hover:text-accent-red hover:bg-accent-red-soft transition-colors cursor-pointer"
                  aria-label="Delete forever"
                  title="Delete forever"
                >
                  <X size={14} strokeWidth={2.5} />
                </button>
              </div>
            </div>
          {:else}
          <TaskRow
            disabled={modal.kind !== 'closed'}
            onSwipeLeft={() => deleteTask(task.id)}
            onSwipeRight={() => { if (!task.done) toggleTask(task.id); }}
            onClick={() => {
              if (addingSubtaskFor === task.id) {
                cancelSubtask();
                if (subs.length === 0) toggleExpand(task.id);
              } else {
                toggleExpand(task.id);
              }
            }}
            isExpanded={isExpanded}
            leftActionLabel="Done"
            rightActionLabel="Delete"
          >
            <!-- Main row content -->
            <div class="flex items-center px-3 py-3 group">
              <button
                type="button"
                onclick={(e) => { e.stopPropagation(); toggleTask(task.id); }}
                class="gpu w-10 flex justify-center text-mute hover:text-accent-green transition-colors cursor-pointer hover:scale-110 active:scale-95"
                aria-label={task.done ? 'Mark as not done' : 'Mark as done'}
              >
                {#if task.done}
                  <CheckCircle2 size={20} class="text-accent-green drop-shadow-[0_0_8px_rgba(89,212,153,0.4)]" />
                {:else}
                  <Circle size={20} />
                {/if}
              </button>

              <div class="flex-1 min-w-0 pr-4 flex items-center gap-2">
                <span class="text-body-strong truncate transition-colors flex-shrink-0 max-w-[40%] {task.done ? 'text-ash line-through' : overdue || task.priority === 'extreme' ? 'text-accent-red' : 'text-ink'}">
                  {task.title}
                </span>
                {#if task.notes}
                  <span class="text-caption-sm text-mute truncate flex-1 min-w-0 italic">
                    — {task.notes}
                  </span>
                {:else}
                  <span class="flex-1"></span>
                {/if}
                {#if task.repeat && task.repeat.mode !== 'none'}
                  <span class="flex-shrink-0 flex items-center gap-1 text-caption-sm text-accent-blue/80" title={describeRepeat(task) ?? ''}>
                    <Repeat size={12} strokeWidth={2.2} />
                    <span class="font-medium hidden sm:inline">{describeRepeat(task)}</span>
                  </span>
                {/if}
                {#if overdue}
                  <AlertCircle size={14} class="text-accent-red flex-shrink-0" />
                {/if}
                {#if pct.total > 0}
                  <span class="text-caption-sm font-mono px-1.5 py-0.5 rounded-md {pct.pct === 100 ? 'bg-accent-green-soft text-accent-green' : 'bg-surface-elevated text-mute'} flex-shrink-0">
                    {pct.pct}%
                  </span>
                {/if}
                {#if subs.length > 0}
                  <span class="text-caption-sm font-mono text-mute flex-shrink-0 flex items-center gap-0.5">
                    <ChevronRight size={12} strokeWidth={2.2} class="transition-transform {isExpanded ? 'rotate-90' : ''}" />
                    {subs.length}
                  </span>
                {/if}
              </div>

              <div class="w-24">
                <span class="text-caption-sm font-medium flex items-center space-x-2 {task.done ? 'text-ash' : 'text-mute'}">
                  <div class="w-2 h-2 rounded-full shadow-sm {task.priority === 'extreme' ? 'bg-accent-red shadow-accent-red/50' : task.priority === 'high' ? 'bg-accent-yellow shadow-accent-yellow/50' : task.priority === 'low' ? 'bg-stone' : 'bg-accent-blue shadow-accent-blue/50'}"></div>
                  <span class="capitalize">{task.priority || 'medium'}</span>
                </span>
              </div>

              <div class="w-28 flex items-center justify-end gap-1 pr-1">
                <span class="text-caption-md font-mono whitespace-nowrap
                  {task.done ? 'text-ash' : overdue ? 'text-accent-red font-bold' : dueToday ? 'text-accent-yellow font-bold' : 'text-mute'}">
                  {remaining.text}
                </span>
                <button
                  type="button"
                  onclick={(e) => { e.stopPropagation(); openEdit(task); }}
                  class="gpu w-6 h-6 rounded-md flex items-center justify-center text-ash hover:text-accent-blue hover:bg-accent-blue-soft transition-all cursor-pointer flex-shrink-0"
                  aria-label="Edit task"
                  title="Edit"
                >
                  <Pencil size={12} strokeWidth={2.2} />
                </button>
              </div>
            </div>

            <!-- Expanded: subtasks (only rendered when chevron is open) -->
            {#snippet expanded()}
              {#if isExpanded}
                <div class="px-3 pb-3 pt-1 space-y-1.5">
                  {#each getSubtasks(task.id) as sub, subIdx (sub.id)}
                    {@const subOverdue = isOverdue(sub.dateStr, sub.done)}
                    <div
                      class="flex items-center gap-3 px-3 py-2 rounded-lg bg-surface-elevated/40 border border-hairline-soft group/sub"
                      onclick={(e) => e.stopPropagation()}
                      onmousedown={(e) => e.stopPropagation()}
                      role="presentation"
                      in:fly={{ x: 40, duration: 250, delay: subIdx * 40, easing: cubicOut }}
                    >
                      <button
                        type="button"
                        onclick={(e) => { e.stopPropagation(); toggleTask(sub.id); }}
                        class="w-6 flex justify-center text-mute hover:text-accent-green transition-colors cursor-pointer flex-shrink-0"
                        aria-label={sub.done ? 'Mark subtask as not done' : 'Mark subtask as done'}
                      >
                        {#if sub.done}
                          <CheckCircle2 size={16} class="text-accent-green" />
                        {:else}
                          <Circle size={16} />
                        {/if}
                      </button>
                      <span class="text-body-sm flex-1 truncate {sub.done ? 'text-ash line-through' : subOverdue ? 'text-accent-red' : 'text-ink'}">
                        {sub.title}
                      </span>
                      <button
                        type="button"
                        onclick={(e) => { e.stopPropagation(); deleteTask(sub.id); }}
                        class="w-6 h-6 rounded flex items-center justify-center text-ash hover:text-accent-red opacity-0 group-hover/sub:opacity-100 transition-all cursor-pointer flex-shrink-0"
                        aria-label="Delete subtask"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  {/each}

                  {#if addingSubtaskFor === task.id}
                    <div class="flex items-center gap-2 px-3 py-2 rounded-lg bg-accent-green-soft/30 border border-accent-green/30" onclick={(e) => e.stopPropagation()} onmousedown={(e) => e.stopPropagation()} role="presentation" in:fly={{ x: 40, duration: 200, easing: cubicOut }}>
                      <Circle size={16} class="text-mute flex-shrink-0" />
                    <input
                      type="text"
                      bind:value={newSubtaskTitle}
                      onkeydown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); commitSubtask(task.id); }
                        else if (e.key === 'Escape') cancelSubtask();
                      }}
                      onblur={() => {
                        if (cancelSubtaskNext) { cancelSubtaskNext = false; return; }
                        if (addingSubtaskFor === task.id) commitSubtask(task.id);
                      }}
                      onmousedown={(e) => e.stopPropagation()}
                      placeholder="Subtask title…"
                      class="flex-1 bg-transparent text-body-sm text-ink placeholder:text-mute outline-none"
                      use:focusInput
                    />
                      <button
                        type="button"
                        onclick={(e) => { e.stopPropagation(); commitSubtask(task.id); }}
                        class="px-2 py-1 rounded text-caption-sm font-bold text-accent-green hover:bg-accent-green hover:text-canvas transition-colors cursor-pointer"
                      >Add</button>
                    <button
                      type="button"
                      onmousedown={(e) => { e.stopPropagation(); cancelSubtaskNext = true; }}
                      onclick={(e) => { e.stopPropagation(); cancelSubtask(); }}
                      class="px-2 py-1 rounded text-caption-sm font-bold text-mute hover:text-ink transition-colors cursor-pointer"
                    >Cancel</button>
                    </div>
                  {:else}
                    <button
                      type="button"
                      onclick={(e) => { e.stopPropagation(); startAddSubtask(task.id); }}
                      class="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-caption-sm text-mute hover:text-accent-green hover:bg-accent-green-soft/30 transition-colors cursor-pointer"
                      in:fly={{ x: 40, duration: 200, delay: 50, easing: cubicOut }}
                    >
                      <Plus size={12} />
                      <span>Add subtask</span>
                    </button>
                  {/if}
                </div>
              {/if}
            {/snippet}
          </TaskRow>
          {/if}
        </div>
      {/each}

      {#if filteredTasks.length === 0}
        <div class="h-full flex flex-col items-center justify-center text-ash text-body-sm italic opacity-70 py-16">
          <CheckSquare size={48} strokeWidth={1} class="mb-4 text-stone" />
          {#if activeTab === 'deleted'}
            <p>Trash is empty.</p>
            <p class="text-caption-sm text-stone mt-1">Swipe left on a task to delete it. You can restore it here later.</p>
          {:else if activeTab === 'completed'}
            <p>No completed tasks yet.</p>
            <p class="text-caption-sm text-stone mt-1">Swipe left on a task to mark it done. It'll show up here.</p>
          {:else}
            <p>No tasks {activeTab === 'today' ? 'for today' : activeTab === 'tomorrow' ? 'for tomorrow' : activeTab === 'week' ? 'this week' : activeTab === 'month' ? 'this month' : 'yet'}.</p>
            <button
              type="button"
              onclick={openNew}
              class="mt-4 px-4 py-2 rounded-xl text-body-sm text-mute hover:text-ink hover:bg-surface-elevated transition-colors cursor-pointer flex items-center gap-2"
            >
              <Plus size={14} /> Add one
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </div>

  <!-- Hint -->
  <p class="text-center text-caption-sm text-stone mt-4 animate-slide-up delay-300">
    {#if activeTab === 'deleted'}
      Click <span class="text-accent-green font-mono">↻</span> to restore · Click <span class="text-accent-red font-mono">✕</span> to delete forever
    {:else if activeTab === 'completed'}
      Swipe <span class="text-ink font-mono">←</span> to mark not done · Swipe <span class="text-accent-red font-mono">→</span> to delete · Double-click to edit
    {:else}
      Swipe <span class="text-accent-green font-mono">←</span> to mark done · Swipe <span class="text-accent-red font-mono">→</span> to delete · Double-click to edit
    {/if}
  </p>
</div>

<!-- ══════════════════════════════════════════════════ -->
<!-- New / Edit Task Modal                              -->
<!-- ══════════════════════════════════════════════════ -->
{#if modal.kind !== 'closed'}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions a11y_interactive_supports_focus -->
  <div
    class="fixed inset-0 bg-black/70 z-[100] flex items-center justify-center p-4 animate-fade-in"
    onclick={(e) => { if (e.target === e.currentTarget) closeModal(); }}
    onkeydown={(e) => { if (e.key === 'Escape') closeModal(); }}
    role="dialog"
    aria-modal="true"
    tabindex="-1"
  >
    <div class="card rounded-2xl w-full max-w-md p-8 shadow-2xl animate-slide-up relative">
      <button
        type="button"
        onclick={closeModal}
        class="absolute top-5 right-5 w-8 h-8 rounded-lg flex items-center justify-center text-mute hover:text-ink hover:bg-surface-elevated transition-colors cursor-pointer"
        aria-label="Close"
      >
        <X size={18} strokeWidth={2.5} />
      </button>

      <h2 class="text-heading-xl mb-8 text-ink font-bold">
        {modal.kind === 'edit' ? 'Edit Task' : 'New Task'}
      </h2>

      <form onsubmit={handleSubmit} class="space-y-5">
        <div>
          <label for="task-title" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">Task Name</label>
          <input
            id="task-title"
            type="text"
            bind:value={formTitle}
            class="w-full card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 py-3 text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-green transition-colors font-medium"
            placeholder="What needs to be done?"
            required
            use:focusInput
          />
        </div>
        <div>
          <label for="task-notes" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">Notes</label>
          <textarea
            id="task-notes"
            bind:value={formNotes}
            class="w-full card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 py-3 text-body-md text-ink placeholder:text-stone focus:outline-none focus:!border-accent-green transition-colors min-h-[100px] resize-none"
            placeholder="Add any details here..."
          ></textarea>
        </div>
        <div>
          <label class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">Date</label>
          <div class="flex items-center justify-between card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-2 h-10">
            <!-- Day -->
            <div class="flex items-center gap-0.5">
              <button type="button" onclick={() => shiftDay(-1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Previous day" title="Previous day">
                <ChevronLeft size={12} strokeWidth={2.8} />
              </button>
              <span class="font-mono text-body-sm text-ink font-semibold tabular-nums w-6 text-center select-none">{String(day).padStart(2, "0")}</span>
              <button type="button" onclick={() => shiftDay(1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Next day" title="Next day">
                <ChevronRight size={12} strokeWidth={2.8} />
              </button>
            </div>
            <div class="w-px h-4 bg-hairline"></div>
            <!-- Month -->
            <div class="flex items-center gap-0.5">
              <button type="button" onclick={() => shiftMonth(-1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Previous month" title="Previous month">
                <ChevronLeft size={12} strokeWidth={2.8} />
              </button>
              <span class="text-body-sm text-ink font-semibold w-9 text-center select-none">{monthName}</span>
              <button type="button" onclick={() => shiftMonth(1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Next month" title="Next month">
                <ChevronRight size={12} strokeWidth={2.8} />
              </button>
            </div>
            <div class="w-px h-4 bg-hairline"></div>
            <!-- Year -->
            <div class="flex items-center gap-0.5">
              <button type="button" onclick={() => shiftYear(-1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Previous year" title="Previous year">
                <ChevronLeft size={12} strokeWidth={2.8} />
              </button>
              <span class="font-mono text-body-sm text-ink font-semibold tabular-nums w-10 text-center select-none">{year}</span>
              <button type="button" onclick={() => shiftYear(1)} class="gpu w-5 h-5 flex items-center justify-center text-mute hover:text-accent-green transition-colors cursor-pointer rounded" aria-label="Next year" title="Next year">
                <ChevronRight size={12} strokeWidth={2.8} />
              </button>
            </div>
          </div>
        </div>
        <div>
          <label for="task-priority" class="block text-caption-sm uppercase tracking-wider text-mute font-medium mb-2">Priority</label>
          <select
            id="task-priority"
            bind:value={formPriority}
            class="w-full h-12 card !bg-surface-elevated/50 !border-hairline-strong rounded-xl px-4 py-2 text-body-md text-ink focus:outline-none focus:!border-accent-green transition-colors cursor-pointer"
          >
            <option value="low" class="bg-surface">Low</option>
            <option value="medium" class="bg-surface">Medium</option>
            <option value="high" class="bg-surface">High</option>
            <option value="extreme" class="bg-surface">Extreme</option>
          </select>
        </div>

        <!-- ─── Repeat ─── -->
        <div>
          <div class="flex items-center justify-between mb-2">
            <label for="task-repeat-toggle" class="block text-caption-sm uppercase tracking-wider text-mute font-medium">Repeat</label>
            <button
              type="button"
              id="task-repeat-toggle"
              role="switch"
              aria-checked={repeatEnabled}
              onclick={() => repeatEnabled = !repeatEnabled}
              class="relative w-11 h-6 rounded-full transition-colors duration-200 cursor-pointer shrink-0 border-2
                {repeatEnabled ? 'bg-accent-green border-accent-green' : 'bg-surface-elevated border-hairline-strong'}"
            >
              <span
                class="absolute top-0 left-0 w-5 h-5 rounded-full bg-white shadow-md transition-transform duration-200
                  {repeatEnabled ? 'translate-x-5' : 'translate-x-0'}"
              ></span>
            </button>
          </div>

          {#if repeatEnabled}
            <div class="card !bg-surface-elevated/50 !border-hairline-strong rounded-xl p-3 space-y-3 animate-fade-in">
              <!-- Mode segmented control -->
              <div class="flex gap-1 p-1 rounded-lg bg-surface border border-hairline">
                {#each ['daily', 'weekly', 'monthly'] as mode}
                  <button
                    type="button"
                    onclick={() => repeatMode = mode as RepeatMode}
                    class="flex-1 px-2 py-1.5 rounded-md text-caption-md font-medium transition-all duration-200
                      {repeatMode === mode
                        ? 'bg-accent-green text-canvas shadow-sm'
                        : 'text-mute hover:text-ink hover:bg-surface-card/60'}"
                  >
                    {mode.charAt(0).toUpperCase() + mode.slice(1)}
                  </button>
                {/each}
              </div>

              <!-- Daily: every N days -->
              {#if repeatMode === 'daily'}
                <div class="flex items-center gap-2">
                  <span class="text-body-sm text-mute">Every</span>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    bind:value={repeatEveryN}
                    class="w-20 h-9 px-2 rounded-md bg-surface border border-hairline-strong text-body-sm text-ink font-mono text-center focus:outline-none focus:border-accent-green"
                  />
                  <span class="text-body-sm text-mute">{repeatEveryN === 1 ? 'day' : 'days'}</span>
                </div>
              {/if}

              <!-- Weekly: day-of-week buttons -->
              {#if repeatMode === 'weekly'}
                <div class="flex flex-wrap gap-1.5">
                  {#each WEEKDAY_NAMES as name, i}
                    <button
                      type="button"
                      onclick={() => toggleDayOfWeek(i)}
                      class="px-2.5 py-1.5 rounded-md text-caption-md font-medium border transition-all duration-200 cursor-pointer
                        {repeatDaysOfWeek.includes(i)
                          ? 'bg-accent-green text-canvas border-accent-green'
                          : 'bg-surface text-mute border-hairline-strong hover:text-ink hover:border-accent-green'}"
                    >
                      {name}
                    </button>
                  {/each}
                </div>
                {#if repeatDaysOfWeek.length === 0}
                  <p class="text-caption-sm text-accent-yellow">Pick at least one day of the week.</p>
                {/if}
              {/if}

              <!-- Monthly: comma-separated dates -->
              {#if repeatMode === 'monthly'}
                <div class="space-y-1.5">
                  <input
                    type="text"
                    bind:value={repeatDatesInput}
                    placeholder="1, 15, !2  (e.g. 1st, 15th, 2nd-to-last)"
                    class="w-full h-9 px-3 rounded-md bg-surface border border-hairline-strong text-body-sm text-ink placeholder:text-stone font-mono focus:outline-none focus:border-accent-green"
                  />
                  <p class="text-caption-sm text-mute leading-relaxed">
                    Comma-separated day-of-month (1–28). Prefix with
                    <span class="font-mono text-ink">!</span> to count from
                    the end: <span class="font-mono">!1</span> = last day,
                    <span class="font-mono">!2</span> = 2nd-to-last.
                  </p>
                </div>
              {/if}
            </div>
          {/if}
        </div>
        <div class="flex justify-between items-center space-x-3 mt-8 pt-6 border-t border-hairline-soft">
          {#if modal.kind === 'edit'}
            <button
              type="button"
              onclick={deleteFromModal}
              class="px-4 py-2.5 rounded-xl text-accent-red hover:bg-accent-red-soft transition-colors cursor-pointer text-body-sm font-bold flex items-center gap-2"
            >
              <Trash2 size={14} /> Delete
            </button>
          {:else}
            <div></div>
          {/if}
          <div class="flex space-x-3">
            <button
              type="button"
              onclick={closeModal}
              class="px-5 py-2.5 rounded-xl text-ash hover:text-ink hover:bg-surface-elevated transition-colors cursor-pointer text-body-strong"
            >Cancel</button>
            <button
              type="submit"
              class="gpu px-6 py-2.5 rounded-xl bg-accent-green text-canvas hover:bg-green-400 transition-colors text-body-strong cursor-pointer shadow-[0_0_15px_rgba(89,212,153,0.2)]"
            >{modal.kind === 'edit' ? 'Save Changes' : 'Create Task'}</button>
          </div>
        </div>
      </form>
    </div>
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
    background: rgba(255, 255, 255, 0.08);
    border-radius: 9999px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb:hover {
    background: rgba(255, 255, 255, 0.16);
  }
</style>
