/** Automations in the database: what the owner made (definition) and where each one is now (state). */
import { parseAutomation, type AutomationDefinition } from "@nexternel/domain";
import { getPool } from "../db.js";
import { emptyState, type AutomationState, type EngineAutomation } from "./engine.js";

/** Add-if-missing, so any version can start on any database. */
export async function ensureAutomationSchema(): Promise<void> {
  const pool = getPool();
  // The table of the Node-RED days (never used by Nexternel itself) had other columns. Empty: removed.
  // With something in it: kept under another name.
  const old = await pool.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'automations' AND column_name = 'trigger_type'`
  );
  if (old.rowCount) {
    const used = await pool.query(`SELECT 1 FROM automations LIMIT 1`);
    await pool.query(used.rowCount ? `ALTER TABLE automations RENAME TO automations_nodered` : `DROP TABLE automations`);
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS automations (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name        TEXT NOT NULL,
      enabled     BOOLEAN NOT NULL DEFAULT TRUE,
      definition  JSONB NOT NULL,
      state       JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

type Row = { id: string; name: string; enabled: boolean; definition: unknown; state: Partial<AutomationState>; updated_at: Date };

/** Every automation, oldest first. One that cannot be understood is left out (and named in `broken`). */
export async function listAutomations(): Promise<{ list: EngineAutomation[]; broken: string[] }> {
  const r = await getPool().query<Row>(`SELECT id, name, enabled, definition, state, updated_at FROM automations ORDER BY created_at, name`);
  const broken: string[] = [];
  const list = r.rows.flatMap((row) => {
    try {
      const definition = parseAutomation(row.definition);
      return [{ id: row.id, name: row.name, enabled: row.enabled, definition, changedAt: row.updated_at.getTime(), state: { ...emptyState(), ...row.state } }];
    } catch {
      broken.push(row.name);
      return [];
    }
  });
  return { list, broken };
}

export async function insertAutomation(name: string, d: AutomationDefinition): Promise<string> {
  const r = await getPool().query<{ id: string }>(`INSERT INTO automations (name, definition) VALUES ($1, $2::jsonb) RETURNING id`, [name, JSON.stringify(d)]);
  return r.rows[0]!.id;
}

export async function updateAutomation(id: string, name: string, d: AutomationDefinition): Promise<boolean> {
  const r = await getPool().query(`UPDATE automations SET name = $2, definition = $3::jsonb, updated_at = NOW() WHERE id = $1`, [id, name, JSON.stringify(d)]);
  return (r.rowCount ?? 0) > 0;
}

export async function setAutomationEnabled(id: string, enabled: boolean): Promise<boolean> {
  const r = await getPool().query(`UPDATE automations SET enabled = $2, updated_at = NOW() WHERE id = $1`, [id, enabled]);
  return (r.rowCount ?? 0) > 0;
}

export async function deleteAutomation(id: string): Promise<boolean> {
  const r = await getPool().query(`DELETE FROM automations WHERE id = $1`, [id]);
  return (r.rowCount ?? 0) > 0;
}

export async function saveAutomationState(id: string, state: AutomationState): Promise<void> {
  await getPool().query(`UPDATE automations SET state = $2::jsonb WHERE id = $1`, [id, JSON.stringify(state)]);
}

const ALIVE = "automations_alive";
/** When automations were last being looked after (to say what was missed while Nexternel was off). */
export async function readAlive(): Promise<number | null> {
  const r = await getPool().query<{ value: { at?: number } }>(`SELECT value FROM installation_meta WHERE key = $1`, [ALIVE]);
  const at = r.rows[0]?.value?.at;
  return typeof at === "number" ? at : null;
}
export async function writeAlive(at: number): Promise<void> {
  await getPool().query(
    `INSERT INTO installation_meta (key, value, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [ALIVE, JSON.stringify({ at })]
  );
}
