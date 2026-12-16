/**
 * Settings → General: the home's time zone and how it writes times and dates. Kept in installation_meta
 * ("general"); what is not chosen is as usual where the home is.
 */
import { homeFormat, homeFormatOfZone, readHomeFormat, setHomeFormat, type HomeFormat } from "@nexternel/domain";
import { getPool } from "../db.js";

/** Only what was chosen. */
export type GeneralChoices = Partial<HomeFormat> & { timeZone?: string };

/** The computer's own time zone, as installed. */
const INSTALLED = process.env.TZ;
let chosen: GeneralChoices = {};

export const zone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function isZone(raw: unknown): raw is string {
  if (typeof raw !== "string" || !/^[A-Za-z][A-Za-z0-9_+\-/]{1,60}$/.test(raw)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: raw });
    return true;
  } catch {
    return false;
  }
}

/** Only real choices. */
export function readChoices(raw: unknown): GeneralChoices {
  const o = (raw ?? {}) as Record<string, unknown>;
  const base = homeFormatOfZone("Europe/London");
  const read = readHomeFormat(o, base);
  const out: GeneralChoices = Object.fromEntries((Object.keys(base) as (keyof HomeFormat)[]).filter((k) => o[k] !== undefined && read[k] === o[k]).map((k) => [k, read[k]]));
  if (isZone(o.timeZone)) out.timeZone = o.timeZone;
  return out;
}

function use(next: GeneralChoices): void {
  chosen = next;
  // Everything here works with the home's own days and hours: the whole server follows.
  if (next.timeZone) process.env.TZ = next.timeZone;
  else if (INSTALLED) process.env.TZ = INSTALLED;
  else delete process.env.TZ;
  setHomeFormat(readHomeFormat(next, homeFormatOfZone(zone())));
}

/** At the start, before anything that looks at the clock. */
export async function loadGeneral(): Promise<void> {
  const r = await getPool().query<{ value: unknown }>(`SELECT value FROM installation_meta WHERE key = 'general'`);
  use(readChoices(r.rows[0]?.value));
}

export const general = (): HomeFormat & { timeZone: string } => ({ ...homeFormat(), timeZone: zone() });
export const generalChoices = (): GeneralChoices => chosen;

export async function changeGeneral(raw: unknown): Promise<void> {
  await keepGeneral({ ...chosen, ...readChoices(raw) });
}
export async function keepGeneral(next: GeneralChoices): Promise<void> {
  await getPool().query(
    `INSERT INTO installation_meta (key, value, updated_at) VALUES ('general', $1::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(next)]
  );
  use(next);
}
