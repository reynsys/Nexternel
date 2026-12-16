/**
 * Energy: follows the meters' readings, adds up what is used per half hour, and answers what an Energy panel
 * asks. The counting rules are in meter.ts, the sums in sums.ts.
 */
import {
  convertUnit,
  CURRENCIES,
  ENERGY_KIND_WORDS,
  ENERGY_KINDS,
  ENERGY_PERIODS,
  energyUnitFor,
  GAS_KWH_PER_M3,
  measuresEnergy,
  numberOf,
  unitFamily,
  type EnergyKind,
  type EnergyPeriod,
} from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import type { CapabilityRow } from "../capabilities/store.js";
import { CONNECTIVITY_SENSOR_ACTIVE_MS } from "../devices/connectivity.js";
import { querySince } from "../history/influx.js";
import { resolveHistoryTarget } from "../history/resolve.js";
import { knownItems } from "../live/known-items.js";
import { subscribeLive } from "../telemetry/state-cache.js";
import { readPrices } from "./backup.js";
import { measuredDevices, powerItemFor, type Measured } from "./choices.js";
import { counterStep, powerStep, spread, type MeterState, type Used } from "./meter.js";
import { barsOf, dayOf, midnightBefore, parseDay, periodOf, sameMomentBefore } from "./period.js";
import {
  addUse,
  deleteSource,
  insertSource,
  keepMeters,
  listDeviceItems,
  listSources,
  loadMeters,
  readCurrency,
  readUse,
  saveCurrency,
  saveDeviceItems,
  updateSource,
  useSpans,
  type EnergySource,
  type MeterRow,
} from "./store.js";
import { SENT_KEY, shownUnit, sumUse, type UseRow } from "./sums.js";

/** What the owner asked for cannot be done (shown as it is). */
export class EnergyRefusedError extends Error {}

const TICK_MS = 60_000;
/** Readings are kept this long in history: how far back a new meter can be filled in. */
const HISTORY_MS = 30 * 24 * 60 * 60_000;
/** Devices that report only what changes: in the past, a value holds this long. */
const REPORTS_CHANGES_HOLD_MS = 24 * 60 * 60_000;
/** More than any home uses in an hour, per unit: another meter, or a wrong reading. */
const MOST_PER_HOUR: Record<string, number> = { kWh: 100, "m³": 12, "ft³": 420, gal: 3200 };
const NAME_MAX = 40;
const OTHER_MAX = 10;

type Track = {
  key: string;
  itemId: string;
  /** The unit its use is kept in. */
  unit: string;
  /** Where power below zero goes: sent to the grid. */
  belowZero: string | null;
  state: MeterState | null;
  changed: boolean;
  /** Its past is being read; readings wait until that is done. */
  filling: boolean;
};

let sources: EnergySource[] = [];
let deviceItems: string[] = [];
let tracks = new Map<string, Track>();
let byItem = new Map<string, Track[]>();
let pending = new Map<string, Map<number, number>>();
let log: Pick<FastifyBaseLogger, "warn"> | null = null;
let started = false;
let queue: Promise<unknown> = Promise.resolve();
let changing: Promise<unknown> = Promise.resolve();

const warn = (what: string) => (err: unknown) => log?.warn({ err }, what);

const isPower = (item: CapabilityRow) => unitFamily(item.unit) === "power";

function add(key: string, used: Used | null): void {
  if (!used || used.amount <= 0) return;
  const slots = pending.get(key) ?? new Map<number, number>();
  for (const [at, amount] of spread(used)) slots.set(at, (slots.get(at) ?? 0) + amount);
  pending.set(key, slots);
}

function step(t: Track, raw: number, at: number, holdMs: number): void {
  const item = knownItems.item(t.itemId);
  if (!item) return;
  const power = isPower(item);
  const value = power ? convertUnit(raw, item.unit, "kW") : convertUnit(raw, item.unit, t.unit);
  if (value === null) return;
  const r = power
    ? powerStep(t.state, { value, at }, holdMs)
    : counterStep(t.state, { value, at }, { maxPerHour: MOST_PER_HOUR[t.unit] ?? 1000, midnight: midnightBefore });
  t.changed ||= r.state !== t.state;
  t.state = r.state;
  if (r.used && r.used.amount < 0) {
    if (t.belowZero) add(t.belowZero, { ...r.used, amount: -r.used.amount });
  } else add(t.key, r.used);
}

/** Once a minute: power that stays the same goes on being used, also when its device reports only changes. */
function tick(): void {
  const now = Date.now();
  for (const t of tracks.values()) {
    const item = knownItems.item(t.itemId);
    if (!item || t.filling || !isPower(item)) continue;
    const value = numberOf(knownItems.known(t.itemId).live?.value);
    if (value !== null) step(t, value, now, CONNECTIVITY_SENSOR_ACTIVE_MS);
  }
}

/** Save what was added up since the last time. One at a time, in order. */
function flush(): Promise<void> {
  const run = queue.then(async () => {
    const changed = [...tracks.values()].filter((t) => t.changed && t.state);
    if (!pending.size && !changed.length) return;
    const taken = pending;
    pending = new Map();
    for (const t of changed) t.changed = false;
    const rows: UseRow[] = [...taken].flatMap(([key, slots]) => [...slots].map(([at, used]) => ({ key, at, used })));
    const meters: MeterRow[] = changed.map((t) => ({ key: t.key, itemId: t.itemId, value: t.state!.value, at: t.state!.at }));
    try {
      await addUse(rows, meters);
    } catch (err) {
      for (const t of changed) t.changed = true;
      for (const r of rows) {
        const slots = pending.get(r.key) ?? new Map<number, number>();
        slots.set(r.at, (slots.get(r.at) ?? 0) + r.used);
        pending.set(r.key, slots);
      }
      throw err;
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

/** What a new meter showed before it was added here, from its readings' history. Only after what is kept already. */
async function fillPast(t: Track): Promise<void> {
  try {
    const item = knownItems.item(t.itemId);
    const at = item ? await resolveHistoryTarget(t.itemId) : null;
    if (!item || !at?.ok) return;
    const last = (await useSpans([t.key])).get(t.key)?.last;
    const since = Math.max(Date.now() - HISTORY_MS, last ? last + 30 * 60_000 : 0);
    if (since >= Date.now()) return;
    const points = await querySince(at.target.deviceSlug, at.target.entityId, since, isPower(item) ? "mean" : "last");
    const holdMs = item.connection === "matter" || item.connection === "octopus" ? REPORTS_CHANGES_HOLD_MS : CONNECTIVITY_SENSOR_ACTIVE_MS;
    for (const p of points) step(t, p.value, p.at, holdMs);
  } catch (err) {
    log?.warn({ err, item: t.itemId }, "energy: past readings not read");
  } finally {
    t.filling = false;
  }
}

function wanted(): Omit<Track, "state" | "changed" | "filling">[] {
  const solar = sources.find((s) => s.kind === "solar");
  const out: Omit<Track, "state" | "changed" | "filling">[] = [];
  for (const s of sources) {
    out.push({ key: s.id, itemId: s.itemId, unit: s.unit, belowZero: s.kind === "electricity" && !solar?.sentItemId ? SENT_KEY : null });
    if (s.kind === "solar" && s.sentItemId) out.push({ key: SENT_KEY, itemId: s.sentItemId, unit: "kWh", belowZero: null });
  }
  for (const id of deviceItems) out.push({ key: id, itemId: id, unit: "kWh", belowZero: null });
  return out;
}

/** Read the choices again and follow exactly those readings. */
async function load(): Promise<void> {
  await flush().catch(warn("energy not saved"));
  [sources, deviceItems] = [await listSources(), await listDeviceItems()];
  const kept = new Map((await loadMeters()).map((m) => [m.key, m]));
  const next = new Map<string, Track>();
  const fresh: Track[] = [];
  for (const w of wanted()) {
    const now = tracks.get(w.key);
    if (now && now.itemId === w.itemId && now.unit === w.unit) {
      now.belowZero = w.belowZero;
      next.set(w.key, now);
      continue;
    }
    const m = kept.get(w.key);
    const state = m && m.itemId === w.itemId && (!now || now.unit === w.unit) ? { value: m.value, at: m.at } : null;
    const t: Track = { ...w, state, changed: false, filling: !state };
    next.set(w.key, t);
    if (!state) fresh.push(t);
  }
  tracks = next;
  byItem = new Map();
  for (const t of next.values()) byItem.set(t.itemId, [...(byItem.get(t.itemId) ?? []), t]);
  for (const key of pending.keys()) if (!next.has(key) && key !== SENT_KEY) pending.delete(key);
  await keepMeters([...next.keys()]);
  for (const t of fresh) await fillPast(t);
  await flush().catch(warn("energy not saved"));
}

/** Changes one after the other: two windows saving at once do not mix. */
function change<T>(work: () => Promise<T>): Promise<T> {
  const run = changing.then(work);
  changing = run.catch(() => undefined);
  return run;
}

// --- the owner's choices ---

const EURO = new Set(["Amsterdam", "Andorra", "Athens", "Berlin", "Bratislava", "Brussels", "Busingen", "Dublin", "Helsinki", "Lisbon", "Ljubljana", "Luxembourg", "Madrid", "Malta", "Mariehamn", "Monaco", "Paris", "Podgorica", "Riga", "Rome", "San_Marino", "Sofia", "Tallinn", "Vatican", "Vienna", "Vilnius", "Zagreb"]);
const PLACE_CURRENCY: Record<string, string> = {
  "Europe/Zurich": "CHF", "Europe/Prague": "CZK", "Europe/Copenhagen": "DKK", "Europe/Budapest": "HUF", "Europe/Oslo": "NOK", "Europe/Warsaw": "PLN",
  "Europe/Bucharest": "RON", "Europe/Stockholm": "SEK", "Europe/Istanbul": "TRY", "Asia/Nicosia": "EUR", "Asia/Kolkata": "INR", "Asia/Calcutta": "INR",
  "Asia/Tokyo": "JPY", "Africa/Johannesburg": "ZAR", "Pacific/Auckland": "NZD", "America/Sao_Paulo": "BRL", "America/Toronto": "CAD",
  "America/Vancouver": "CAD", "America/Halifax": "CAD", "America/Winnipeg": "CAD", "America/Edmonton": "CAD", "America/Montreal": "CAD",
};

/** The money used where this home is (by its time zone), until the owner chooses. */
export function currencyOfZone(zone: string): string {
  const [area, place] = zone.split("/");
  if (PLACE_CURRENCY[zone]) return PLACE_CURRENCY[zone]!;
  if (area === "Europe") return place && EURO.has(place) ? "EUR" : "GBP";
  if (area === "Australia") return "AUD";
  if (area === "America" || area === "US") return "USD";
  return "GBP";
}

async function currency(): Promise<string> {
  return (await readCurrency()) ?? currencyOfZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function checkSource(raw: unknown, was: EnergySource | null): Omit<EnergySource, "id"> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const kind = was?.kind ?? (b.kind as EnergyKind);
  if (!ENERGY_KINDS.includes(kind)) throw new EnergyRefusedError("Choose what it measures.");
  const others = sources.filter((s) => s.id !== was?.id);
  if (kind !== "other" && others.some((s) => s.kind === kind)) throw new EnergyRefusedError(`${ENERGY_KIND_WORDS[kind]} is already there.`);
  if (kind === "other" && others.filter((s) => s.kind === "other").length >= OTHER_MAX) throw new EnergyRefusedError(`At most ${OTHER_MAX} of these.`);
  const name = kind === "other" ? String(b.name ?? "").replace(/\s+/g, " ").trim().slice(0, NAME_MAX) : ENERGY_KIND_WORDS[kind];
  if (!name) throw new EnergyRefusedError("Enter a name.");
  const itemId = typeof b.itemId === "string" && UUID.test(b.itemId) ? b.itemId : "";
  const item = knownItems.item(itemId);
  // A meter whose device is away or switched off keeps its place while other things are changed.
  if (!item && itemId !== was?.itemId) throw new EnergyRefusedError("Choose the reading.");
  if (item && !measuresEnergy(kind, item.unit)) throw new EnergyRefusedError(`${item.name} does not measure this.`);
  if (others.some((s) => s.itemId === itemId)) throw new EnergyRefusedError("Another meter already uses this reading.");
  let sentItemId: string | null = null;
  if (kind === "solar" && typeof b.sentItemId === "string" && UUID.test(b.sentItemId)) {
    const sent = knownItems.item(b.sentItemId);
    if ((!sent && b.sentItemId !== was?.sentItemId) || (sent && !measuresEnergy("electricity", sent.unit))) throw new EnergyRefusedError("Choose the reading for what is sent to the grid.");
    sentItemId = b.sentItemId;
  }
  const unit = item ? energyUnitFor(item.unit) : was!.unit;
  const per = Number(b.kwhPerM3);
  const kwhPerM3 = kind === "gas" && unit === "m³" && b.kwhPerM3 !== null ? (per > 0 && per < 100 ? per : GAS_KWH_PER_M3) : null;
  return { kind, name, itemId, sentItemId, unit, kwhPerM3, prices: kind === "solar" ? [] : readPrices(b.prices) };
}

/** The use kept so far, put in the new meter's unit. */
function unitTimes(was: EnergySource, unit: string): number {
  if (was.unit === unit) return 1;
  const times = convertUnit(1, was.unit, unit) ?? (was.unit === "m³" && unit === "kWh" ? (was.kwhPerM3 ?? GAS_KWH_PER_M3) : unit === "m³" && was.unit === "kWh" ? 1 / GAS_KWH_PER_M3 : null);
  if (times === null) throw new EnergyRefusedError(`This reading is in ${unit}; the totals so far are in ${was.unit}. Remove ${was.name} first, then add it again.`);
  return times;
}

const watts = (item: CapabilityRow | null | undefined): number | null => {
  const v = item ? numberOf(knownItems.known(item.id).live?.value) : null;
  return v === null ? null : convertUnit(v, item!.unit, "W");
};

/** Devices that can be shown: everything that measures its own use, but not the home's meters. */
function offered(): (Measured & { on: boolean })[] {
  const all = knownItems.all().filter((c) => c.connection !== "calculated");
  const meters = new Set(sources.flatMap((s) => [s.itemId, s.sentItemId ?? ""]));
  const on = new Set(deviceItems);
  return measuredDevices(all)
    .filter((m) => !m.itemIds.some((id) => meters.has(id)))
    .map((m) => {
      const chosen = m.itemIds.find((id) => on.has(id));
      return { ...m, id: chosen ?? m.id, on: Boolean(chosen) };
    });
}

export const energy = {
  async start(logger: Pick<FastifyBaseLogger, "warn">): Promise<void> {
    if (started) return;
    started = true;
    log = logger;
    await knownItems.start(logger);
    subscribeLive(({ state }) => {
      const mine = byItem.get(state.capabilityId);
      if (!mine || state.quality !== "good" || state.retained) return;
      const value = numberOf(state.value);
      if (value === null) return;
      for (const t of mine) if (!t.filling) step(t, value, Date.parse(state.updatedAt), CONNECTIVITY_SENSOR_ACTIVE_MS);
    });
    setInterval(() => {
      tick();
      void flush().catch(warn("energy not saved"));
    }, TICK_MS).unref?.();
    await change(load);
  },

  /** After a backup was brought back. */
  reload: (): Promise<void> =>
    change(async () => {
      tracks = new Map();
      pending = new Map();
      await knownItems.load();
      await load();
    }),

  async settings() {
    const spans = await useSpans(sources.map((s) => s.id));
    return {
      currency: await currency(),
      sources: sources.map((s) => {
        const first = spans.get(s.id)?.first;
        return { ...s, since: first === undefined ? null : dayOf(first), why: knownItems.known(s.itemId).short };
      }),
      devices: offered().map((m) => ({ id: m.id, name: m.name, room: m.room, watts: watts(m.powerItem), on: m.on })),
      /** Readings a meter can be. */
      readings: knownItems
        .all()
        .filter((c) => c.source_type === "sensor" && ENERGY_KINDS.some((k) => measuresEnergy(k, c.unit)))
        .map((c) => ({ id: c.id, device: c.device_name, name: c.name, unit: c.unit, value: numberOf(knownItems.known(c.id).live?.value) })),
    };
  },

  setCurrency: async (raw: unknown): Promise<void> => {
    const code = CURRENCIES.find((c) => c.code === raw)?.code;
    if (!code) throw new EnergyRefusedError("Choose a currency.");
    await saveCurrency(code);
  },

  addSource: (raw: unknown): Promise<string> =>
    change(async () => {
      const id = await insertSource(checkSource(raw, null));
      await load();
      return id;
    }),

  changeSource: (id: string, raw: unknown): Promise<boolean> =>
    change(async () => {
      const was = sources.find((s) => s.id === id);
      if (!was) return false;
      const next = { id, ...checkSource(raw, was) };
      const times = unitTimes(was, next.unit);
      await flush();
      await updateSource(next, times);
      await load();
      return true;
    }),

  removeSource: (id: string): Promise<boolean> =>
    change(async () => {
      const was = sources.find((s) => s.id === id);
      if (!was) return false;
      await flush();
      await deleteSource(was);
      await load();
      return true;
    }),

  setDevices: (raw: unknown): Promise<void> =>
    change(async () => {
      const ids = new Set(Array.isArray(raw) ? raw : []);
      await saveDeviceItems(offered().filter((m) => ids.has(m.id)).map((m) => m.id));
      await load();
    }),

  /** The power now: of the home, from the grid and the sun, and of each chosen device. */
  now() {
    const all = knownItems.all();
    const live = (itemId: string | null | undefined) => {
      const item = itemId ? knownItems.item(itemId) : null;
      const power = item ? powerItemFor(item, all) : null;
      return { watts: watts(power), why: item && !power ? "No live reading" : knownItems.known(power?.id ?? itemId ?? "").short };
    };
    const grid = sources.find((s) => s.kind === "electricity");
    const sun = sources.find((s) => s.kind === "solar");
    const g = grid ? live(grid.itemId) : null;
    const s = sun ? live(sun.itemId) : null;
    const solar = s ? (s.watts === null ? null : Math.max(0, s.watts)) : null;
    const sentItem = sun?.sentItemId ? live(sun.sentItemId).watts : null;
    const sent = g?.watts != null && g.watts < 0 ? -g.watts : Math.max(0, sentItem ?? 0);
    const fromGrid = g?.watts == null ? null : Math.max(0, g.watts);
    return {
      meter: Boolean(grid),
      grid: fromGrid,
      gridWhy: g?.why ?? null,
      hasSolar: Boolean(sun),
      solar,
      solarWhy: s?.why ?? null,
      sent,
      home: fromGrid === null ? null : Math.max(0, fromGrid + (solar ?? 0) - sent),
      devices: offered()
        .filter((m) => m.on)
        .map((m) => ({ id: m.id, name: m.name, icon: (m.powerItem ?? m.totalItem)?.icon ?? null, watts: watts(m.powerItem) })),
    };
  },

  async use(periodRaw: unknown, dateRaw: unknown) {
    const period = ENERGY_PERIODS.includes(periodRaw as EnergyPeriod) ? (periodRaw as EnergyPeriod) : "day";
    await flush().catch(warn("energy not saved"));
    const now = Date.now();
    const asked = typeof dateRaw === "string" ? parseDay(dateRaw) : null;
    const span = periodOf(period, asked !== null && asked < now ? asked : now);
    const current = span.end > now;
    const shown = offered().filter((m) => m.on);
    const ids = shown.map((m) => m.id);
    const keys = [...sources.map((s) => s.id), SENT_KEY, ...ids];
    const spans = await useSpans(keys);
    const firsts = sources.flatMap((s) => spans.get(s.id)?.first ?? []);
    const firstDay = new Map(sources.flatMap((s) => (spans.has(s.id) ? [[s.id, dayOf(spans.get(s.id)!.first)] as const] : [])));
    // With solar, what a device costs depends on the sun at that moment: half hours are needed.
    const per = period === "day" || (ids.length > 0 && sources.some((s) => s.kind === "solar")) ? "slot" : "day";

    const sum = async (from: number, to: number, end: number, bars: number[]) => {
      const days: string[] = [];
      for (const t of barsOf("month", { start: from, end: to })) days.push(dayOf(t));
      return sumUse({ rows: await readUse(keys, from, to, per), sources, deviceIds: ids, bars, end, perDay: period !== "day", firstDay, days });
    };
    const bars = barsOf(period, span);
    const total = await sum(span.start, Math.min(span.end, now + 1), span.end, bars);

    // The same part of the period before, when it was measured from its start.
    const before = periodOf(period, span.start, -1);
    const until = current ? sameMomentBefore(period, now) : before.end;
    const covered = firsts.length > 0 && firsts.length === sources.length && Math.max(...firsts) <= before.start + 60 * 60_000;
    const prev = covered ? await sum(before.start, until, before.end, [before.start]) : null;

    const name = new Map(shown.map((m) => [m.id, m.name]));
    return {
      period,
      start: dayOf(span.start),
      end: dayOf(span.end - 1),
      current,
      now,
      /** The day to ask for to see the one before or after; null when there is none. */
      before: firsts.length && Math.min(...firsts) < span.start ? dayOf(before.start) : null,
      after: current ? null : dayOf(span.end),
      currency: await currency(),
      bars,
      sources: total.sources.map((x) => {
        const s = sources.find((y) => y.id === x.id)!;
        return { ...x, kind: s.kind, name: s.name, unit: shownUnit(s), why: current ? knownItems.known(s.itemId).short : null };
      }),
      sent: total.sent,
      devices: total.devices.map((d) => ({ ...d, name: name.get(d.id)! })),
      everythingElse: total.everythingElse,
      previous: prev ? { until: current ? until : null, sources: prev.sources.map(({ id, used, cost }) => ({ id, used, cost })) } : null,
    };
  },
};
