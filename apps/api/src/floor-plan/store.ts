/**
 * The home's floor plan (one per home), kept as one document. Areas and lamps are referred to by id,
 * so renaming an Area or a device never touches it; what was removed is left out when it is read.
 */
import { emptyFloorPlan, isLampItem, isReadingItem, readFloorPlan, tidyFloorPlan, type FloorPlan } from "@nexternel/domain";
import { getPool } from "../db.js";

/** Add-if-missing, so any version can start on any database. */
export async function ensureFloorPlanSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS floor_plan (
      id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      plan        JSONB NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

/** What the plan may refer to today: every Area, and every item that is a light or a reading. */
async function knownNow(): Promise<{ areaIds: Set<string>; itemIds: Set<string> }> {
  const pool = getPool();
  const [rooms, items] = await Promise.all([
    pool.query<{ id: string }>(`SELECT id FROM rooms`),
    pool.query<{ id: string; kind: string; icon: string | null }>(`SELECT id, kind, icon FROM capabilities WHERE is_enabled`),
  ]);
  return {
    areaIds: new Set(rooms.rows.map((r) => r.id)),
    itemIds: new Set(items.rows.filter((i) => isLampItem(i) || isReadingItem(i)).map((i) => i.id)),
  };
}

/** The plan as it fits the home today (an empty one before anything is drawn). */
export async function readHomeFloorPlan(): Promise<FloorPlan> {
  const r = await getPool().query<{ plan: unknown }>(`SELECT plan FROM floor_plan WHERE id = 1`);
  const stored = r.rows[0] ? readFloorPlan(r.rows[0].plan) : emptyFloorPlan();
  return tidyFloorPlan(stored, await knownNow());
}

/** Saves a checked plan, tidied to the home as it is; returns what was saved. */
export async function writeHomeFloorPlan(plan: FloorPlan): Promise<FloorPlan> {
  const tidy = tidyFloorPlan(plan, await knownNow());
  await getPool().query(
    `INSERT INTO floor_plan (id, plan, updated_at) VALUES (1, $1::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET plan = EXCLUDED.plan, updated_at = NOW()`,
    [JSON.stringify(tidy)]
  );
  return tidy;
}

/** For the backup: the plan as stored, or nothing before one is drawn. */
export async function exportFloorPlan(): Promise<FloorPlan | undefined> {
  const r = await getPool().query<{ plan: unknown }>(`SELECT plan FROM floor_plan WHERE id = 1`);
  return r.rows[0] ? readFloorPlan(r.rows[0].plan) : undefined;
}
