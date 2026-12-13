/**
 * The world list of radio stations: Radio Browser (radio-browser.info), a free list kept by its
 * listeners, with no account. Nexternel asks it only when someone searches or plays a station that
 * is not yet in My stations; the answers are kept for a while so it is asked as little as possible.
 */
import dns from "node:dns/promises";
import { getOutside, readSmall } from "./fetch-outside.js";

/** What a Radio panel needs to know about one station. */
export type RadioStation = {
  /** Radio Browser's id for the station. */
  uuid: string;
  name: string;
  url: string;
  logo: string;
  country: string;
  countryCode: string;
  /** Region or city, when the list has it. */
  place: string;
  language: string;
  /** Kinds of music, as the list writes them ("jazz,soul"). */
  tags: string;
  /** MP3, AAC, OGG… */
  codec: string;
  /** Sound quality in kbps (0: not known). */
  bitrate: number;
};

const FALLBACK_SERVER = "de1.api.radio-browser.info";
let servers: { names: string[]; at: number } | null = null;

/** Radio Browser's own way to find its servers (the list says which ones are running). */
async function serverNames(): Promise<string[]> {
  if (servers && Date.now() - servers.at < 6 * 3600_000) return servers.names;
  let names: string[] = [];
  try {
    names = (await dns.resolveSrv("_api._tcp.radio-browser.info")).map((r) => r.name).filter((n) => /\.radio-browser\.info$/i.test(n));
  } catch {
    /* fall back below */
  }
  if (!names.length) names = [FALLBACK_SERVER];
  servers = { names, at: Date.now() };
  return names;
}

export class DirectoryError extends Error {}

async function ask<T>(path: string): Promise<T> {
  const names = await serverNames();
  let last: unknown = null;
  for (const name of names) {
    try {
      const { res } = await getOutside(`https://${name}${path}`, { timeoutMs: 8000, headers: { accept: "application/json" } });
      if ((res.statusCode ?? 0) !== 200) {
        res.resume();
        throw new Error(`status ${res.statusCode}`);
      }
      return JSON.parse((await readSmall(res, 8 * 1024 * 1024)).toString("utf8")) as T;
    } catch (err) {
      last = err;
    }
  }
  void last;
  throw new DirectoryError("The world list of stations can’t be reached right now.");
}

type RawStation = {
  stationuuid?: string;
  name?: string;
  url?: string;
  url_resolved?: string;
  favicon?: string;
  country?: string;
  countrycode?: string;
  state?: string;
  language?: string;
  tags?: string;
  codec?: string;
  bitrate?: number;
  hls?: number;
  lastcheckok?: number;
};

const regionNames = new Intl.DisplayNames(["en-GB"], { type: "region" });
/** The country's everyday English name from its code ("US" → "United States"); the list's own name otherwise. */
export function countryName(code: string, fallback: string): string {
  if (/^[A-Z]{2}$/.test(code)) {
    try {
      const name = regionNames.of(code);
      if (name && name !== code) return name;
    } catch {
      /* not a known code */
    }
  }
  return fallback;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Sound most screens can play. HLS (a list of short pieces) and unknown kinds are left out. */
const PLAYABLE = new Set(["MP3", "AAC", "AAC+", "OGG", "OPUS", "FLAC"]);

export function toStation(r: RawStation): RadioStation | null {
  const uuid = str(r.stationuuid, 64);
  const url = str(r.url_resolved, 600) || str(r.url, 600);
  const name = str(r.name, 80);
  if (!uuid || !url || !name || r.hls === 1) return null;
  const codec = str(r.codec, 12).toUpperCase();
  if (codec && codec !== "UNKNOWN" && !PLAYABLE.has(codec)) return null;
  return {
    uuid,
    name,
    url,
    logo: str(r.favicon, 600),
    country: countryName(str(r.countrycode, 2).toUpperCase(), str(r.country, 60)),
    countryCode: str(r.countrycode, 2).toUpperCase(),
    place: str(r.state, 60),
    language: str(r.language, 80),
    tags: str(r.tags, 160),
    codec: codec === "UNKNOWN" ? "" : codec,
    bitrate: typeof r.bitrate === "number" && r.bitrate > 0 && r.bitrate < 10_000 ? Math.round(r.bitrate) : 0,
  };
}

export type SearchInput = { name?: string; countryCode?: string; language?: string; tag?: string; offset?: number };
export const SEARCH_PAGE = 40;

/** Stations that work, most listened first. */
/** One page of the world list. Some stations of a page are left out (HLS, unknown sound), so the
 * screen asks for the next page at `next`, and `more` says whether the world list has more. */
export async function searchStations(input: SearchInput): Promise<{ stations: RadioStation[]; next: number; more: boolean }> {
  const offset = Math.max(0, Math.min(input.offset ?? 0, 5000));
  const q = new URLSearchParams({
    hidebroken: "true",
    order: "clickcount",
    reverse: "true",
    limit: String(SEARCH_PAGE),
    offset: String(offset),
  });
  if (input.name) q.set("name", input.name.slice(0, 80));
  if (input.countryCode) q.set("countrycode", input.countryCode.slice(0, 2));
  if (input.language) q.set("language", input.language.slice(0, 60));
  if (input.tag) q.set("tag", input.tag.slice(0, 60));
  const raw = await ask<RawStation[]>(`/json/stations/search?${q}`);
  const page = Array.isArray(raw) ? raw : [];
  return {
    stations: page.map(toStation).filter((s): s is RadioStation => s !== null),
    next: offset + page.length,
    more: page.length >= SEARCH_PAGE,
  };
}

const byUuid = new Map<string, { station: RadioStation | null; at: number }>();

/** One station by its id (kept for an hour). */
export async function stationByUuid(uuid: string): Promise<RadioStation | null> {
  const hit = byUuid.get(uuid);
  if (hit && Date.now() - hit.at < 3600_000) return hit.station;
  const raw = await ask<RawStation[]>(`/json/stations/byuuid/${encodeURIComponent(uuid)}`);
  const station = Array.isArray(raw) && raw[0] ? toStation(raw[0]) : null;
  if (byUuid.size > 500) byUuid.clear();
  byUuid.set(uuid, { station, at: Date.now() });
  return station;
}

export type Choice = { value: string; label: string; count: number };
const choices = new Map<string, { list: Choice[]; at: number }>();

async function cachedChoices(key: string, load: () => Promise<Choice[]>): Promise<Choice[]> {
  const hit = choices.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.list;
  const list = await load();
  choices.set(key, { list, at: Date.now() });
  return list;
}

type RawChoice = { name?: string; iso_3166_1?: string; stationcount?: number };

/** Countries with stations, by name. */
export function countryChoices(): Promise<Choice[]> {
  return cachedChoices("countries", async () => {
    const raw = await ask<RawChoice[]>(`/json/countries?hidebroken=true`);
    return raw
      .filter((c) => c.iso_3166_1 && c.name && (c.stationcount ?? 0) > 0)
      .map((c) => ({ value: c.iso_3166_1!.toUpperCase(), label: countryName(c.iso_3166_1!.toUpperCase(), c.name!), count: c.stationcount ?? 0 }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
}

const title = (s: string) => s.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

/** Languages with at least a few stations, by name. */
export function languageChoices(): Promise<Choice[]> {
  return cachedChoices("languages", async () => {
    const raw = await ask<RawChoice[]>(`/json/languages?hidebroken=true&order=stationcount&reverse=true&limit=150`);
    return raw
      .filter((c) => c.name && (c.stationcount ?? 0) >= 5)
      .map((c) => ({ value: c.name!, label: title(c.name!), count: c.stationcount ?? 0 }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
}

/** The most used kinds of music, by name. */
export function tagChoices(): Promise<Choice[]> {
  return cachedChoices("tags", async () => {
    const raw = await ask<RawChoice[]>(`/json/tags?hidebroken=true&order=stationcount&reverse=true&limit=200`);
    return raw
      .filter((c) => c.name && c.name.length <= 30 && (c.stationcount ?? 0) >= 20)
      .map((c) => ({ value: c.name!, label: title(c.name!), count: c.stationcount ?? 0 }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });
}
