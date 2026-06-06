// Helper module for backup sync. Owns the data-shape of the localStorage
// snapshot inside the backup zip and the dedup logic that runs on sync.

import type { Task, RepeatConfig } from "./tasksStore.svelte";
import type { Lock } from "./locksStore.svelte";
import type { Settings } from "./settingsStore";

/** All localStorage keys we round-trip through the backup. */
export const SNAPSHOT_KEYS = {
  tasks: "lockin_tasks_v1",
  locks: "lockin_locks_v1",
  settings: "lockin_settings",
} as const;

export type LocalStorageSnapshot = {
  tasks: Task[];
  locks: Lock[];
  settings: Settings | null;
};

/** Build a JSON string containing all the user-data localStorage entries. */
export function snapshotLocalStorage(): string {
  const out: Record<string, unknown> = {};
  if (typeof localStorage === "undefined") {
    return JSON.stringify({ tasks: [], locks: [], settings: null });
  }
  for (const key of Object.values(SNAPSHOT_KEYS)) {
    const raw = localStorage.getItem(key);
    if (raw == null) continue;
    try { out[key] = JSON.parse(raw); } catch { out[key] = null; }
  }
  return JSON.stringify(out);
}

/** Parse a localStorage snapshot out of a zip's localstorage.json. */
export function parseLocalStorageSnapshot(json: string): LocalStorageSnapshot {
  const empty: LocalStorageSnapshot = { tasks: [], locks: [], settings: null };
  if (!json) return empty;
  let parsed: any;
  try { parsed = JSON.parse(json); } catch { return empty; }
  if (!parsed || typeof parsed !== "object") return empty;
  return {
    tasks: Array.isArray(parsed[SNAPSHOT_KEYS.tasks]) ? parsed[SNAPSHOT_KEYS.tasks] : [],
    locks: Array.isArray(parsed[SNAPSHOT_KEYS.locks]) ? parsed[SNAPSHOT_KEYS.locks] : [],
    settings: parsed[SNAPSHOT_KEYS.settings] && typeof parsed[SNAPSHOT_KEYS.settings] === "object"
      ? parsed[SNAPSHOT_KEYS.settings]
      : null,
  };
}

// ───────────────────────── Task dedup ─────────────────────────

/**
 * Stable fingerprint for a task's *content* (ignoring id, done, deletedAt).
 * Two tasks with the same fingerprint are considered the same task and
 * only one will be kept — the local one wins (per the spec: "it will not
 * override anything").
 */
export function taskFingerprint(t: Task): string {
  const r = t.repeat ?? { mode: "none" } as RepeatConfig;
  // Sort keys to make JSON stable.
  const repeat = JSON.stringify(r, Object.keys(r).sort());
  return [
    t.title.trim().toLowerCase(),
    t.dateStr,
    t.parentId ?? 0,
    t.notes?.trim().toLowerCase() ?? "",
    t.priority ?? "medium",
    repeat,
  ].join("|");
}

/**
 * Merge incoming tasks into the local list, deduping by content fingerprint.
 * Local tasks are never mutated and never removed. Returns the new list
 * plus counts for the report.
 */
export function mergeTasks(local: Task[], incoming: Task[]): { merged: Task[]; added: number; deduped: number } {
  if (incoming.length === 0) return { merged: local.slice(), added: 0, deduped: 0 };
  const seen = new Set(local.map(taskFingerprint));
  const nextId = (max: number) => max + 1;
  let maxId = local.reduce((m, t) => Math.max(m, t.id), 0);
  const out = local.slice();
  let added = 0;
  let deduped = 0;
  for (const t of incoming) {
    const fp = taskFingerprint(t);
    if (seen.has(fp)) { deduped++; continue; }
    // Reassign a new id so the imported task can never collide with a
    // local task id and so it isn't accidentally treated as the same row.
    maxId = nextId(maxId);
    out.push({ ...t, id: maxId });
    seen.add(fp);
    added++;
  }
  return { merged: out, added, deduped };
}

// ───────────────────────── Lock dedup ─────────────────────────

export function lockFingerprint(l: Lock): string {
  return [
    l.appName.trim().toLowerCase(),
    l.tag.trim().toLowerCase().replace(/\s*,\s*/g, ",").split(",").sort().join(","),
  ].join("|");
}

export function mergeLocks(local: Lock[], incoming: Lock[]): { merged: Lock[]; added: number; deduped: number } {
  if (incoming.length === 0) return { merged: local.slice(), added: 0, deduped: 0 };
  const seen = new Set(local.map(lockFingerprint));
  let maxId = local.reduce((m, l) => Math.max(m, l.id), 0);
  const out = local.slice();
  let added = 0;
  let deduped = 0;
  for (const l of incoming) {
    const fp = lockFingerprint(l);
    if (seen.has(fp)) { deduped++; continue; }
    maxId++;
    out.push({ ...l, id: maxId });
    seen.add(fp);
    added++;
  }
  return { merged: out, added, deduped };
}
