/** Security in the database: what the owner chose, where it is now, and each person's code. */
import { readSecurity, SECURITY_CODE, type SecurityConfig } from "@nexternel/domain";
import type { PoolClient } from "pg";
import { hashPassword, verifyPassword } from "../auth/tokens.js";
import { getPool } from "../db.js";
import type { KeptSecurity } from "./engine.js";

const CONFIG = "security";
const STATE = "security_state";

/** Add-if-missing, so any version can start on any database. */
export async function ensureSecuritySchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS security_codes (
      user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code_hash  TEXT NOT NULL,
      set_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
}

async function read(key: string): Promise<unknown> {
  const r = await getPool().query<{ value: unknown }>(`SELECT value FROM installation_meta WHERE key = $1`, [key]);
  return r.rows[0]?.value ?? null;
}
type Db = Pick<PoolClient, "query">;
async function write(key: string, value: unknown, db: Db = getPool()): Promise<void> {
  await db.query(
    `INSERT INTO installation_meta (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

export const loadSecurity = async (): Promise<SecurityConfig> => readSecurity(await read(CONFIG));
export const saveSecurity = (c: SecurityConfig): Promise<void> => write(CONFIG, c);
export async function loadSecurityState(): Promise<KeptSecurity | null> {
  const v = (await read(STATE)) as KeptSecurity | null;
  return v && typeof v === "object" && ["disarmed", "leaving", "armed", "entering", "alarm"].includes(v.phase) ? v : null;
}
export const saveSecurityState = (s: KeptSecurity): Promise<void> => write(STATE, s);

// ---------- codes ----------

export type Account = { id: string; name: string; wall: boolean; code: boolean };
/** Everyone who can sign in: whether it is a wall screen, and whether they have a code. */
export async function listAccounts(): Promise<Account[]> {
  const r = await getPool().query<Account>(
    `SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username) AS name,
            COALESCE(u.theme_prefs->'wall'->>'screen', 'false') = 'true' AS wall, c.user_id IS NOT NULL AS code
       FROM users u LEFT JOIN security_codes c ON c.user_id = u.id
      WHERE u.is_active ORDER BY 2`
  );
  return r.rows;
}

/** Whose code it is, or null. */
export async function whoseCode(code: string): Promise<{ id: string; name: string } | null> {
  if (!SECURITY_CODE.test(code)) return null;
  const r = await getPool().query<{ id: string; name: string; code_hash: string }>(
    `SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username) AS name, c.code_hash
       FROM security_codes c JOIN users u ON u.id = c.user_id WHERE u.is_active`
  );
  const right = await Promise.all(r.rows.map((row) => verifyPassword(code, row.code_hash)));
  return r.rows[right.indexOf(true)] ?? null;
}

export async function setCode(userId: string, code: string): Promise<void> {
  await getPool().query(
    `INSERT INTO security_codes (user_id, code_hash) SELECT id, $2 FROM users WHERE id = $1
     ON CONFLICT (user_id) DO UPDATE SET code_hash = EXCLUDED.code_hash, set_at = NOW()`,
    [userId, await hashPassword(code)]
  );
}
export async function removeCode(userId: string): Promise<void> {
  await getPool().query(`DELETE FROM security_codes WHERE user_id = $1`, [userId]);
}

// ---------- backups ----------

/** Codes only as they are kept (scrambled), by user name. Armed or not is not in a backup. */
export type ExportedSecurity = { config: SecurityConfig; codes: { username: string; hash: string }[] };

export async function exportSecurity(): Promise<ExportedSecurity> {
  const r = await getPool().query<{ username: string; hash: string }>(`SELECT u.username, c.code_hash AS hash FROM security_codes c JOIN users u ON u.id = c.user_id ORDER BY 1`);
  return { config: await loadSecurity(), codes: r.rows };
}

/** A restore replaces it. A backup from before Security has none to say: the server keeps its own. */
export async function restoreSecurity(client: Db, raw: unknown): Promise<void> {
  const o = raw as Partial<ExportedSecurity> | null | undefined;
  if (!o || typeof o !== "object") return;
  await write(CONFIG, readSecurity(o.config), client);
  if (!Array.isArray(o.codes)) return;
  await client.query(`DELETE FROM security_codes`);
  for (const c of o.codes) {
    if (!c || typeof c.username !== "string" || typeof c.hash !== "string" || !c.hash.startsWith("$2")) continue;
    await client.query(`INSERT INTO security_codes (user_id, code_hash) SELECT id, $2 FROM users WHERE username = $1 ON CONFLICT (user_id) DO NOTHING`, [c.username, c.hash]);
  }
}
