/** Timers in the database, so a restart does not forget what is to be turned off. They are not in backups. */
import { getPool } from "../db.js";
import type { SwitchTimer } from "./engine.js";

/** Add-if-missing, so any version can start on any database. */
export async function ensureTimerSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS switch_timers (
      item_id  UUID PRIMARY KEY REFERENCES capabilities(id) ON DELETE CASCADE,
      end_at   TIMESTAMPTZ NOT NULL,
      set_at   TIMESTAMPTZ NOT NULL,
      who      TEXT NOT NULL,
      on_at    TIMESTAMPTZ,
      ending   JSONB
    )
  `);
}

export async function listTimers(): Promise<SwitchTimer[]> {
  const r = await getPool().query<{ item_id: string; end_at: Date; set_at: Date; who: string; on_at: Date | null; ending: SwitchTimer["ending"] }>(
    `SELECT item_id, end_at, set_at, who, on_at, ending FROM switch_timers`
  );
  return r.rows.map((t) => ({ itemId: t.item_id, endAt: t.end_at.getTime(), setAt: t.set_at.getTime(), who: t.who, onAt: t.on_at?.getTime() ?? null, ending: t.ending }));
}

export async function saveTimer(t: SwitchTimer): Promise<void> {
  await getPool().query(
    `INSERT INTO switch_timers (item_id, end_at, set_at, who, on_at, ending)
     VALUES ($1, to_timestamp($2::float8 / 1000), to_timestamp($3::float8 / 1000), $4, to_timestamp($5::float8 / 1000), $6::jsonb)
     ON CONFLICT (item_id) DO UPDATE SET end_at = EXCLUDED.end_at, set_at = EXCLUDED.set_at, who = EXCLUDED.who, on_at = EXCLUDED.on_at, ending = EXCLUDED.ending`,
    [t.itemId, t.endAt, t.setAt, t.who, t.onAt, t.ending ? JSON.stringify(t.ending) : null]
  );
}

export async function forgetTimer(itemId: string): Promise<void> {
  await getPool().query(`DELETE FROM switch_timers WHERE item_id = $1`, [itemId]);
}
