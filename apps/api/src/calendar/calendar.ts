import { getPool } from "../db.js";
import { publishChange } from "../live/changes.js";

/**
 * Dates shown in the Calendar panel. Extensions bring them (bins, and whatever comes later): each
 * gives its whole list, which replaces the one before. A date is a day, never a moment, so it is the
 * same day on every screen.
 */
export type CalendarEntry = { date: string; label: string; colour: string | null };

export type CalendarSource = {
  id: string;
  name: string;
  entries: CalendarEntry[];
  /** What the person must know about these dates (not renewed, running out); null = all is well. */
  problem: string | null;
};

export const MAX_ENTRIES = 2000;
/** An extension gives its dates again at least once a day; two days of silence is a fault to show. */
export const STALE_MS = 48 * 3_600_000;
/** The part that runs the extensions asks for work every few seconds; longer than a restart or an update is a fault. */
export const HOST_SILENT_MS = 5 * 60_000;

/** A real day written YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Check a list from an extension. One wrong date refuses the list: half a calendar looks like a whole one. */
export function parseCalendarEntries(raw: unknown): { ok: true; entries: CalendarEntry[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: "entries must be a list" };
  if (raw.length > MAX_ENTRIES) return { ok: false, error: `At most ${MAX_ENTRIES} dates` };
  const entries: CalendarEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw as (Record<string, unknown> | null)[]) {
    if (!isDay(item?.date)) return { ok: false, error: `"${String(item?.date)}" is not a date (YYYY-MM-DD)` };
    const label = typeof item.label === "string" ? item.label.trim().slice(0, 80) : "";
    if (!label) return { ok: false, error: `${item.date} needs a label` };
    const key = `${item.date} ${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const colour = typeof item.colour === "string" && /^#[0-9a-f]{6}$/i.test(item.colour) ? item.colour : null;
    entries.push({ date: item.date, label, colour });
  }
  // Same day: in the order the extension gave them.
  entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { ok: true, entries };
}

/** What to say about a source's dates: its own words first, then what Nexternel sees itself. */
export function sourceProblem(
  s: { name: string; problem: string | null; status: string; updatedAt: Date },
  now: number,
  hostSeenAt: number
): string | null {
  // When that part itself has stopped, the last status in the database still says "running".
  const hostGone = now - hostSeenAt > HOST_SILENT_MS;
  if (hostGone || s.status === "crashed" || s.status === "waiting" || s.status === "stopped") {
    return `${s.name} is not running. Its dates may be out of date.`;
  }
  if (s.problem) return s.problem;
  if (now - s.updatedAt.getTime() > STALE_MS) return `${s.name} has not renewed its dates for more than 2 days.`;
  return null;
}

export async function setCalendarDates(pluginId: string, entries: CalendarEntry[], problem: string | null): Promise<void> {
  const before = await getPool().query<{ entries: CalendarEntry[]; problem: string | null }>(
    `SELECT entries, problem FROM calendar_dates WHERE plugin_id = $1`,
    [pluginId]
  );
  await getPool().query(
    `INSERT INTO calendar_dates (plugin_id, entries, problem, updated_at) VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (plugin_id) DO UPDATE SET entries = EXCLUDED.entries, problem = EXCLUDED.problem, updated_at = NOW()`,
    [pluginId, JSON.stringify(entries), problem]
  );
  const old = before.rows[0];
  const text = (list: CalendarEntry[]) => list.map((e) => `${e.date}|${e.label}|${e.colour}`).join("\n");
  if (!old || old.problem !== problem || text(old.entries) !== text(entries)) publishChange("calendar");
}

export async function removeCalendarDates(pluginId: string): Promise<void> {
  const r = await getPool().query(`DELETE FROM calendar_dates WHERE plugin_id = $1`, [pluginId]);
  if (r.rowCount) publishChange("calendar");
}

/** Every switched-on extension's dates. `hostSeenAt`: when the part that runs the extensions was last heard. */
export async function listCalendar(hostSeenAt: number, now = Date.now()): Promise<CalendarSource[]> {
  const r = await getPool().query<{
    plugin_id: string; entries: CalendarEntry[]; problem: string | null; updated_at: Date; status: string; name: string | null;
  }>(
    `SELECT c.plugin_id, c.entries, c.problem, c.updated_at, p.status, p.manifest->>'name' AS name
     FROM calendar_dates c JOIN installed_plugins p ON p.id = c.plugin_id
     WHERE p.enabled = TRUE ORDER BY c.plugin_id`
  );
  return r.rows.map((row) => {
    const name = row.name ?? row.plugin_id;
    return {
      id: row.plugin_id,
      name,
      entries: row.entries,
      problem: sourceProblem({ name, problem: row.problem, status: row.status, updatedAt: row.updated_at }, now, hostSeenAt),
    };
  });
}
