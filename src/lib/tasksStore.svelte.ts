export type Task = {
    id: number;
    title: string;
    category: string;
    done: boolean;
    dateStr: string;
    notes?: string;
    priority?: "low" | "medium" | "high" | "extreme";
    parentId?: number;
    deletedAt?: number | null;
    // ─── Recurrence ───
    repeat?: RepeatConfig;
};

export type RepeatMode = 'none' | 'daily' | 'weekly' | 'monthly';

export type RepeatConfig = {
    mode: RepeatMode;
    // daily: every N days (1 = every day, 2 = every other day, …)
    everyN?: number;
    // weekly: which days of the week (0=Sun … 6=Sat)
    daysOfWeek?: number[];
    // monthly: which day(s) of the month.
    //   positive ints 1..31  → that calendar day (clamped to month length)
    //   negative ints -1..-31 → counting from end of month (-1 = last day,
    //                            -2 = 2nd-to-last, …)
    dates?: number[];
};

/** Friendly summary used in the task row and the modal. */
export function describeRepeat(t: Task): string | null {
    const r = t.repeat;
    if (!r || r.mode === 'none') return null;
    if (r.mode === 'daily') {
        const n = Math.max(1, r.everyN ?? 1);
        return n === 1 ? 'Daily' : `Every ${n} days`;
    }
    if (r.mode === 'weekly') {
        const days = (r.daysOfWeek ?? []).slice().sort((a, b) => a - b);
        if (days.length === 0) return 'Weekly (no days)';
        if (days.length === 7) return 'Weekly · every day';
        const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return `Weekly · ${days.map(d => names[d]).join(', ')}`;
    }
    if (r.mode === 'monthly') {
        const dates = (r.dates ?? []).slice().sort((a, b) => a - b);
        if (dates.length === 0) return 'Monthly (no dates)';
        const fmt = (d: number) =>
            d < 0
                ? `${Math.abs(d)}${absSuffix(Math.abs(d))} from end`
                : `${d}${ordSuffix(d)}`;
        return `Monthly · ${dates.map(fmt).join(', ')}`;
    }
    return null;
}

function ordSuffix(n: number): string {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
}
function absSuffix(n: number): string {
    return n === 1 ? ' day' : ' days';
}

const DAY_MS = 86_400_000;

function parseYMD(s: string): { y: number; m: number; d: number } {
    const [y, m, d] = s.split('-').map(Number);
    return { y, m, d };
}
function toYMD(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}
function addDays(d: Date, n: number): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}
function lastDayOfMonth(y: number, m1to12: number): number {
    return new Date(y, m1to12, 0).getDate();
}
function nthFromEnd(y: number, m1to12: number, n: number): number {
    const last = lastDayOfMonth(y, m1to12);
    return Math.max(1, last - n + 1);
}

/**
 * Compute the next due date for a completed repeating task.
 * Returns null if there is no next occurrence (no repeat config).
 */
export function computeNextOccurrence(t: Task): string | null {
    const r = t.repeat;
    if (!r || r.mode === 'none') return null;
    const { y, m, d } = parseYMD(t.dateStr);
    const today = new Date();

    if (r.mode === 'daily') {
        const n = Math.max(1, r.everyN ?? 1);
        let candidate = addDays(new Date(y, m - 1, d), n);
        // If the next occurrence would still be in the past (task was
        // completed late), keep stepping forward so the user never gets
        // stuck on a "due in the past" task.
        while (candidate < new Date(today.getFullYear(), today.getMonth(), today.getDate())) {
            candidate = addDays(candidate, n);
        }
        return toYMD(candidate);
    }

    if (r.mode === 'weekly') {
        const days = (r.daysOfWeek ?? []).slice().sort((a, b) => a - b);
        if (days.length === 0) return null;
        const base = new Date(y, m - 1, d);
        // Try the same calendar week first, then subsequent weeks.
        for (let week = 0; week < 8; week++) {
            for (const dow of days) {
                const cand = addDays(base, week * 7 + (dow - base.getDay()));
                if (cand > base) {
                    return toYMD(cand);
                }
            }
        }
        return null;
    }

    if (r.mode === 'monthly') {
        const dates = (r.dates ?? []).slice();
        if (dates.length === 0) return null;
        const baseMonth = new Date(y, m - 1, 1);
        // Try the next 24 months — far beyond any reasonable use case.
        for (let monthOffset = 1; monthOffset <= 24; monthOffset++) {
            const cm = new Date(baseMonth.getFullYear(), baseMonth.getMonth() + monthOffset, 1);
            for (const spec of dates) {
                let day: number;
                if (spec < 0) {
                    day = nthFromEnd(cm.getFullYear(), cm.getMonth() + 1, -spec);
                } else {
                    day = Math.min(spec, lastDayOfMonth(cm.getFullYear(), cm.getMonth() + 1));
                }
                const cand = new Date(cm.getFullYear(), cm.getMonth(), day);
                if (cand >= new Date(y, m - 1, d + 1)) {
                    return toYMD(cand);
                }
            }
        }
        return null;
    }
    return null;
}

export type PlannerEvent = {
    id: number;
    title: string;
    notes?: string;
    dateStr: string;
    iconName: string;
    color: string;
};

const TASKS_KEY = 'lockin_tasks_v1';
const EVENTS_KEY = 'lockin_events_v1';

const getTodayStr = () => new Date().toISOString().split('T')[0];
const getTomorrowStr = () => new Date(Date.now() + 86400000).toISOString().split('T')[0];
const getYesterdayStr = () => new Date(Date.now() - 86400000).toISOString().split('T')[0];

function loadTasks(): Task[] {
    if (typeof localStorage === 'undefined') return defaultTasks();
    try {
        const raw = localStorage.getItem(TASKS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Task[];
            if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
    } catch (e) {
        console.error("Failed to load tasks from localStorage:", e);
    }
    return defaultTasks();
}

function loadEvents(): PlannerEvent[] {
    if (typeof localStorage === 'undefined') return [];
    try {
        const raw = localStorage.getItem(EVENTS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as PlannerEvent[];
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (e) {
        console.error("Failed to load events from localStorage:", e);
    }
    return [];
}

function defaultTasks(): Task[] {
    return [];
}

function persistTasks(tasks: Task[]) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    } catch (e) {
        console.error("Failed to persist tasks:", e);
    }
}

function persistEvents(events: PlannerEvent[]) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(EVENTS_KEY, JSON.stringify(events));
    } catch (e) {
        console.error("Failed to persist events:", e);
    }
}

export const taskStore = $state<{ tasks: Task[] }>({ tasks: loadTasks() });
export const eventStore = $state<{ events: PlannerEvent[] }>({ events: loadEvents() });

export function addTask(
    title: string,
    dateStr: string,
    priority: "low" | "medium" | "high" | "extreme" = "medium",
    notes: string = "",
    parentId?: number,
    repeat?: RepeatConfig
) {
    taskStore.tasks.push({
        id: Date.now() + Math.floor(Math.random() * 1000),
        title,
        category: "General",
        done: false,
        dateStr,
        priority,
        notes,
        parentId,
        repeat: repeat && repeat.mode !== 'none' ? repeat : undefined
    });
    persistTasks(taskStore.tasks);
}

export function toggleTask(id: number) {
    const t = taskStore.tasks.find(x => x.id === id);
    if (!t) return;

    const subs = taskStore.tasks.filter(s => s.parentId === id && !s.deletedAt);
    const wasOpen = !t.done;

    // Prevent marking a task as done if any of its subtasks are still open
    if (wasOpen && subs.some(s => !s.done)) {
        return;
    }

    // If we're marking an open repeating task as done, spawn the next
    // occurrence right away. Uncompleting never spawns anything.
    t.done = !t.done;
    persistTasks(taskStore.tasks);

    if (wasOpen && t.done && t.repeat && t.repeat.mode !== 'none') {
        const nextDate = computeNextOccurrence(t);
        if (nextDate) {
            const nextId = Date.now() + Math.floor(Math.random() * 1000) + 1;
            taskStore.tasks.push({
                id: nextId,
                title: t.title,
                category: t.category,
                done: false,
                dateStr: nextDate,
                priority: t.priority,
                notes: t.notes,
                repeat: { ...t.repeat }
            });
            
            // Carry over all subtasks to the new occurrence
            subs.forEach((sub, idx) => {
                taskStore.tasks.push({
                    id: nextId + idx + 10,
                    title: sub.title,
                    category: sub.category,
                    done: false, // subtasks start fresh on the new occurrence
                    dateStr: nextDate,
                    priority: sub.priority,
                    notes: sub.notes,
                    parentId: nextId
                });
            });

            persistTasks(taskStore.tasks);
        }
    }
}

export function deleteTask(id: number) {
    // Soft-delete: mark the task and all its subtasks as deleted
    const now = Date.now();
    const toDelete = new Set<number>([id]);
    let changed = true;
    while (changed) {
        changed = false;
        for (const t of taskStore.tasks) {
            if (t.parentId && toDelete.has(t.parentId) && !toDelete.has(t.id)) {
                toDelete.add(t.id);
                changed = true;
            }
        }
    }
    for (const t of taskStore.tasks) {
        if (toDelete.has(t.id)) t.deletedAt = now;
    }
    persistTasks(taskStore.tasks);
}

export function restoreTask(id: number) {
    // Restore the task and all its subtasks
    const toRestore = new Set<number>([id]);
    let changed = true;
    while (changed) {
        changed = false;
        for (const t of taskStore.tasks) {
            if (t.parentId && toRestore.has(t.parentId) && !toRestore.has(t.id)) {
                toRestore.add(t.id);
                changed = true;
            }
        }
    }
    for (const t of taskStore.tasks) {
        if (toRestore.has(t.id)) t.deletedAt = null;
    }
    persistTasks(taskStore.tasks);
}

export function permanentlyDeleteTask(id: number) {
    taskStore.tasks = taskStore.tasks.filter(x => x.id !== id && x.parentId !== id);
    persistTasks(taskStore.tasks);
}

export function emptyDeleted() {
    taskStore.tasks = taskStore.tasks.filter(x => !x.deletedAt);
    persistTasks(taskStore.tasks);
}

export function clearCompleted() {
    taskStore.tasks = taskStore.tasks.filter(x => !(x.done && !x.deletedAt));
    persistTasks(taskStore.tasks);
}

export function updateTask(id: number, updates: Partial<Omit<Task, 'id'>>) {
    const t = taskStore.tasks.find(x => x.id === id);
    if (t) Object.assign(t, updates);
    persistTasks(taskStore.tasks);
}

/** Replace the entire task list (used by Sync from Backup). */
export function setTasks(next: Task[]) {
    taskStore.tasks = next;
    persistTasks(taskStore.tasks);
}

export function getSubtasks(parentId: number): Task[] {
    return taskStore.tasks.filter(t => t.parentId === parentId);
}

export function getDeletedTasks(): { top: Task[]; subtasks: Map<number, Task[]> } {
    const deleted = taskStore.tasks.filter(t => t.deletedAt);
    const top = deleted.filter(t => !t.parentId).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
    const subtasks = new Map<number, Task[]>();
    for (const t of top) {
        subtasks.set(t.id, deleted.filter(s => s.parentId === t.id).sort((a, b) => (a.deletedAt || 0) - (b.deletedAt || 0)));
    }
    return { top, subtasks };
}

export function getCompletionPercent(parentId: number): { done: number; total: number; pct: number } {
    const subs = getSubtasks(parentId).filter(s => !s.deletedAt);
    if (subs.length === 0) return { done: 0, total: 0, pct: 0 };
    const done = subs.filter(s => s.done).length;
    return { done, total: subs.length, pct: Math.round((done / subs.length) * 100) };
}

export function addEvent(title: string, dateStr: string, iconName: string, color: string, notes: string = "") {
    eventStore.events.push({
        id: Date.now() + Math.random(),
        title,
        dateStr,
        iconName,
        color,
        notes
    });
    persistEvents(eventStore.events);
}

export function deleteEvent(id: number) {
    eventStore.events = eventStore.events.filter(x => x.id !== id);
    persistEvents(eventStore.events);
}
