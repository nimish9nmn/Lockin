export type Lock = {
    id: number;
    /**
     * The display (renamed) name of the application this lock applies to.
     * The tracker reports the *original* app_name; we compare against the
     * renamed display name at match time, so renaming an app later keeps
     * the lock working without any bookkeeping here.
     */
    appName: string;
    /**
     * Comma-separated list of substrings to match against the window title
     * (case-insensitive). Matches if ANY tag is contained in the title.
     * Examples: "YouTube", "YouTube, Instagram", "Shorts, Reels"
     */
    tag: string;
    createdAt: number;
};

const LOCKS_KEY = 'lockin_locks_v1';

function loadLocks(): Lock[] {
    if (typeof localStorage === 'undefined') return [];
    try {
        const raw = localStorage.getItem(LOCKS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Lock[];
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (e) {
        console.error("Failed to load locks from localStorage:", e);
    }
    return [];
}

function persistLocks(locks: Lock[]) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(LOCKS_KEY, JSON.stringify(locks));
    } catch (e) {
        console.error("Failed to persist locks:", e);
    }
}

/**
 * Push the current lock list to the Rust mirror table
 * (`lockin_locks`). The Rust tracker reads this so lock-in can fire
 * even while the webview is destroyed (close-to-tray). Failures are
 * logged and swallowed — the localStorage copy is still the source
 * of truth for the live window; the mirror is just for the
 * in-tray backstop.
 */
export async function syncLocksToRust(): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
        const { invoke } = await import('@tauri-apps/api/core');
        const rows = locksStore.locks.map((l) => ({
            app_name: l.appName,
            tag: l.tag,
        }));
        await invoke('replace_lockin_locks', { locks: rows });
    } catch (e) {
        console.error('Failed to sync locks to Rust mirror:', e);
    }
}

export const locksStore = $state<{ locks: Lock[] }>({ locks: loadLocks() });

export function addLock(appName: string, tag: string) {
    const trimmedApp = appName.trim();
    const trimmedTag = tag.trim();
    if (!trimmedApp || !trimmedTag) return;
    locksStore.locks.push({
        id: Date.now() + Math.floor(Math.random() * 1000),
        appName: trimmedApp,
        tag: trimmedTag,
        createdAt: Date.now()
    });
    persistLocks(locksStore.locks);
    void syncLocksToRust();
}

export function deleteLock(id: number) {
    locksStore.locks = locksStore.locks.filter(l => l.id !== id);
    persistLocks(locksStore.locks);
    void syncLocksToRust();
}

/** Replace the entire lock list (used by Sync from Backup). */
export function setLocks(next: Lock[]) {
    locksStore.locks = next;
    persistLocks(locksStore.locks);
    void syncLocksToRust();
}

/**
 * Test whether (displayName, windowTitle) matches any active lock.
 * Returns the matched lock (for diagnostics / message), or null.
 *
 * - appName comparison is case-insensitive
 * - tag matching is case-insensitive substring search
 * - multi-tag (comma-separated) acts as OR — any tag matching blocks
 */
export function matchLock(displayName: string, windowTitle: string): Lock | null {
    if (!displayName) return null;
    const displayLower = displayName.toLowerCase();
    const titleLower = (windowTitle || '').toLowerCase();
    for (const lock of locksStore.locks) {
        if (lock.appName.toLowerCase() !== displayLower) continue;
        const orGroups = lock.tag
            .split(',')
            .map(t => t.trim().toLowerCase())
            .filter(Boolean);
        for (const group of orGroups) {
            const andTerms = group.split('+').map(t => t.trim()).filter(Boolean);
            if (andTerms.length > 0 && andTerms.every(term => titleLower.includes(term))) {
                return lock;
            }
        }
    }
    return null;
}

/** Friendly preview of the tag list for the UI ("YouTube, Instagram"). */
export function describeLockTag(tag: string): string {
    return tag
        .split(',')
        .map(group => group.split('+').map(t => t.trim()).filter(Boolean).join(' + '))
        .filter(Boolean)
        .join(', ');
}
