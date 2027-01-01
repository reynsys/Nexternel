import { deviceItemName } from "@nexternel/domain";
import { getPool } from "../db.js";
import { publishChange } from "../live/changes.js";
import { SwitchRepeats } from "./switch-repeats.js";

/**
 * The Activity log: what happened in Nexternel, newest first, kept 30 days — like the log screen of
 * the earlier Nexternel. It brings together what is already recorded (a device going offline and
 * coming back, restarts: device_connection_events; board updates: board_update_log) and what is
 * written here: switches turning on or off (and who or what did it), dashboards made, saved or
 * deleted, and Nexternel's own events (started, the message service lost and back, backups).
 */

export type ActivityKind = "device" | "switch" | "update" | "dashboard" | "system" | "automation" | "security" | "list";

export async function ensureActivitySchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS activity_log (
      id         BIGSERIAL PRIMARY KEY,
      at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      kind       VARCHAR(24) NOT NULL,
      device_id  UUID REFERENCES devices(id) ON DELETE SET NULL,
      text       TEXT NOT NULL,
      who        VARCHAR(100)
    );
    CREATE INDEX IF NOT EXISTS idx_activity_log_at ON activity_log (at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_log_device ON activity_log (device_id, at DESC);
    ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS automation_id UUID;
    ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS automation_name TEXT;
    ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS result VARCHAR(12);
    ALTER TABLE activity_log ADD COLUMN IF NOT EXISTS detail TEXT;
    CREATE INDEX IF NOT EXISTS idx_activity_log_automation ON activity_log (automation_id, at DESC) WHERE automation_id IS NOT NULL;
  `);
}

/** What an automation did: its name then (it may be renamed or deleted later), how it went, and per item. */
export type AutomationEntry = { id: string; name: string; result: "ok" | "problem" | "stopped"; detail: string };

/** Write one entry (never fails the caller). */
export async function logActivity(entry: {
  kind: ActivityKind;
  text: string;
  deviceId?: string | null;
  who?: string | null;
  automation?: AutomationEntry;
}): Promise<void> {
  const a = entry.automation;
  try {
    await getPool().query(
      `INSERT INTO activity_log (kind, device_id, text, who, automation_id, automation_name, result, detail) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [entry.kind, entry.deviceId ?? null, entry.text.slice(0, 1000), entry.who?.slice(0, 100) ?? null, a?.id ?? null, a?.name ?? null, a?.result ?? null, a?.detail.slice(0, 2000) ?? null]
    );
    publishChange("activity");
  } catch {
    /* the log is never a reason for something else to fail */
  }
}

/** Switch commands sent from Nexternel, so the board's answer can say who switched it. */
const commands = new Map<string, { who: string; value: boolean; at: number }>();

export function noteSwitchCommand(capabilityId: string, value: boolean, who: string): void {
  commands.set(capabilityId, { who, value, at: Date.now() });
}

/** Who sent the command this switch is answering right now (null: nobody through Nexternel). */
export function switchedBy(capabilityId: string): string | null {
  const cmd = commands.get(capabilityId);
  return cmd && Date.now() - cmd.at < 20_000 ? cmd.who : null;
}

/** Switches the board turns on and off by itself again and again: a summary instead of every change. */
const repeats = new SwitchRepeats();

/** A switch's state changed (a live message from the board, not a kept one). */
export async function logSwitchChange(capabilityId: string, value: boolean): Promise<void> {
  const cmd = commands.get(capabilityId);
  const fromNexternel = cmd && cmd.value === value && Date.now() - cmd.at < 20_000;
  if (cmd && fromNexternel) commands.delete(capabilityId);
  const verdict = fromNexternel ? ({ kind: "write" } as const) : repeats.note(capabilityId, Date.now());
  if (verdict.kind === "quiet") return;
  try {
    const r = await getPool().query<{ device_id: string; device: string; name: string }>(
      `SELECT c.device_id, d.name AS device, COALESCE(NULLIF(c.custom_name, ''), c.name) AS name
         FROM capabilities c JOIN devices d ON d.id = c.device_id WHERE c.id = $1`,
      [capabilityId]
    );
    const row = r.rows[0];
    if (!row) return;
    const name = deviceItemName(row.device, row.name, " · ");
    const text =
      verdict.kind === "busy"
        ? `${name} keeps turning on and off by itself — from now on one line an hour says how often`
        : verdict.kind === "summary"
          ? `${name} turned on or off ${verdict.count} times by itself in the last ${verdict.minutes} minutes`
          : `${name} turned ${value ? "on" : "off"}${fromNexternel ? "" : " (at the switch, or by the board itself)"}`;
    await logActivity({ kind: "switch", deviceId: row.device_id, text, who: fromNexternel ? cmd!.who : null });
  } catch {
    /* see logActivity */
  }
}

/** A reading whose board stopped (or started again) being able to read its sensor. */
export async function logSensorAnswer(capabilityId: string, answering: boolean): Promise<void> {
  try {
    const r = await getPool().query<{ device_id: string; device: string; name: string }>(
      `SELECT c.device_id, d.name AS device, COALESCE(NULLIF(c.custom_name, ''), c.name) AS name
         FROM capabilities c JOIN devices d ON d.id = c.device_id WHERE c.id = $1`,
      [capabilityId]
    );
    const row = r.rows[0];
    if (!row) return;
    const text = answering
      ? `${row.device} · ${row.name} reads again`
      : `${row.device} · ${row.name} is not answering — the board is online but cannot read this sensor`;
    await logActivity({ kind: "device", deviceId: row.device_id, text });
  } catch {
    /* see logActivity */
  }
}

export type ActivityEntry = { at: string; kind: ActivityKind; deviceId: string | null; device: string | null; text: string; who: string | null; automation: string | null; result: AutomationEntry["result"] | null; detail: string | null };

/** Newest first; `before` (an ISO time) pages back; filter by kind or device. */
export async function listActivity(opts: { kind?: ActivityKind; deviceId?: string; automationId?: string; before?: string; limit?: number }): Promise<ActivityEntry[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const r = await getPool().query<ActivityEntry>(
    `SELECT x.at, x.kind, x."deviceId", x.device, x.text, x.who, x.automation, x.result, x.detail FROM (
       SELECT a.at, a.kind, a.device_id AS "deviceId", d.name AS device, a.text, a.who,
              a.automation_name AS automation, a.result, a.detail, a.automation_id
         FROM activity_log a LEFT JOIN devices d ON d.id = a.device_id
       UNION ALL
       SELECT e.at, 'device', e.device_id, d.name,
              d.name || CASE e.state WHEN 'online' THEN ' is back online' ELSE ' went offline' END,
              NULL, NULL, NULL, NULL, NULL::uuid
         FROM device_connection_events e JOIN devices d ON d.id = e.device_id
        -- Restarts are written to activity_log with their reason (board-health.ts).
        WHERE e.state IN ('online', 'offline')
       UNION ALL
       SELECT u.finished_at, 'update', u.device_id, d.name, d.name || ': ' || u.message, u.started_by, NULL, NULL, NULL, NULL::uuid
         FROM board_update_log u JOIN devices d ON d.id = u.device_id
     ) x
     WHERE ($1::text IS NULL OR x.kind = $1)
       AND ($2::uuid IS NULL OR x."deviceId" = $2)
       AND ($3::timestamptz IS NULL OR x.at < $3)
       AND x.at > NOW() - INTERVAL '30 days'
       AND ($5::uuid IS NULL OR x.automation_id = $5)
     ORDER BY x.at DESC
     LIMIT $4`,
    [opts.kind ?? null, opts.deviceId ?? null, opts.before ?? null, limit, opts.automationId ?? null]
  );
  return r.rows.map((e) => ({ ...e, at: new Date(e.at).toISOString() }));
}

/** Keep 30 days. */
export async function pruneActivity(): Promise<void> {
  await getPool().query(`DELETE FROM activity_log WHERE at < NOW() - INTERVAL '30 days'`);
}
