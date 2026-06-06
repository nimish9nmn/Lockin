/**
 * blockCountStore.svelte.ts
 *
 * Tracks how many times the LOCKIN app-blocker has fired today.
 * Persisted in localStorage as { date: 'YYYY-MM-DD', count: number }.
 * Resets automatically when the calendar day rolls over.
 */

const LS_KEY = 'lockin_block_count_v1';

function todayStr(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function loadCount(): number {
    if (typeof localStorage === 'undefined') return 0;
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return 0;
        const parsed = JSON.parse(raw) as { date: string; count: number };
        if (parsed.date === todayStr()) return parsed.count;
        // Different day — stale, treat as zero (will be overwritten on next increment)
        return 0;
    } catch {
        return 0;
    }
}

function persistCount(count: number) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(LS_KEY, JSON.stringify({ date: todayStr(), count }));
    } catch (e) {
        console.error('blockCountStore: failed to persist', e);
    }
}

/** Reactive store — import this singleton everywhere you need the count. */
export const blockCountStore = $state<{ count: number }>({ count: loadCount() });

/** Call this each time the blocker fires (from +layout.svelte's lockin-blocked listener). */
export function incrementBlockCount() {
    // Re-read first so we handle the midnight roll-over case correctly even
    // if the app has been open across days without a refresh.
    const currentSaved = loadCount();
    const next = currentSaved + 1;
    blockCountStore.count = next;
    persistCount(next);
}
