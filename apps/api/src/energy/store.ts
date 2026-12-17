/**
 * Energy in the database: the meters and their prices, which devices are shown, and what was used per half
 * hour. Use is kept for good (history keeps readings for 30 days only).
 */
import type { EnergyKind, EnergyPrice } from "@nexternel/domain";
import type pg from "pg";
import { getPool } from "../db.js";
import { SENT_KEY, type UseRow } from "./sums.js";

export type EnergySource = {
  id: string;
  kind: EnergyKind;
  name: string;
  /** The reading that measures it. */
  itemId: string;
  /** Solar: the reading of what is sent to the grid. */
  sentItemId: string | null;
  /** Another device that measures the same: it counts when the one in use gives no reading. */
  secondItemId: string | null;
  /** Battery: the reading of how full it is (%). */
  chargeItemId: string | null;
  /** Battery: its power above zero is filling it (else emptying it). */
  fillsAboveZero: boolean;
  /** The unit its use is kept in. */
  unit: string;
  /** Measured in m³, shown in kWh. */
  kwhPerM3: number | null;
  prices: EnergyPrice[];
};

/** Add-if-missing, so any version can start on any database. */
export async function ensureEnergySchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS energy_sources (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      kind          TEXT NOT NULL,
      name          TEXT NOT NULL,
      item_id       UUID NOT NULL,
      sent_item_id  UUID,
      unit          TEXT NOT NULL,
      kwh_per_m3    DOUBLE PRECISION,
      prices        JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE energy_sources ADD COLUMN IF NOT EXISTS charge_item_id UUID;
    ALTER TABLE energy_sources ADD COLUMN IF NOT EXISTS second_item_id UUID;
    ALTER TABLE energy_sources ADD COLUMN IF NOT EXISTS fills_above_zero BOOLEAN NOT NULL DEFAULT TRUE;
    CREATE TABLE IF NOT EXISTS energy_devices (item_id UUID PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS energy_use (
      key   TEXT NOT NULL,
      slot  TIMESTAMPTZ NOT NULL,
      used  DOUBLE PRECISION NOT NULL,
      PRIMARY KEY (key, slot)
    );
    CREATE TABLE IF NOT EXISTS energy_meters (
      key      TEXT PRIMARY KEY,
      item_id  UUID NOT NULL,
      value    DOUBLE PRECISION NOT NULL,
      at       TIMESTAMPTZ NOT NULL
    );
  `);
}

const ORDER = `CASE kind WHEN 'electricity' THEN 0 WHEN 'solar' THEN 1 WHEN 'battery' THEN 2 WHEN 'gas' THEN 3 WHEN 'heating' THEN 4 WHEN 'water' THEN 5 ELSE 6 END, created_at`;

export async function listSources(): Promise<EnergySource[]> {
  const r = await getPool().query<EnergySource>(
    `SELECT id, kind, name, item_id AS "itemId", sent_item_id AS "sentItemId", second_item_id AS "secondItemId", charge_item_id AS "chargeItemId", fills_above_zero AS "fillsAboveZero", unit, kwh_per_m3 AS "kwhPerM3", prices FROM energy_sources ORDER BY ${ORDER}`
  );
  return r.rows;
}

export async function insertSource(s: Omit<EnergySource, "id">): Promise<string> {
  const r = await getPool().query<{ id: string }>(
    `INSERT INTO energy_sources (kind, name, item_id, sent_item_id, unit, kwh_per_m3, prices, charge_item_id, fills_above_zero, second_item_id) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) RETURNING id`,
    [s.kind, s.name, s.itemId, s.sentItemId, s.unit, s.kwhPerM3, JSON.stringify(s.prices), s.chargeItemId, s.fillsAboveZero, s.secondItemId]
  );
  return r.rows[0]!.id;
}

/** `useTimes`: the new meter counts in another unit; the use kept so far is put in it. */
export async function updateSource(s: EnergySource, useTimes: number): Promise<void> {
  await inTransaction(async (c) => {
    await c.query(`UPDATE energy_sources SET name = $2, item_id = $3, sent_item_id = $4, unit = $5, kwh_per_m3 = $6, prices = $7::jsonb, charge_item_id = $8, fills_above_zero = $9, second_item_id = $10 WHERE id = $1`, [
      s.id, s.name, s.itemId, s.sentItemId, s.unit, s.kwhPerM3, JSON.stringify(s.prices), s.chargeItemId, s.fillsAboveZero, s.secondItemId,
    ]);
    if (useTimes !== 1) await c.query(`UPDATE energy_use SET used = used * $2 WHERE key = $1`, [s.id, useTimes]);
  });
}

/** Removes it and everything added up for it. */
export async function deleteSource(s: EnergySource): Promise<void> {
  const keys = s.kind === "solar" ? [s.id, SENT_KEY] : [s.id];
  await inTransaction(async (c) => {
    await c.query(`DELETE FROM energy_sources WHERE id = $1`, [s.id]);
    await c.query(`DELETE FROM energy_use WHERE key = ANY($1)`, [keys]);
    await c.query(`DELETE FROM energy_meters WHERE key = ANY($1)`, [keys]);
  });
}

export async function listDeviceItems(): Promise<string[]> {
  return (await getPool().query<{ item_id: string }>(`SELECT item_id FROM energy_devices`)).rows.map((r) => r.item_id);
}

/** A device that is no longer shown keeps its use, for when it is shown again. */
export async function saveDeviceItems(ids: string[]): Promise<void> {
  await inTransaction(async (c) => {
    await c.query(`DELETE FROM energy_devices WHERE NOT (item_id = ANY($1::uuid[]))`, [ids]);
    await c.query(`INSERT INTO energy_devices (item_id) SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING`, [ids]);
  });
}

// --- what meters showed last, and use ---

export type MeterRow = { key: string; itemId: string; value: number; at: number };

export async function loadMeters(): Promise<MeterRow[]> {
  const r = await getPool().query<{ key: string; item_id: string; value: number; at: Date }>(`SELECT key, item_id, value, at FROM energy_meters`);
  return r.rows.map((x) => ({ key: x.key, itemId: x.item_id, value: x.value, at: x.at.getTime() }));
}

export async function keepMeters(keys: string[]): Promise<void> {
  await getPool().query(`DELETE FROM energy_meters WHERE NOT (key = ANY($1))`, [keys]);
}

/** Use and the meters' last numbers go in together: nothing is counted twice after a power cut. */
export async function addUse(rows: UseRow[], meters: MeterRow[], forget: string[] = []): Promise<void> {
  await inTransaction(async (c) => {
    if (forget.length) await c.query(`DELETE FROM energy_meters WHERE key = ANY($1)`, [forget]);
    await c.query(
      `INSERT INTO energy_use (key, slot, used)
       SELECT k, to_timestamp(t / 1000.0), u FROM unnest($1::text[], $2::double precision[], $3::double precision[]) AS x(k, t, u)
       ON CONFLICT (key, slot) DO UPDATE SET used = energy_use.used + EXCLUDED.used`,
      [rows.map((r) => r.key), rows.map((r) => r.at), rows.map((r) => r.used)]
    );
    await c.query(
      `INSERT INTO energy_meters (key, item_id, value, at)
       SELECT k, i, v, to_timestamp(t / 1000.0) FROM unnest($1::text[], $2::uuid[], $3::double precision[], $4::double precision[]) AS x(k, i, v, t)
       ON CONFLICT (key) DO UPDATE SET item_id = EXCLUDED.item_id, value = EXCLUDED.value, at = EXCLUDED.at`,
      [meters.map((m) => m.key), meters.map((m) => m.itemId), meters.map((m) => m.value), meters.map((m) => m.at)]
    );
  });
}

const ZONE = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Per half hour, or added up per day (`at` = its midnight at the home). */
export async function readUse(keys: string[], from: number, to: number, per: "slot" | "day"): Promise<UseRow[]> {
  const at = per === "slot" ? `slot` : `date_trunc('day', slot AT TIME ZONE $4) AT TIME ZONE $4`;
  const r = await getPool().query<{ key: string; at: Date; used: number }>(
    `SELECT key, ${at} AS at, SUM(used) AS used FROM energy_use
      WHERE key = ANY($1) AND slot >= to_timestamp($2::double precision / 1000) AND slot < to_timestamp($3::double precision / 1000)
      GROUP BY 1, 2`,
    per === "slot" ? [keys, from, to] : [keys, from, to, ZONE()]
  );
  return r.rows.map((x) => ({ key: x.key, at: x.at.getTime(), used: Number(x.used) }));
}

/** The first and the last half hour there is something for. */
export async function useSpans(keys: string[]): Promise<Map<string, { first: number; last: number }>> {
  const r = await getPool().query<{ key: string; first: Date; last: Date }>(`SELECT key, MIN(slot) AS first, MAX(slot) AS last FROM energy_use WHERE key = ANY($1) GROUP BY key`, [keys]);
  return new Map(r.rows.map((x) => [x.key, { first: x.first.getTime(), last: x.last.getTime() }]));
}

// --- currency, whether costs are shown, and how devices look ---

/** The owner's name, icon and colour for a device; what is not there is automatic. */
export type EnergyLook = { name?: string; icon?: string; colour?: string };
/** By a device's reading; "else" is Everything else. */
export type EnergyLooks = Record<string, EnergyLook>;
type EnergyMeta = { currency?: string; costs?: boolean; looks?: EnergyLooks };

async function readMeta(): Promise<EnergyMeta> {
  const r = await getPool().query<{ value: EnergyMeta }>(`SELECT value FROM installation_meta WHERE key = 'energy'`);
  return r.rows[0]?.value ?? {};
}

export async function readCurrency(): Promise<string | null> {
  return (await readMeta()).currency ?? null;
}

export async function readLooks(): Promise<EnergyLooks> {
  return (await readMeta()).looks ?? {};
}

/** Null until it is chosen. */
export async function readCosts(): Promise<boolean | null> {
  return (await readMeta()).costs ?? null;
}

export async function saveMeta(now: EnergyMeta, client: pg.Pool | pg.PoolClient = getPool()): Promise<void> {
  await client.query(
    `INSERT INTO installation_meta (key, value, updated_at) VALUES ('energy', $1::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = installation_meta.value || EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(now)]
  );
}

export async function inTransaction<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await work(client);
    await client.query("COMMIT");
    return out;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
