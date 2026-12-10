/**
 * Facts about the home as a whole, kept with the installation (installation_meta) and in backups:
 * its place (for sunrise and sunset), its name (kept for backups; the browser tab now shows the Nexternel Anywhere name) and which terms of use the owner agreed to.
 */
import { getPool } from "../db.js";

export const HOME_NAME_MAX = 60;

export type HomeInfo = { name: string };
export type TermsRecord = { version: string; acceptedAt: string; username: string };

/** A home name as stored: trimmed, single spaces, at most HOME_NAME_MAX characters ("" = none). */
export function normalizeHomeName(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, HOME_NAME_MAX) : "";
}

async function readMeta<T>(key: string): Promise<T | null> {
  const r = await getPool().query<{ value: T }>(`SELECT value FROM installation_meta WHERE key = $1`, [key]);
  return r.rows[0]?.value ?? null;
}

async function writeMeta(key: string, value: unknown): Promise<void> {
  await getPool().query(
    `INSERT INTO installation_meta (key, value, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [key, JSON.stringify(value)]
  );
}

export async function getHome(): Promise<HomeInfo> {
  const v = await readMeta<{ name?: unknown }>("home");
  return { name: normalizeHomeName(v?.name) };
}

export async function setHome(next: { name?: unknown }): Promise<HomeInfo> {
  const home = { name: normalizeHomeName(next.name) };
  await writeMeta("home", home);
  return home;
}

export async function getTermsRecord(): Promise<TermsRecord | null> {
  const v = await readMeta<Partial<TermsRecord>>("terms");
  return v && typeof v.version === "string" && typeof v.acceptedAt === "string"
    ? { version: v.version, acceptedAt: v.acceptedAt, username: typeof v.username === "string" ? v.username : "" }
    : null;
}

export async function recordTermsAccepted(version: string, username: string): Promise<TermsRecord> {
  const rec = { version, acceptedAt: new Date().toISOString(), username };
  await writeTermsRecord(rec);
  return rec;
}

/** Put a terms record back as it was (restore from a backup). */
export async function writeTermsRecord(rec: TermsRecord): Promise<void> {
  await writeMeta("terms", rec);
}

export type HomePlace = { name: string; latitude: number; longitude: number };

/** A place as sent by a screen or kept in a backup; null when it is not a real place. */
export function parsePlace(raw: unknown): HomePlace | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
  const { latitude, longitude } = o;
  if (!name || typeof latitude !== "number" || typeof longitude !== "number") return null;
  if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return null;
  return { name, latitude, longitude };
}

/** Where this Nexternel is (chosen in setup or with the first sunrise / sunset automation). */
export async function getPlace(): Promise<HomePlace | null> {
  return parsePlace(await readMeta("place"));
}

export async function setPlace(place: HomePlace): Promise<void> {
  await writeMeta("place", place);
}
