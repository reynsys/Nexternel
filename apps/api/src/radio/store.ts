/**
 * My stations (shared by everyone, in the order people put them) and the equaliser settings
 * people saved under their own names. Both are kept in the database and in backups.
 */
import { getPool } from "../db.js";
import { countryName, type RadioStation } from "./directory.js";

export const STATIONS_MAX = 200;
export const PRESETS_MAX = 50;
export const PRESET_NAME_MAX = 30;
/** Deep bass, Bass, Middle, Upper middle, Treble: each −12 to +12 dB. */
export const EQ_BANDS = 5;
export const EQ_LIMIT = 12;

export async function ensureRadioSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS radio_stations (
      uuid        TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      url         TEXT NOT NULL,
      logo        TEXT NOT NULL DEFAULT '',
      country     TEXT NOT NULL DEFAULT '',
      country_code TEXT NOT NULL DEFAULT '',
      place       TEXT NOT NULL DEFAULT '',
      language    TEXT NOT NULL DEFAULT '',
      tags        TEXT NOT NULL DEFAULT '',
      codec       TEXT NOT NULL DEFAULT '',
      bitrate     INTEGER NOT NULL DEFAULT 0,
      position    INTEGER NOT NULL DEFAULT 0,
      added_by    VARCHAR(100),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS radio_presets (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      name        TEXT NOT NULL UNIQUE,
      gains       JSONB NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

type Row = {
  uuid: string;
  name: string;
  url: string;
  logo: string;
  country: string;
  country_code: string;
  place: string;
  language: string;
  tags: string;
  codec: string;
  bitrate: number;
};

const fromRow = (r: Row): RadioStation => ({
  uuid: r.uuid,
  name: r.name,
  url: r.url,
  logo: r.logo,
  country: countryName(r.country_code, r.country),
  countryCode: r.country_code,
  place: r.place,
  language: r.language,
  tags: r.tags,
  codec: r.codec,
  bitrate: r.bitrate,
});

/** My stations, in their order. */
export async function myStations(): Promise<RadioStation[]> {
  const r = await getPool().query<Row>(`SELECT * FROM radio_stations ORDER BY position, created_at`);
  return r.rows.map(fromRow);
}

export async function myStation(uuid: string): Promise<RadioStation | null> {
  const r = await getPool().query<Row>(`SELECT * FROM radio_stations WHERE uuid = $1`, [uuid]);
  return r.rows[0] ? fromRow(r.rows[0]) : null;
}

/** Adds the station at the end (false: it was already there). */
export async function addStation(s: RadioStation, who: string | null): Promise<boolean> {
  const r = await getPool().query(
    `INSERT INTO radio_stations (uuid, name, url, logo, country, country_code, place, language, tags, codec, bitrate, position, added_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,(SELECT COALESCE(MAX(position),0)+1 FROM radio_stations),$12)
     ON CONFLICT (uuid) DO NOTHING`,
    [s.uuid, s.name, s.url, s.logo, s.country, s.countryCode, s.place, s.language, s.tags, s.codec, s.bitrate, who]
  );
  return (r.rowCount ?? 0) > 0;
}

export async function countStations(): Promise<number> {
  const r = await getPool().query<{ n: string }>(`SELECT COUNT(*) AS n FROM radio_stations`);
  return Number(r.rows[0]?.n ?? 0);
}

/** The removed station's name (null: not in My stations). */
export async function removeStation(uuid: string): Promise<string | null> {
  const r = await getPool().query<{ name: string }>(`DELETE FROM radio_stations WHERE uuid = $1 RETURNING name`, [uuid]);
  return r.rows[0]?.name ?? null;
}

/** Puts My stations in the given order; stations not named keep their place after them. */
export async function orderStations(uuids: string[]): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE radio_stations s SET position = o.pos FROM UNNEST($1::text[]) WITH ORDINALITY AS o(uuid, pos) WHERE s.uuid = o.uuid`,
    [uuids]
  );
  await pool.query(`UPDATE radio_stations SET position = $1 + position WHERE NOT (uuid = ANY($2::text[]))`, [uuids.length, uuids]);
}

export type EqPreset = { id: string; name: string; gains: number[] };

/** A gains list, checked: five numbers, each within ±12 dB, to one decimal. */
export function readGains(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== EQ_BANDS) return null;
  const out: number[] = [];
  for (const v of value) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    out.push(Math.round(Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, v)) * 10) / 10);
  }
  return out;
}

export async function listPresets(): Promise<EqPreset[]> {
  const r = await getPool().query<{ id: string; name: string; gains: unknown }>(`SELECT id, name, gains FROM radio_presets ORDER BY name`);
  return r.rows.map((p) => ({ id: p.id, name: p.name, gains: readGains(p.gains) ?? [0, 0, 0, 0, 0] }));
}

export async function countPresets(): Promise<number> {
  const r = await getPool().query<{ n: string }>(`SELECT COUNT(*) AS n FROM radio_presets`);
  return Number(r.rows[0]?.n ?? 0);
}

/** Saves under the name; the same name again replaces it. */
export async function savePreset(name: string, gains: number[]): Promise<string> {
  const r = await getPool().query<{ id: string }>(
    `INSERT INTO radio_presets (name, gains) VALUES ($1, $2::jsonb)
     ON CONFLICT (name) DO UPDATE SET gains = EXCLUDED.gains RETURNING id`,
    [name, JSON.stringify(gains)]
  );
  return r.rows[0]!.id;
}

export async function presetExists(name: string): Promise<boolean> {
  const r = await getPool().query(`SELECT 1 FROM radio_presets WHERE name = $1`, [name]);
  return (r.rowCount ?? 0) > 0;
}

export async function deletePreset(id: string): Promise<string | null> {
  const r = await getPool().query<{ name: string }>(`DELETE FROM radio_presets WHERE id = $1 RETURNING name`, [id]);
  return r.rows[0]?.name ?? null;
}

/** For a backup. */
export type ExportedRadio = { stations: RadioStation[]; presets: { name: string; gains: number[] }[] };

export async function exportRadio(): Promise<ExportedRadio> {
  return { stations: await myStations(), presets: (await listPresets()).map(({ name, gains }) => ({ name, gains })) };
}
