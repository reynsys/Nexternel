/**
 * Calculated readings in the database. Each one is an ordinary device with one ordinary reading, so panels,
 * automations, status lights, history and removing it work as for any other; only what it is made from is
 * kept here (the rules: packages/domain/src/calculated.ts).
 */
import type { CalcOp, CalcWhenMissing } from "@nexternel/domain";
import { getPool } from "../db.js";
import { slugify } from "../devices/slug.js";

/** Its one reading's short name: also its place in history, together with the device's. */
export const CALC_ITEM_SLUG = "value";

export type CalcRow = {
  deviceId: string;
  deviceSlug: string;
  /** Its own item. */
  itemId: string;
  name: string;
  kind: string;
  unit: string | null;
  op: CalcOp;
  whenMissing: CalcWhenMissing;
  /** The items it is made from; for a difference the first is the one the others are taken from. */
  sources: string[];
  /** It can no longer be worked out: readings it needs were removed (its owner has been told). */
  broken: boolean;
};

export type CalcInputChecked = { name: string; roomId: string | null; kind: string; unit: string | null; op: CalcOp; whenMissing: CalcWhenMissing; sources: string[] };

/** Add-if-missing, so any version can start on any database. */
export async function ensureCalculatedSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS calculated_readings (
      device_id     UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      op            TEXT NOT NULL,
      when_missing  TEXT NOT NULL,
      sources       UUID[] NOT NULL,
      broken        BOOLEAN NOT NULL DEFAULT FALSE
    )
  `);
}

export async function listCalculated(): Promise<CalcRow[]> {
  const r = await getPool().query<CalcRow>(
    `SELECT cr.device_id AS "deviceId", d.slug AS "deviceSlug", c.id AS "itemId", c.name, c.kind, c.unit,
            cr.op, cr.when_missing AS "whenMissing", cr.sources, cr.broken
       FROM calculated_readings cr
       JOIN devices d ON d.id = cr.device_id
       JOIN capabilities c ON c.device_id = d.id AND c.source_type = 'sensor'
      ORDER BY d.created_at, d.name`
  );
  return r.rows;
}

export async function insertCalculated(o: CalcInputChecked): Promise<string> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    // The end makes the name its own for good: a new one never takes over a removed one's history.
    const slug = `calculated-${slugify(o.name).slice(0, 60)}-${Date.now().toString(36)}`;
    const d = await client.query<{ id: string }>(
      `INSERT INTO devices (name, slug, room_id, firmware_type, connection, is_enabled, is_online, availability)
       VALUES ($1, $2, $3, 'calculated', 'calculated', TRUE, TRUE, 'online') RETURNING id`,
      [o.name, slug, o.roomId]
    );
    const id = d.rows[0]!.id;
    await client.query(`INSERT INTO sensors (device_id, name, slug, sensor_type, unit) VALUES ($1, $2, $3, $4, $5)`, [id, o.name, CALC_ITEM_SLUG, o.kind, o.unit]);
    await client.query(`INSERT INTO calculated_readings (device_id, op, when_missing, sources) VALUES ($1, $2, $3, $4::uuid[])`, [id, o.op, o.whenMissing, o.sources]);
    await client.query("COMMIT");
    return id;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function updateCalculated(id: string, o: CalcInputChecked): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`UPDATE devices SET name = $2, room_id = $3, updated_at = NOW() WHERE id = $1`, [id, o.name, o.roomId]);
    await client.query(`UPDATE sensors SET name = $2, unit = $3, updated_at = NOW() WHERE device_id = $1`, [id, o.name, o.unit]);
    await client.query(`UPDATE calculated_readings SET op = $2, when_missing = $3, sources = $4::uuid[], broken = FALSE WHERE device_id = $1`, [id, o.op, o.whenMissing, o.sources]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Which of these items are still in Nexternel (switched-off devices' items count as there). */
export async function itemsThatExist(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const r = await getPool().query<{ id: string }>(`SELECT id FROM capabilities WHERE id = ANY($1::uuid[])`, [ids]);
  return new Set(r.rows.map((x) => x.id));
}

export async function saveSourcesLeft(id: string, sources: string[], broken: boolean): Promise<void> {
  await getPool().query(`UPDATE calculated_readings SET sources = $2::uuid[], broken = $3 WHERE device_id = $1`, [id, sources, broken]);
}
