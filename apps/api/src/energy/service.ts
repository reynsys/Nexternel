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
import { readLook, readPrices } from "./backup.js";
import { measuredDevices, powerItemFor, type Measured } from "./choices.js";
import { counterStep, powerStep, spread, type MeterState, type Used } from "./meter.js";
import { SecondMeter } from "./second.js";
import { barsOf, dayOf, midnightBefore, parseDay, periodOf, sameMomentBefore, underSameHours } from "./period.js";
import {
  addUse,
  deleteSource,
  insertSource,
  keepMeters,
  listDeviceItems,
  listSources,
  loadMeters,
  readCosts,
  readCurrency,
  readLooks,
  readUse,
  saveMeta,
  saveDeviceItems,
  updateSource,
  useSpans,
  type EnergyLooks,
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
  /** The second meter of the source with this key; its own key is secondKey(). */
  secondOf?: string;
  /** Where power below zero goes: sent to the grid. */
  belowZero: string | null;
  state: MeterState | null;
  changed: boolean;
  /** Its past is being read; readings wait until that is done. */
  filling: boolean;
};

let sources: EnergySource[] = [];
let deviceItems: string[] = [];
let looks: EnergyLooks = {};
let tracks = new Map<string, Track>();
let byItem = new Map<string, Track[]>();
let pending = new Map<string, Map<number, number>>();
/** By the main meter's key. */
let seconds = new Map<string, SecondMeter>();
const startedAt = Date.now();
const secondKey = (id: string) => `${id}#2`;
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
  const was = t.state;
  t.changed ||= r.state !== was;
  t.state = r.state;
  if (t.secondOf) {
    seconds.get(t.secondOf)?.saw(r.used);
    takeOver(t.secondOf);
    return;
  }
  // The second meter counts for the time this one was silent.
  const counted = Boolean(was) && (!power || at - was!.at <= holdMs);
  for (const u of (at > (was?.at ?? 0) && seconds.get(t.key)?.mainReported(at, counted)) || []) count(t, u);
  count(t, r.used);
}

function count(t: Track, used: Used | null): void {
  if (used && used.amount < 0) {
    if (t.belowZero) add(t.belowZero, { ...used, amount: -used.amount });
  } else add(t.key, used);
}

/** The main meter gives no reading any more: the second one counts from its last one on. */
function takeOver(key: string): void {
  const main = tracks.get(key);
  const second = seconds.get(key);
  if (!main || !second || main.filling || numberOf(knownItems.known(main.itemId).live?.value) !== null) return;
  // Just after a start nothing has reported yet: that is not silence.
  if (Date.now() - startedAt < CONNECTIVITY_SENSOR_ACTIVE_MS) return;
  for (const u of second.takeOver(main.state?.at ?? 0)) count(main, u);
  // Once back it starts afresh: a total so far would count this time again.
  if (main.state) [main.state, main.changed] = [null, true];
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
    const changed = [...tracks.values()].filter((t) => t.changed);
    if (!pending.size && !changed.length) return;
    const taken = pending;
    pending = new Map();
    for (const t of changed) t.changed = false;
    const rows: UseRow[] = [...taken].flatMap(([key, slots]) => [...slots].map(([at, used]) => ({ key, at, used })));
    const meters: MeterRow[] = changed.filter((t) => t.state).map((t) => ({ key: t.key, itemId: t.itemId, value: t.state!.value, at: t.state!.at }));
    try {
      await addUse(rows, meters, changed.filter((t) => !t.state).map((t) => t.key));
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
    const holdMs = item.connection === "matter" || item.connection === "zigbee" || item.connection === "octopus" ? REPORTS_CHANGES_HOLD_MS : CONNECTIVITY_SENSOR_ACTIVE_MS;
    for (const p of points) step(t, p.value, p.at, holdMs);
  } catch (err) {
    log?.warn({ err, item: t.itemId }, "energy: past readings not read");
  } finally {
    t.filling = false;
  }
}

/** What is added up: everything but a battery. */
const counted = () => sources.filter((s) => s.kind !== "battery");

function wanted(): Omit<Track, "state" | "changed" | "filling">[] {
  const solar = sources.find((s) => s.kind === "solar");
  const out: Omit<Track, "state" | "changed" | "filling">[] = [];
  for (const s of counted()) {
    out.push({ key: s.id, itemId: s.itemId, unit: s.unit, belowZero: s.kind === "electricity" && !solar?.sentItemId ? SENT_KEY : null });
    if (s.secondItemId) out.push({ key: secondKey(s.id), itemId: s.secondItemId, unit: s.unit, belowZero: null, secondOf: s.id });
    if (s.kind === "solar" && s.sentItemId) out.push({ key: SENT_KEY, itemId: s.sentItemId, unit: "kWh", belowZero: null });
  }
  for (const id of deviceItems) out.push({ key: id, itemId: id, unit: "kWh", belowZero: null });
  return out;
}

/** Read the choices again and follow exactly those readings. */
async function load(): Promise<void> {
  await flush().catch(warn("energy not saved"));
  [sources, deviceItems, looks] = [await listSources(), await listDeviceItems(), await readLooks()];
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
    const t: Track = { ...w, state, changed: false, filling: !state && !w.secondOf };
    next.set(w.key, t);
    // A second meter has no past to fill in: the main one has it.
    if (t.filling) fresh.push(t);
  }
  tracks = next;
  seconds = new Map([...next.values()].flatMap((t) => (t.secondOf ? [[t.secondOf, seconds.get(t.secondOf) ?? new SecondMeter()] as const] : [])));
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

/** Costs are shown when that is chosen; not chosen yet: once there is a price (Rey 16/12: many want only the use). */
async function costsShown(): Promise<boolean> {
  return (await readCosts()) ?? sources.some((s) => s.prices.length > 0);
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
  if (!item && (!was || (itemId !== was.itemId && itemId !== was.secondItemId))) throw new EnergyRefusedError("Choose the reading.");
  if (item && !measuresEnergy(kind, item.unit)) throw new EnergyRefusedError(`${item.name} does not measure this.`);
  if (others.some((s) => s.itemId === itemId || s.secondItemId === itemId)) throw new EnergyRefusedError("Another meter already uses this reading.");
  let sentItemId: string | null = null;
  if (kind === "solar" && typeof b.sentItemId === "string" && UUID.test(b.sentItemId)) {
    const sent = knownItems.item(b.sentItemId);
    if ((!sent && b.sentItemId !== was?.sentItemId) || (sent && !measuresEnergy("electricity", sent.unit))) throw new EnergyRefusedError("Choose the reading for what is sent to the grid.");
    sentItemId = b.sentItemId;
  }
  let secondItemId: string | null = null;
  if (kind !== "battery" && typeof b.secondItemId === "string" && UUID.test(b.secondItemId)) {
    const second = knownItems.item(b.secondItemId);
    // The two may change places while one of them is away.
    if ((!second && b.secondItemId !== was?.secondItemId && b.secondItemId !== was?.itemId) || (second && !measuresEnergy(kind, second.unit))) throw new EnergyRefusedError("Choose the reading.");
    if (b.secondItemId === itemId || others.some((s) => s.itemId === b.secondItemId || s.secondItemId === b.secondItemId || s.sentItemId === b.secondItemId)) throw new EnergyRefusedError("Another meter already uses this reading.");
    // What the one counts must fit what the other counts.
    if (second && energyUnitFor(second.unit) !== (item ? energyUnitFor(item.unit) : was!.unit)) throw new EnergyRefusedError(`${second.device_name} counts in ${energyUnitFor(second.unit)}, the other device in ${item ? energyUnitFor(item.unit) : was!.unit}.`);
    secondItemId = b.secondItemId;
  }
  let chargeItemId: string | null = null;
  if (kind === "battery" && typeof b.chargeItemId === "string" && UUID.test(b.chargeItemId)) {
    const charge = knownItems.item(b.chargeItemId);
    if ((!charge && b.chargeItemId !== was?.chargeItemId) || (charge && charge.unit?.trim() !== "%")) throw new EnergyRefusedError("Choose the reading for how full it is.");
    chargeItemId = b.chargeItemId;
  }
  const unit = item ? energyUnitFor(item.unit) : was!.unit;
  const per = Number(b.kwhPerM3);
  const kwhPerM3 = kind === "gas" && unit === "m³" && b.kwhPerM3 !== null ? (per > 0 && per < 100 ? per : GAS_KWH_PER_M3) : null;
  return { kind, name, itemId, sentItemId, secondItemId, chargeItemId, fillsAboveZero: b.fillsAboveZero !== false, unit, kwhPerM3, prices: kind === "solar" || kind === "battery" ? [] : readPrices(b.prices) };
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

/** The reading that counts now: of the main meter, or of the backup while that gives none. */
function inUse(s: EnergySource): { itemId: string; why: string | null } {
  const main = knownItems.known(s.itemId);
  if (s.secondItemId && numberOf(main.live?.value) === null && numberOf(knownItems.known(s.secondItemId).live?.value) !== null) return { itemId: s.secondItemId, why: null };
  return { itemId: s.itemId, why: main.short };
}

/** How full a battery is: not every reading in % (humidity …). */
const isCharge = (c: CapabilityRow) => c.unit?.trim() === "%" && /batter|charge|\bsoc\b/i.test(`${c.device_name} ${c.name} ${c.original_name}`);

/** Devices that can be shown: everything that measures its own use, but not the home's meters. */
function offered(): (Measured & { on: boolean; icon: string | null; colour: string | null; autoName: string; autoIcon: string | null; ownIcon: string | null })[] {
  const all = knownItems.all().filter((c) => c.connection !== "calculated");
  const meters = new Set(sources.flatMap((s) => [s.itemId, s.sentItemId ?? "", s.secondItemId ?? ""]));
  const on = new Set(deviceItems);
  return measuredDevices(all)
    .filter((m) => !m.itemIds.some((id) => meters.has(id)))
    .map((m) => {
      const chosen = m.itemIds.find((id) => on.has(id));
      const look = m.itemIds.map((id) => looks[id]).find(Boolean);
      const own = (m.powerItem ?? m.totalItem)?.icon;
      const autoIcon = own && own !== "auto" ? own : null;
      return { ...m, id: chosen ?? m.id, on: Boolean(chosen), name: look?.name ?? m.name, icon: look?.icon ?? autoIcon, colour: look?.colour ?? null, autoName: m.name, autoIcon, ownIcon: look?.icon ?? null };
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
        return { ...s, since: first === undefined ? null : dayOf(first), why: knownItems.known(s.itemId).short, secondWhy: s.secondItemId ? knownItems.known(s.secondItemId).short : null, inUse: inUse(s).itemId };
      }),
      costs: await costsShown(),
      devices: offered().map((m) => ({ id: m.id, name: m.name, room: m.room, watts: watts(m.powerItem), on: m.on, icon: m.icon, colour: m.colour, autoName: m.autoName, autoIcon: m.autoIcon, ownIcon: m.ownIcon })),
      /** Readings a meter can be. */
      readings: knownItems
        .all()
        .filter((c) => c.source_type === "sensor" && (ENERGY_KINDS.some((k) => measuresEnergy(k, c.unit)) || isCharge(c)))
        .map((c) => ({ id: c.id, device: c.device_name, name: c.name, unit: c.unit, value: numberOf(knownItems.known(c.id).live?.value) })),
    };
  },

  setCurrency: async (raw: unknown): Promise<void> => {
    const code = CURRENCIES.find((c) => c.code === raw)?.code;
    if (!code) throw new EnergyRefusedError("Choose a currency.");
    await saveMeta({ currency: code });
  },

  setCosts: async (raw: unknown): Promise<void> => {
    if (typeof raw !== "boolean") throw new EnergyRefusedError("Choose on or off.");
    await saveMeta({ costs: raw });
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

  /** A name, icon and colour for a device (by its id here), or for Everything else ("else"). */
  setLook: (raw: unknown): Promise<void> =>
    change(async () => {
      const id = (raw as { id?: unknown } | null)?.id;
      const device = id === "else" ? null : offered().find((m) => m.id === id);
      if (id !== "else" && !device) throw new EnergyRefusedError("This device is no longer there.");
      const next = { ...looks };
      for (const key of device ? device.itemIds : ["else"]) delete next[key];
      const look = readLook(raw);
      if (look) next[id as string] = look;
      await saveMeta({ looks: next });
      looks = next;
    }),

  /** The power now: of the home, from the grid, the sun and the battery, and of each chosen device; and today's gas, water … */
  async now() {
    const all = knownItems.all();
    const live = (itemId: string | null | undefined) => {
      const item = itemId ? knownItems.item(itemId) : null;
      const power = item ? powerItemFor(item, all) : null;
      return { watts: watts(power), why: item && !power ? "No live reading" : knownItems.known(power?.id ?? itemId ?? "").short };
    };
    const grid = sources.find((s) => s.kind === "electricity");
    const sun = sources.find((s) => s.kind === "solar");
    const of = (x: EnergySource) => {
      const main = live(x.itemId);
      const second = main.watts === null && x.secondItemId ? live(x.secondItemId) : null;
      return second && second.watts !== null ? second : main;
    };
    const g = grid ? of(grid) : null;
    const s = sun ? of(sun) : null;
    const solar = s ? (s.watts === null ? null : Math.max(0, s.watts)) : null;
    const sentItem = sun?.sentItemId ? live(sun.sentItemId).watts : null;
    const sent = g?.watts != null && g.watts < 0 ? -g.watts : Math.max(0, sentItem ?? 0);
    const store = sources.find((x) => x.kind === "battery");
    const b = store ? live(store.itemId) : null;
    const charge = store?.chargeItemId ? numberOf(knownItems.known(store.chargeItemId).live?.value) : null;
    /** Above zero: from the battery into the home. */
    const fromBattery = b?.watts == null ? null : store!.fillsAboveZero ? -b.watts : b.watts;

    // What came in today; for gas, water … that is all there is: their meters say how much, not how fast.
    const each = counted();
    const time = Date.now();
    const start = periodOf("day", time).start;
    const keys = [...each.map((x) => x.id), SENT_KEY];
    const dayBefore = periodOf("day", start, -1).start;
    const recentUse = each.length ? await readUse(keys, dayBefore, time + 1, "slot") : [];
    for (const key of keys) for (const [at, used] of pending.get(key) ?? []) if (at >= dayBefore) recentUse.push({ key, at, used });
    const rows = recentUse.filter((r) => r.at >= start);
    const until = sameMomentBefore("day", time);
    const spans = await useSpans(each.map((x) => x.id));
    const today = each.map((x) => {
      const mine = rows.filter((r) => r.key === x.id);
      const times = x.kwhPerM3 ?? 1;
      const hours = Array<number>(24).fill(0);
      for (const r of mine) hours[new Date(r.at).getHours()]! += r.used * times;
      const reading = inUse(x);
      const first = spans.get(x.id)?.first;
      return {
        id: x.id,
        kind: x.kind,
        name: x.name,
        unit: shownUnit(x),
        used: mine.reduce((a, r) => a + r.used, 0) * times,
        /** In each hour of the day, from midnight. */
        hours,
        /** Up to this moment of the day before; null when that day was not measured from its start. */
        before: first !== undefined && first <= dayBefore + 60 * 60_000 ? recentUse.filter((r) => r.key === x.id && r.at < until).reduce((a, r) => a + r.used, 0) * times : null,
        /** What measures it now. */
        device: knownItems.item(reading.itemId)?.device_name ?? null,
        /** Some was used in this half hour or the one before. */
        recent: mine.some((r) => r.used > 0 && r.at > time - 60 * 60_000),
        why: reading.why,
      };
    });

    const fromGrid = g?.watts == null ? null : Math.max(0, g.watts);
    const clock = new Date(time);
    return {
      /** The time of day at the home, in hours. */
      hour: clock.getHours() + clock.getMinutes() / 60,
      meter: Boolean(grid),
      grid: fromGrid,
      gridWhy: g?.why ?? null,
      hasSolar: Boolean(sun),
      solar,
      solarWhy: s?.why ?? null,
      sent,
      home: fromGrid === null ? null : Math.max(0, fromGrid + (solar ?? 0) + (fromBattery ?? 0) - sent),
      battery: store ? { watts: fromBattery, charge, why: b?.why ?? null, device: knownItems.item(store.itemId)?.device_name ?? null } : null,
      today,
      sentToday: rows.reduce((a, r) => a + (r.key === SENT_KEY ? r.used : 0), 0),
      rest: looks.else ?? null,
      devices: offered()
        .filter((m) => m.on)
        .map((m) => ({ id: m.id, name: m.name, icon: m.icon, colour: m.colour, watts: watts(m.powerItem) })),
    };
  },

  async use(periodRaw: unknown, dateRaw: unknown, compareRaw?: unknown) {
    const period = ENERGY_PERIODS.includes(periodRaw as EnergyPeriod) ? (periodRaw as EnergyPeriod) : "day";
    await flush().catch(warn("energy not saved"));
    const now = Date.now();
    const asked = typeof dateRaw === "string" ? parseDay(dateRaw) : null;
    const span = periodOf(period, asked !== null && asked < now ? asked : now);
    const current = span.end > now;
    const sources = counted();
    const shown = offered().filter((m) => m.on);
    const ids = shown.map((m) => m.id);
    const keys = [...sources.map((s) => s.id), SENT_KEY, ...ids];
    const spans = await useSpans(keys);
    const firsts = sources.flatMap((s) => spans.get(s.id)?.first ?? []);
    const firstDay = new Map(sources.flatMap((s) => (spans.has(s.id) ? [[s.id, dayOf(spans.get(s.id)!.first)] as const] : [])));
    // With solar, what a device costs depends on the sun at that moment: half hours are needed.
    const per = period === "day" || (ids.length > 0 && sources.some((s) => s.kind === "solar")) ? "slot" : "day";

    const costs = await costsShown();
    const priced = costs ? sources : sources.map((s) => ({ ...s, prices: [] }));
    const sum = async (from: number, to: number, end: number, bars: number[]) => {
      const days: string[] = [];
      for (const t of barsOf("month", { start: from, end: to })) days.push(dayOf(t));
      return sumUse({ rows: await readUse(keys, from, to, per), sources: priced, deviceIds: ids, bars, end, perDay: period !== "day", firstDay, days });
    };
    const bars = barsOf(period, span);
    const total = await sum(span.start, Math.min(span.end, now + 1), span.end, bars);

    // The same part of the period before, when it was measured from its start.
    const before = periodOf(period, span.start, -1);
    const until = current ? sameMomentBefore(period, now) : before.end;
    const covered = firsts.length > 0 && firsts.length === sources.length && Math.max(...firsts) <= before.start + 60 * 60_000;
    const prev = covered ? await sum(before.start, until, before.end, [before.start]) : null;

    // Compare: all of the period before, bar for bar; null where a source was not measured yet.
    const beside = async () => {
      const times = barsOf(period, before);
      const whole = await sum(before.start, before.end, before.end, times);
      const under = (id: string, values: (number | null)[]) => {
        const first = spans.get(id)?.first ?? Infinity;
        const known = values.map((v, i) => ((times[i + 1] ?? before.end) > first ? v : null));
        return period === "day" ? underSameHours(times, known, bars) : known;
      };
      return { bars: period === "day" ? bars : times, sources: whole.sources.map(({ id, bars: used, costBars }) => ({ id, bars: under(id, used), costBars: under(id, costBars) })) };
    };
    const earlier = firsts.length > 0 && Math.min(...firsts) < span.start;

    const name = new Map(shown.map((m) => [m.id, m.name]));
    return {
      period,
      start: dayOf(span.start),
      end: dayOf(span.end - 1),
      current,
      now,
      /** The day to ask for to see the one before or after; null when there is none. */
      before: earlier ? dayOf(before.start) : null,
      after: current ? null : dayOf(span.end),
      currency: await currency(),
      bars,
      sources: total.sources.map((x) => {
        const s = sources.find((y) => y.id === x.id)!;
        return { ...x, kind: s.kind, name: s.name, unit: shownUnit(s), why: current ? inUse(s).why : null };
      }),
      sent: total.sent,
      devices: total.devices.map((d) => ({ ...d, name: name.get(d.id)!, colour: shown.find((m) => m.id === d.id)?.colour ?? null })),
      /** Something here measures its own use. */
      canChoose: offered().length > 0,
      everythingElse: total.everythingElse,
      restName: looks.else?.name ?? null,
      restColour: looks.else?.colour ?? null,
      previous: prev ? { until: current ? `${dayOf(until)}T${new Date(until).toTimeString().slice(0, 5)}` : null, sources: prev.sources.map(({ id, used, cost }) => ({ id, used, cost })) } : null,
      beside: compareRaw === "1" && earlier ? await beside() : null,
    };
  },
};
