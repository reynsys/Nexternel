/**
 * Lists (to-do, shopping, …): what is on them, kept in the database. Everyone shares the same lists;
 * a List panel on a dashboard shows one of them.
 */
import { getPool } from "../db.js";

export const LIST_NAME_MAX = 40;
export const LIST_TEXT_MAX = 200;
/** Enough for any home; stops a runaway script from filling the database. */
export const LIST_ITEMS_MAX = 500;
export const LISTS_MAX = 50;

/** Add-if-missing, so any version can start on any database. */
export async function ensureListSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS lists (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name        TEXT NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS list_items (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      list_id     UUID NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
      text        TEXT NOT NULL,
      done        BOOLEAN NOT NULL DEFAULT FALSE,
      added_by    VARCHAR(100),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      done_at     TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_list_items_list ON list_items (list_id, created_at);
  `);
}

export type ListSummary = { id: string; name: string; open: number; done: number };
export type ListItem = { id: string; text: string; done: boolean; addedBy: string | null; addedAt: string; doneAt: string | null };
export type ListWithItems = { id: string; name: string; items: ListItem[] };

/** Every list, oldest first, with how many things are still to do and how many are done. */
export async function listLists(): Promise<ListSummary[]> {
  const r = await getPool().query<{ id: string; name: string; open: string; done: string }>(
    `SELECT l.id, l.name,
            COUNT(i.id) FILTER (WHERE NOT i.done) AS open,
            COUNT(i.id) FILTER (WHERE i.done) AS done
       FROM lists l LEFT JOIN list_items i ON i.list_id = l.id
      GROUP BY l.id ORDER BY l.created_at, l.name`
  );
  return r.rows.map((row) => ({ id: row.id, name: row.name, open: Number(row.open), done: Number(row.done) }));
}

/** One list: things to do in the order they were added, then the done ones, last done first. */
export async function readList(id: string): Promise<ListWithItems | null> {
  const pool = getPool();
  const l = await pool.query<{ id: string; name: string }>(`SELECT id, name FROM lists WHERE id = $1`, [id]);
  const list = l.rows[0];
  if (!list) return null;
  const r = await pool.query<{ id: string; text: string; done: boolean; added_by: string | null; created_at: Date; done_at: Date | null }>(
    `SELECT id, text, done, added_by, created_at, done_at FROM list_items WHERE list_id = $1
      ORDER BY done, CASE WHEN done THEN done_at END DESC, created_at`,
    [id]
  );
  return {
    ...list,
    items: r.rows.map((i) => ({
      id: i.id,
      text: i.text,
      done: i.done,
      addedBy: i.added_by,
      addedAt: i.created_at.toISOString(),
      doneAt: i.done_at ? i.done_at.toISOString() : null,
    })),
  };
}

export async function countLists(): Promise<number> {
  const r = await getPool().query<{ n: string }>(`SELECT COUNT(*) AS n FROM lists`);
  return Number(r.rows[0]?.n ?? 0);
}

export async function insertList(name: string): Promise<string> {
  const r = await getPool().query<{ id: string }>(`INSERT INTO lists (name) VALUES ($1) RETURNING id`, [name]);
  return r.rows[0]!.id;
}

/** The list's name before the change (null: no such list). */
export async function renameList(id: string, name: string): Promise<string | null> {
  const r = await getPool().query<{ old: string }>(
    `UPDATE lists l SET name = $2 FROM (SELECT name AS old FROM lists WHERE id = $1) o WHERE l.id = $1 RETURNING o.old`,
    [id, name]
  );
  return r.rows[0]?.old ?? null;
}

/** The deleted list's name (null: no such list). Its things go with it. */
export async function deleteList(id: string): Promise<string | null> {
  const r = await getPool().query<{ name: string }>(`DELETE FROM lists WHERE id = $1 RETURNING name`, [id]);
  return r.rows[0]?.name ?? null;
}

export async function listName(id: string): Promise<string | null> {
  const r = await getPool().query<{ name: string }>(`SELECT name FROM lists WHERE id = $1`, [id]);
  return r.rows[0]?.name ?? null;
}

export async function countItems(listId: string): Promise<number> {
  const r = await getPool().query<{ n: string }>(`SELECT COUNT(*) AS n FROM list_items WHERE list_id = $1`, [listId]);
  return Number(r.rows[0]?.n ?? 0);
}

export async function insertItem(listId: string, text: string, who: string | null): Promise<string> {
  const r = await getPool().query<{ id: string }>(`INSERT INTO list_items (list_id, text, added_by) VALUES ($1, $2, $3) RETURNING id`, [listId, text, who]);
  return r.rows[0]!.id;
}

/** The thing's text (null: not on this list). Done again or not done again: nothing changes. */
export async function setItemDone(listId: string, itemId: string, done: boolean): Promise<{ text: string; changed: boolean } | null> {
  const pool = getPool();
  const before = await pool.query<{ text: string; done: boolean }>(`SELECT text, done FROM list_items WHERE id = $1 AND list_id = $2`, [itemId, listId]);
  const row = before.rows[0];
  if (!row) return null;
  if (row.done === done) return { text: row.text, changed: false };
  await pool.query(`UPDATE list_items SET done = $3, done_at = CASE WHEN $3 THEN NOW() ELSE NULL END WHERE id = $1 AND list_id = $2`, [itemId, listId, done]);
  return { text: row.text, changed: true };
}

/** The removed thing's text (null: not on this list). */
export async function deleteItem(listId: string, itemId: string): Promise<string | null> {
  const r = await getPool().query<{ text: string }>(`DELETE FROM list_items WHERE id = $1 AND list_id = $2 RETURNING text`, [itemId, listId]);
  return r.rows[0]?.text ?? null;
}

/** How many done things were removed. */
export async function clearDone(listId: string): Promise<number> {
  const r = await getPool().query(`DELETE FROM list_items WHERE list_id = $1 AND done`, [listId]);
  return r.rowCount ?? 0;
}

/** For a backup: every list and everything on it. */
export type ExportedList = { id: string; name: string; items: { text: string; done: boolean; addedBy: string | null; addedAt: string; doneAt: string | null }[] };

export async function exportLists(): Promise<ExportedList[]> {
  const out: ExportedList[] = [];
  for (const s of await listLists()) {
    const l = await readList(s.id);
    if (l) out.push({ id: l.id, name: l.name, items: l.items.map(({ text, done, addedBy, addedAt, doneAt }) => ({ text, done, addedBy, addedAt, doneAt })) });
  }
  return out;
}
