import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";

let db: Database | null = null;

export type TimeRange = 'today' | 'yesterday' | 'week' | 'month' | 'year' | '5y' | string;

export async function getDb() {
  if (!db) {
    try {
      console.log("DB: Loading lockin.db...");
      db = await Database.load("sqlite:lockin.db");
    } catch (e) {
      console.error("DB: Failed to load lockin.db", e);
    }
  }
  return db as Database;
}

export function getTimeFilter(range: string): { filter: string, params: any[] } {
  if (range.match(/^\d{4}-\d{2}-\d{2}$/)) {
    return { filter: "a.date_str = ?", params: [range] };
  }

  // Filters against app_daily_usage.date_str (Local::now() string set by the Rust tracker).
  // SQLite's date('now', 'localtime') uses the OS local time, which on Windows is
  // whatever the user has set in Date & Time settings.
  switch (range) {
    case 'today':
      return { filter: "a.date_str = date('now', 'localtime')", params: [] };
    case 'yesterday':
      return { filter: "a.date_str = date('now', 'localtime', '-1 day')", params: [] };
    case 'week':
      return { filter: "a.date_str >= date('now', 'localtime', '-7 days')", params: [] };
    case 'month':
      return { filter: "a.date_str >= date('now', 'localtime', '-30 days')", params: [] };
    case 'year':
      return { filter: "a.date_str >= date('now', 'localtime', '-1 year')", params: [] };
    case '5y':
      return { filter: "a.date_str >= date('now', 'localtime', '-5 years')", params: [] };
    default:
      return { filter: "a.date_str = date('now', 'localtime')", params: [] };
  }
}

/**
 * One-time backfill of app_daily_usage from activity_sessions.
 *
 * Why this exists:
 * - Migration v3 (app_daily_usage + app_total_usage) was added recently.
 * - The new Pulse page queries app_daily_usage, not activity_log.
 * - Any usage tracked BEFORE the migration was running still lives in
 *   activity_sessions (with accurate end_time - start_time durations)
 *   and activity_log, but not in app_daily_usage.
 *
 * Behaviour:
 * - Groups every session by (app_name, local_date).
 * - INSERT OR IGNORE: only writes rows that don't already exist, so
 *   today's live-tracked totals (which the Rust tracker is updating in
 *   real time) are never overwritten or double-counted.
 * - Idempotent: safe to call on every app launch.
 */
export async function backfillDailyUsage(): Promise<{ rowsAdded: number }> {
  try {
    const database = await getDb();

    // Skip entirely if we've already backfilled (faster than re-grouping).
    const flag = await database.select<{ count: number }[]>(
      "SELECT COUNT(*) as count FROM app_daily_usage"
    );
    const alreadyHas = (flag[0]?.count ?? 0) > 0;

    // Count sessions that DON'T yet have a corresponding app_daily_usage row
    // for their (app, local_date). If zero, nothing to do.
    const candidates = await database.select<{ n: number }[]>(
      `SELECT COUNT(*) as n
       FROM activity_sessions s
       WHERE s.start_time IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM app_daily_usage d
           WHERE d.app_name = s.app_name
             AND d.date_str = date(s.start_time, 'localtime')
         )`
    );
    const candidateCount = candidates[0]?.n ?? 0;
    if (candidateCount === 0) {
      return { rowsAdded: 0 };
    }
    // If app_daily_usage is empty AND there are sessions to backfill,
    // proceed even if alreadyHas is true (empty table case).
    void alreadyHas;

    const before = (await database.select<{ count: number }[]>(
      "SELECT COUNT(*) as count FROM app_daily_usage"
    ))[0]?.count ?? 0;

    await database.execute(
      `INSERT OR IGNORE INTO app_daily_usage (app_name, date_str, total_seconds, category)
       SELECT
         s.app_name,
         date(s.start_time, 'localtime') as date_str,
         SUM(
           CAST((strftime('%s', COALESCE(s.end_time, CURRENT_TIMESTAMP)) - strftime('%s', s.start_time)) AS INTEGER)
         ) as total_seconds,
         COALESCE((SELECT category FROM app_categories WHERE app_name = s.app_name), 'neutral') as category
       FROM activity_sessions s
       WHERE s.start_time IS NOT NULL
       GROUP BY s.app_name, date(s.start_time, 'localtime')`
    );

    const after = (await database.select<{ count: number }[]>(
      "SELECT COUNT(*) as count FROM app_daily_usage"
    ))[0]?.count ?? 0;

    return { rowsAdded: after - before };
  } catch (e) {
    console.error("DB: backfillDailyUsage failed:", e);
    return { rowsAdded: 0 };
  }
}

export async function checkDbStatus() {
  try {
    const database = await getDb();
    const logCount = await database.select<{ count: number }[]>("SELECT COUNT(*) as count FROM activity_log");
    const sessionCount = await database.select<{ count: number }[]>("SELECT COUNT(*) as count FROM activity_sessions");
    return { logCount: logCount[0].count, sessionCount: sessionCount[0].count };
  } catch (e) {
    console.error("DB STATUS CHECK FAILED:", e);
    return null;
  }
}

export async function getTrackingHistory(limit = 50) {
  try {
    const database = await getDb();
    return await database.select<{ app_name: string; window_title: string; start_time: string; duration: number | null }[]>(
      `SELECT
        app_name,
        window_title,
        strftime('%H:%M:%S', datetime(start_time, 'localtime')) as start_time,
        CASE
          WHEN end_time IS NOT NULL THEN (strftime('%s', end_time) - strftime('%s', start_time))
          ELSE (strftime('%s', CURRENT_TIMESTAMP) - strftime('%s', start_time))
        END as duration
       FROM activity_sessions
       ORDER BY id DESC
       LIMIT ?`,
       [limit]
    );
  } catch (e) {
    console.error("DB: Failed to fetch history:", e);
    return [];
  }
}

export async function getStats(range: TimeRange = 'today') {
  const database = await getDb();
  const { filter, params } = getTimeFilter(range);

  // Joins with app_categories so the productive_seconds total reflects the
  // user's *current* tag (not the stale category baked into the aggregate row
  // at heartbeat time). Total seconds are unaffected.
  const res = await database.select<{ total_seconds: number; app_count: number; productive_seconds: number }[]>(
    `SELECT
      COALESCE(SUM(a.total_seconds), 0) as total_seconds,
      COUNT(DISTINCT a.app_name) as app_count,
      COALESCE(SUM(CASE WHEN COALESCE(c.category, 'neutral') = 'productive' THEN a.total_seconds ELSE 0 END), 0) as productive_seconds
     FROM app_daily_usage a
     LEFT JOIN app_categories c ON c.app_name = a.app_name
     WHERE ${filter}`,
     params
  );
  return res[0] || { total_seconds: 0, app_count: 0, productive_seconds: 0 };
}

export async function getSummary(range: TimeRange = 'today') {
  const database = await getDb();
  const { filter, params } = getTimeFilter(range);

  return await database.select<{ app_name: string; count: number; category: string }[]>(
    `SELECT a.app_name,
            COALESCE(SUM(a.total_seconds), 0) as count,
            COALESCE(c.category, 'neutral') as category
     FROM app_daily_usage a
     LEFT JOIN app_categories c ON c.app_name = a.app_name
     WHERE ${filter}
     GROUP BY a.app_name, c.category
     ORDER BY count DESC`,
    params
  );
}

export async function setCategory(appName: string, category: string) {
  const database = await getDb();
  await database.execute(
    "INSERT OR REPLACE INTO app_categories (app_name, category) VALUES (?, ?)",
    [appName, category]
  );
}

export async function getAppCategory(appName: string): Promise<string> {
  try {
    const database = await getDb();
    const res = await database.select<{ category: string }[]>(
      "SELECT category FROM app_categories WHERE app_name = ?",
      [appName]
    );
    return res[0]?.category || 'neutral';
  } catch (e) {
    console.error("DB: Failed to fetch category:", e);
    return 'neutral';
  }
}

// ─── App Display-Name Renames ──────────────────────────────────────────────

export type AppRename = { app_name: string; display_name: string };

export async function getAllRenames(): Promise<AppRename[]> {
  try {
    const database = await getDb();
    return await database.select<AppRename[]>(
      "SELECT app_name, display_name FROM app_renames"
    );
  } catch (e) {
    console.error("DB: Failed to fetch renames:", e);
    return [];
  }
}

export async function renameApp(appName: string, displayName: string) {
  const database = await getDb();
  const trimmed = displayName.trim();
  if (!trimmed) return;
  await database.execute(
    `INSERT INTO app_renames (app_name, display_name, created_at, updated_at)
     VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(app_name) DO UPDATE SET
       display_name = excluded.display_name,
       updated_at = CURRENT_TIMESTAMP`,
    [appName, trimmed]
  );
}

export async function resetAppName(appName: string) {
  try {
    const database = await getDb();
    await database.execute(
      "DELETE FROM app_renames WHERE app_name = ?",
      [appName]
    );
  } catch (e) {
    console.error("DB: Failed to reset app name:", e);
  }
}

export type AppTotal = {
  app_name: string;
  total_seconds: number;
  category: string;
  first_seen: string | null;
  last_seen: string | null;
};

export async function getAppTotalUsage(appName: string): Promise<number> {
  try {
    return await invoke<number>("get_app_total_usage", { appName });
  } catch (e) {
    console.error("DB: Failed to fetch app total:", e);
    return 0;
  }
}

export async function getAllAppTotals(): Promise<AppTotal[]> {
  try {
    const rows = await invoke<[string, number, string, string | null, string | null][]>("get_all_app_totals");
    return rows.map(([app_name, total_seconds, category, first_seen, last_seen]) => ({
      app_name,
      total_seconds,
      category,
      first_seen,
      last_seen
    }));
  } catch (e) {
    console.error("DB: Failed to fetch all app totals:", e);
    return [];
  }
}

export async function getAppDailyHistory(appName: string, days: number): Promise<{ date: string; seconds: number }[]> {
  try {
    const rows = await invoke<[string, number][]>("get_app_daily_history", { appName, days });
    return rows.map(([date, seconds]) => ({ date, seconds }));
  } catch (e) {
    console.error("DB: Failed to fetch app daily history:", e);
    return [];
  }
}

// ─── Arbitrary Date-Set Queries (used by the Planner Analytics modal) ─────

export type DateRangeStat = {
  app_name: string;
  total_seconds: number;
  category: string;
};

export async function getDateRangeSummary(dateStrs: string[]): Promise<DateRangeStat[]> {
  if (dateStrs.length === 0) return [];
  try {
    const database = await getDb();
    const placeholders = dateStrs.map(() => '?').join(',');
    return await database.select<DateRangeStat[]>(
      `SELECT a.app_name,
              COALESCE(SUM(a.total_seconds), 0) as total_seconds,
              COALESCE(c.category, 'neutral') as category
       FROM app_daily_usage a
       LEFT JOIN app_categories c ON c.app_name = a.app_name
       WHERE a.date_str IN (${placeholders})
       GROUP BY a.app_name, c.category
       ORDER BY total_seconds DESC`,
      dateStrs
    );
  } catch (e) {
    console.error("DB: Failed to fetch date-range summary:", e);
    return [];
  }
}

export type DateRangeTotals = { total_seconds: number; app_count: number; productive_seconds: number };

export async function getDateRangeStats(dateStrs: string[]): Promise<DateRangeTotals> {
  if (dateStrs.length === 0) return { total_seconds: 0, app_count: 0, productive_seconds: 0 };
  try {
    const database = await getDb();
    const placeholders = dateStrs.map(() => '?').join(',');
    const res = await database.select<DateRangeTotals[]>(
      `SELECT
         COALESCE(SUM(a.total_seconds), 0) as total_seconds,
         COUNT(DISTINCT a.app_name) as app_count,
         COALESCE(SUM(CASE WHEN COALESCE(c.category, 'neutral') = 'productive' THEN a.total_seconds ELSE 0 END), 0) as productive_seconds
       FROM app_daily_usage a
       LEFT JOIN app_categories c ON c.app_name = a.app_name
       WHERE a.date_str IN (${placeholders})`,
      dateStrs
    );
    return res[0] || { total_seconds: 0, app_count: 0, productive_seconds: 0 };
  } catch (e) {
    console.error("DB: Failed to fetch date-range stats:", e);
    return { total_seconds: 0, app_count: 0, productive_seconds: 0 };
  }
}

export async function closeDb() {
  if (db) {
    try {
      await db.close();
      db = null;
    } catch (e) {
      console.error("DB: Failed to close lockin.db", e);
    }
  }
}
