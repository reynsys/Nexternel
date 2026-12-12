/**
 * Messages on phones (Nexternel for Android). Messages go to people, not to phones: every phone a
 * person has signed in on gets their messages, so a new phone needs nothing changed anywhere.
 *
 * - A phone holds its own key (made when the person turns messages on in the app). The key only
 *   fetches that person's messages, their pictures, and presses a message's button; it is not a sign-in.
 * - The phone keeps one quiet line open: it asks for new messages and the answer waits until there
 *   is one (or about a minute passes). Nothing goes through Google or any other outside service.
 * - Each person chooses which kinds reach their phone. The bell stays as it is.
 * - Messages are kept 7 days, so a phone that was off gets what it missed when it comes back.
 */
import { createHash, randomBytes } from "node:crypto";
import type { AutomationItemAction } from "@nexternel/domain";
import { getPool } from "../db.js";

export const PHONE_KINDS = ["automations", "problems", "extensions"] as const;
export type PhoneKind = (typeof PHONE_KINDS)[number];
export type PhoneChoices = Record<PhoneKind, boolean>;
export type PhoneLevel = "info" | "warning" | "alert";

const KEEP_DAYS = 7;
/** A button can be pressed this long after the message came. */
export const PRESS_HOURS = 24;
const MAX_PHONES = 10;

/** Every kind is on until the person switches it off. */
export function normalizePhoneChoices(raw: unknown): PhoneChoices {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(PHONE_KINDS.map((k) => [k, o[k] !== false])) as PhoneChoices;
}

/**
 * Which choice a bell message falls under, or null when it stays off phones: extensions' messages
 * (that reached the bell), and Nexternel's own warnings and alarms. Plain information stays in the bell.
 */
export function phoneKindOfBell(source: string, level: PhoneLevel): PhoneKind | null {
  if (source.startsWith("plugin:")) return "extensions";
  return level === "info" ? null : "problems";
}

export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export async function ensurePhoneSchema(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS phones (
      id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      key_hash      TEXT NOT NULL UNIQUE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_phones_user ON phones(user_id)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS phone_pictures (
      id          BIGSERIAL PRIMARY KEY,
      data        BYTEA NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS phone_messages (
      id            BIGSERIAL PRIMARY KEY,
      user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      kind          TEXT NOT NULL,
      level         TEXT NOT NULL,
      source_name   TEXT NOT NULL,
      title         TEXT NOT NULL,
      body          TEXT NOT NULL DEFAULT '',
      picture_id    BIGINT REFERENCES phone_pictures(id) ON DELETE SET NULL,
      button        JSONB,
      button_label  TEXT,
      pressed_at    TIMESTAMPTZ,
      pressed_text  TEXT
    )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_phone_messages_user ON phone_messages(user_id, id)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS phone_choices (
      user_id  UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      choices  JSONB NOT NULL DEFAULT '{}'::jsonb
    )`);
}

// ---------- phones ----------

export type PhoneRecord = { id: string; name: string; createdAt: string; lastSeenAt: string };

/** Turn messages on for a phone: a new key, shown once (the phone keeps it). */
export async function linkPhone(userId: string, rawName: unknown): Promise<{ id: string; key: string }> {
  const name = (typeof rawName === "string" ? rawName.replace(/\s+/g, " ").trim() : "").slice(0, 60) || "Phone";
  const key = `nxp_${randomBytes(32).toString("base64url")}`;
  const pool = getPool();
  const r = await pool.query<{ id: string }>(`INSERT INTO phones (user_id, name, key_hash) VALUES ($1, $2, $3) RETURNING id`, [userId, name, hashKey(key)]);
  // One person, at most 10 phones: the one not seen for longest goes.
  await pool.query(
    `DELETE FROM phones WHERE id IN (SELECT id FROM phones WHERE user_id = $1 ORDER BY last_seen_at DESC OFFSET $2)`,
    [userId, MAX_PHONES]
  );
  return { id: r.rows[0]!.id, key };
}

const seenWritten = new Map<string, number>();

/** The phone and person a key belongs to, or null (wrong key, phone removed, person removed or switched off). */
export async function phoneFromKey(key: unknown): Promise<{ phoneId: string; userId: string; userName: string } | null> {
  if (typeof key !== "string" || !key.startsWith("nxp_") || key.length > 100) return null;
  const r = await getPool().query<{ id: string; user_id: string; name: string }>(
    `SELECT p.id, p.user_id, COALESCE(NULLIF(u.display_name, ''), u.username) AS name
       FROM phones p JOIN users u ON u.id = p.user_id
      WHERE p.key_hash = $1 AND u.is_active`,
    [hashKey(key)]
  );
  const row = r.rows[0];
  if (!row) return null;
  // "Last seen" written at most every 5 minutes per phone.
  const now = Date.now();
  if (now - (seenWritten.get(row.id) ?? 0) > 5 * 60_000) {
    seenWritten.set(row.id, now);
    await getPool().query(`UPDATE phones SET last_seen_at = NOW() WHERE id = $1`, [row.id]).catch(() => undefined);
  }
  return { phoneId: row.id, userId: row.user_id, userName: row.name };
}

export async function listPhones(userId: string): Promise<PhoneRecord[]> {
  const r = await getPool().query<{ id: string; name: string; created_at: Date; last_seen_at: Date }>(
    `SELECT id, name, created_at, last_seen_at FROM phones WHERE user_id = $1 ORDER BY created_at`,
    [userId]
  );
  return r.rows.map((p) => ({ id: p.id, name: p.name, createdAt: p.created_at.toISOString(), lastSeenAt: p.last_seen_at.toISOString() }));
}

/** A person removes one of their phones (or the phone itself turns messages off). */
export async function removePhone(userId: string, phoneId: string): Promise<boolean> {
  const r = await getPool().query(`DELETE FROM phones WHERE id = $1 AND user_id = $2`, [phoneId, userId]);
  wake(userId);
  return (r.rowCount ?? 0) > 0;
}

// ---------- choices ----------

export async function getPhoneChoices(userId: string): Promise<PhoneChoices> {
  const r = await getPool().query<{ choices: unknown }>(`SELECT choices FROM phone_choices WHERE user_id = $1`, [userId]);
  return normalizePhoneChoices(r.rows[0]?.choices);
}

export async function setPhoneChoices(userId: string, next: unknown): Promise<PhoneChoices> {
  const merged = normalizePhoneChoices({ ...(await getPhoneChoices(userId)), ...((next && typeof next === "object" ? next : {}) as object) });
  await getPool().query(
    `INSERT INTO phone_choices (user_id, choices) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET choices = EXCLUDED.choices`,
    [userId, JSON.stringify(merged)]
  );
  return merged;
}

// ---------- sending ----------

export type PhoneMessageInput = {
  /** "everyone", or people (user ids). */
  to: "everyone" | readonly string[];
  kind: PhoneKind;
  level: PhoneLevel;
  sourceName: string;
  title: string;
  body?: string;
  picture?: Buffer | null;
  button?: { action: AutomationItemAction; label: string } | null;
};

/** People who get this message: they have a phone, are not switched off, and want this kind. */
async function recipients(to: PhoneMessageInput["to"], kind: PhoneKind): Promise<string[]> {
  const r = await getPool().query<{ user_id: string; choices: unknown }>(
    `SELECT DISTINCT p.user_id, c.choices
       FROM phones p JOIN users u ON u.id = p.user_id LEFT JOIN phone_choices c ON c.user_id = p.user_id
      WHERE u.is_active AND ($1::uuid[] IS NULL OR p.user_id = ANY($1::uuid[]))`,
    [to === "everyone" ? null : [...to]]
  );
  return r.rows.filter((row) => normalizePhoneChoices(row.choices)[kind]).map((row) => row.user_id);
}

/** Put a message on the phones of the people it is for. Returns how many people get it. */
export async function sendToPhones(m: PhoneMessageInput): Promise<number> {
  if (m.to !== "everyone" && !m.to.length) return 0;
  const people = await recipients(m.to, m.kind);
  if (!people.length) return 0;
  const pool = getPool();
  const picture = m.picture
    ? (await pool.query<{ id: string }>(`INSERT INTO phone_pictures (data) VALUES ($1) RETURNING id`, [m.picture])).rows[0]!.id
    : null;
  for (const userId of people) {
    await pool.query(
      `INSERT INTO phone_messages (user_id, kind, level, source_name, title, body, picture_id, button, button_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        userId,
        m.kind,
        m.level,
        m.sourceName.slice(0, 120),
        m.title.slice(0, 200),
        (m.body ?? "").slice(0, 1000),
        picture,
        m.button ? JSON.stringify(m.button.action) : null,
        m.button ? m.button.label.slice(0, 80) : null,
      ]
    );
    wake(userId);
  }
  await tidy();
  return people.length;
}

let tidiedAt = 0;
async function tidy(): Promise<void> {
  if (Date.now() - tidiedAt < 60 * 60_000) return;
  tidiedAt = Date.now();
  const pool = getPool();
  await pool.query(`DELETE FROM phone_messages WHERE created_at < NOW() - make_interval(days => $1)`, [KEEP_DAYS]);
  await pool.query(`DELETE FROM phone_pictures p WHERE NOT EXISTS (SELECT 1 FROM phone_messages m WHERE m.picture_id = p.id)`);
}

// ---------- the phone's line ----------

export type PhoneMessage = {
  id: string;
  at: string;
  kind: PhoneKind;
  level: PhoneLevel;
  from: string;
  title: string;
  body: string;
  picture: boolean;
  button: string | null;
};

const waiters = new Map<string, Set<() => void>>();
function wake(userId: string): void {
  const set = waiters.get(userId);
  if (!set) return;
  waiters.delete(userId);
  for (const w of set) w();
}

/** Wait until something is sent to this person, or `ms` passes, or `signal` aborts. */
function waitFor(userId: string, ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    let set = waiters.get(userId);
    if (!set) waiters.set(userId, (set = new Set()));
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      waiters.get(userId)?.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done);
    set.add(done);
  });
}

async function messagesAfter(userId: string, after: string): Promise<PhoneMessage[]> {
  const r = await getPool().query<{
    id: string; created_at: Date; kind: string; level: string; source_name: string; title: string; body: string; picture_id: string | null; button_label: string | null;
  }>(
    `SELECT id, created_at, kind, level, source_name, title, body, picture_id, button_label
       FROM phone_messages WHERE user_id = $1 AND id > $2 ORDER BY id LIMIT 20`,
    [userId, after]
  );
  return r.rows.map((m) => ({
    id: m.id,
    at: m.created_at.toISOString(),
    kind: (PHONE_KINDS as readonly string[]).includes(m.kind) ? (m.kind as PhoneKind) : "automations",
    level: m.level === "alert" || m.level === "warning" ? m.level : "info",
    from: m.source_name,
    title: m.title,
    body: m.body,
    picture: m.picture_id !== null,
    button: m.button_label,
  }));
}

/**
 * The phone's question "anything new after `after`?". With no `after` (a phone that just turned
 * messages on): nothing old, only where to start. Otherwise waits up to `waitMs` for something new.
 */
export async function nextMessages(userId: string, rawAfter: unknown, waitMs: number, signal: AbortSignal): Promise<{ last: string; items: PhoneMessage[] }> {
  const after = typeof rawAfter === "string" && /^\d{1,18}$/.test(rawAfter) ? rawAfter : null;
  if (after === null) {
    const r = await getPool().query<{ last: string | null }>(`SELECT MAX(id)::text AS last FROM phone_messages WHERE user_id = $1`, [userId]);
    return { last: r.rows[0]?.last ?? "0", items: [] };
  }
  // Listen before looking, so a message sent in between is not missed.
  const stop = new AbortController();
  const stopAll = () => stop.abort();
  signal.addEventListener("abort", stopAll);
  const woken = waitMs > 0 ? waitFor(userId, waitMs, stop.signal) : Promise.resolve();
  let items: PhoneMessage[] = [];
  try {
    items = await messagesAfter(userId, after);
    if (!items.length && !signal.aborted) {
      await woken;
      if (!signal.aborted) items = await messagesAfter(userId, after);
    }
  } finally {
    stop.abort();
    signal.removeEventListener("abort", stopAll);
  }
  return { last: items.length ? items[items.length - 1]!.id : after, items };
}

export async function messagePicture(userId: string, messageId: string): Promise<Buffer | null> {
  if (!/^\d{1,18}$/.test(messageId)) return null;
  const r = await getPool().query<{ data: Buffer }>(
    `SELECT p.data FROM phone_messages m JOIN phone_pictures p ON p.id = m.picture_id WHERE m.id = $1 AND m.user_id = $2`,
    [messageId, userId]
  );
  return r.rows[0]?.data ?? null;
}

/** A message's button, if this person may press it now; else why not, in words. */
export async function buttonToPress(userId: string, messageId: string): Promise<{ action: AutomationItemAction; label: string } | { refused: string }> {
  if (!/^\d{1,18}$/.test(messageId)) return { refused: "This message is gone." };
  const r = await getPool().query<{ button: AutomationItemAction | null; button_label: string | null; pressed_at: Date | null; created_at: Date }>(
    `SELECT button, button_label, pressed_at, created_at FROM phone_messages WHERE id = $1 AND user_id = $2`,
    [messageId, userId]
  );
  const m = r.rows[0];
  if (!m || !m.button) return { refused: "This message is gone." };
  if (m.pressed_at) return { refused: "Already done." };
  if (Date.now() - m.created_at.getTime() > PRESS_HOURS * 3_600_000) return { refused: `Too late: a button works for ${PRESS_HOURS} hours.` };
  return { action: m.button, label: m.button_label ?? "" };
}

export async function notePressed(userId: string, messageId: string, text: string): Promise<void> {
  await getPool().query(`UPDATE phone_messages SET pressed_at = NOW(), pressed_text = $3 WHERE id = $1 AND user_id = $2`, [messageId, userId, text.slice(0, 200)]);
}

/** People a message can be sent to (for choosing in an automation). */
export async function listPeople(): Promise<{ id: string; name: string; phones: number }[]> {
  const r = await getPool().query<{ id: string; name: string; phones: string }>(
    `SELECT u.id, COALESCE(NULLIF(u.display_name, ''), u.username) AS name, COUNT(p.id)::text AS phones
       FROM users u LEFT JOIN phones p ON p.user_id = u.id
      WHERE u.is_active GROUP BY u.id ORDER BY 2`
  );
  return r.rows.map((p) => ({ id: p.id, name: p.name, phones: Number(p.phones) }));
}
