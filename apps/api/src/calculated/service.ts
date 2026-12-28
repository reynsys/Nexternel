/**
 * Keeps calculated readings up to date: whenever a reading one is made from reports, it is worked out again
 * (at most once a second) and handed to the device path like any device's reading. Whether a reading counts
 * is judged as for automations (live/known-items.ts): its device is online and its value is recent.
 */
import {
  CALC_KINDS,
  CALC_MAX_SOURCES,
  CALC_MIN_SOURCES,
  calcCanWork,
  calcOpsFor,
  calculate,
  canCalculateWith,
  CALC_OP_WORDS,
  convertUnit,
  isMadeFrom,
  numberOf,
  unitFamily,
  type CalcInput,
  type CalcOp,
} from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { logActivity } from "../activity/activity.js";
import type { CapabilityRow } from "../capabilities/store.js";
import { CONNECTIVITY_SENSOR_ACTIVE_MS } from "../devices/connectivity.js";
import { devicePath } from "../devices/device-path-store.js";
import { querySensorHistory, writeSensorReadings } from "../history/influx.js";
import { historyKeyForReading } from "../history/keys.js";
import { resolveHistoryTarget } from "../history/resolve.js";
import { subscribeChanges } from "../live/changes.js";
import { knownItems } from "../live/known-items.js";
import { addNotification } from "../notifications/service.js";
import { bellTopicOn } from "../notifications/topics.js";
import { getLiveState, subscribeLive } from "../telemetry/state-cache.js";
import { PAST_STEP_MS, pastValues } from "./past.js";
import { CALC_ITEM_SLUG, insertCalculated, itemsThatExist, listCalculated, saveSourcesLeft, updateCalculated, type CalcInputChecked, type CalcRow } from "./store.js";

const SETTLE_MS = 1_000;
const CHECK_MS = 10_000;
/** Devices that report only what changes: in the past, a value holds this long. */
const REPORTS_CHANGES_HOLD_MS = 24 * 60 * 60_000;

/** What the owner asked for cannot be done (shown as it is). */
export class CalcRefusedError extends Error {}

let rows: CalcRow[] = [];
let usedBy = new Map<string, CalcRow[]>();
/** The names readings had, to say which one was removed. */
const names = new Map<string, string>();
const waiting = new Map<string, ReturnType<typeof setTimeout>>();
let log: Pick<FastifyBaseLogger, "warn"> | null = null;
let started = false;

const warn = (what: string) => (err: unknown) => log?.warn({ err }, what);

function nameOf(item: CapabilityRow): string {
  return item.connection === "calculated" ? item.name : `${item.device_name} · ${item.name}`;
}

/** A reading as it counts now; `short`: why it does not. */
function now(itemId: string): { value: number | null; short: string | null } {
  const k = knownItems.known(itemId);
  if (!k.live) return { value: null, short: k.short };
  const value = numberOf(k.live.value);
  return { value, short: value === null ? "Not a number" : null };
}

function inputs(sources: readonly string[]): CalcInput[] {
  return sources.map((id) => ({ value: now(id).value, unit: knownItems.item(id)?.unit ?? null }));
}

/** Work it out. `heard`: one of its readings reported, so it reports too (also when the result is the same). */
function work(row: CalcRow, heard: boolean): void {
  const value = row.broken ? null : calculate(row.op, row.whenMissing, row.unit, inputs(row.sources)).value;
  const before = getLiveState(row.itemId);
  if (value === null) {
    if (before?.value !== null) devicePath.reportNoValue(row.itemId);
    return;
  }
  if (!heard && before?.value === value && before.quality === "good") return;
  devicePath.reportItem(row.itemId, value, { kind: row.kind, retained: false, history: { deviceSlug: row.deviceSlug, entityId: CALC_ITEM_SLUG } });
}

function workSoon(row: CalcRow): void {
  if (waiting.has(row.deviceId)) return;
  waiting.set(
    row.deviceId,
    setTimeout(() => {
      waiting.delete(row.deviceId);
      const latest = rows.find((r) => r.deviceId === row.deviceId);
      if (latest) work(latest, true);
    }, SETTLE_MS)
  );
}

/** Readings removed from Nexternel: the others carry on, and the owner hears when it can no longer be worked out. */
async function dropRemoved(list: CalcRow[]): Promise<void> {
  const there = await itemsThatExist([...new Set(list.flatMap((r) => r.sources))]);
  for (const row of list) {
    const gone = row.sources.filter((id) => !there.has(id));
    if (!gone.length || row.broken) continue;
    const works = calcCanWork(row.op, row.sources.map((id) => ({ gone: !there.has(id) })));
    const what = gone.map((id) => names.get(id) ?? "a reading").join(", ");
    row.sources = row.sources.filter((id) => there.has(id));
    row.broken = !works;
    await saveSourcesLeft(row.deviceId, row.sources, row.broken);
    void logActivity({ kind: "device", deviceId: row.deviceId, text: works ? `${row.name}: carries on without ${what} (removed)` : `${row.name} has no value any more: ${what} was removed` });
    if (!works && (await bellTopicOn("devices"))) {
      await addNotification({ source: "system", sourceName: "Nexternel", level: "warning", title: `${row.name} has no value any more`, body: `${what} was removed. Devices → ${row.name} → Change: choose its readings again, or remove it.` });
    }
  }
}

async function reload(): Promise<void> {
  await knownItems.load();
  const list = await listCalculated();
  await dropRemoved(list);
  rows = list;
  usedBy = new Map();
  for (const row of rows) {
    for (const id of row.sources) {
      usedBy.set(id, [...(usedBy.get(id) ?? []), row]);
      const item = knownItems.item(id);
      if (item) names.set(id, nameOf(item));
    }
  }
  for (const row of rows) work(row, false);
}

/** Check and complete what the window sent. `own`: the one being changed. */
function checked(body: unknown, own: CalcRow | null): CalcInputChecked {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 100) : "";
  if (!name) throw new CalcRefusedError("Name is missing");
  const sources = Array.isArray(b.sources) ? [...new Set(b.sources.filter((x): x is string => typeof x === "string"))] : [];
  if (sources.length < CALC_MIN_SOURCES) throw new CalcRefusedError(`Choose at least ${CALC_MIN_SOURCES} readings`);
  if (sources.length > CALC_MAX_SOURCES) throw new CalcRefusedError(`At most ${CALC_MAX_SOURCES} readings`);
  const items = sources.map((id) => knownItems.item(id));
  if (items.some((i) => !i)) throw new CalcRefusedError("One of these readings is no longer in Nexternel");
  const first = items[0]!;
  const kind = own?.kind ?? first.kind;
  if (!canCalculateWith(kind) || items.some((i) => i!.kind !== kind || i!.source_type !== "sensor")) throw new CalcRefusedError("Choose readings of one kind");
  const unit = own?.unit ?? first.unit;
  if (items.some((i) => unitFamily(i!.unit) !== unitFamily(unit))) throw new CalcRefusedError("These readings have units that do not go together");
  const op = b.op as CalcOp;
  if (!calcOpsFor(kind).includes(op)) throw new CalcRefusedError("Choose what to calculate");
  if (own && sources.some((id) => isMadeFrom(id, own.itemId, (x) => rows.find((r) => r.itemId === x)?.sources))) {
    throw new CalcRefusedError("A calculated reading cannot be made from itself");
  }
  return { name, roomId: typeof b.roomId === "string" && b.roomId ? b.roomId : null, kind, unit, op, whenMissing: b.whenMissing === "none" ? "none" : "others", sources };
}

/** The last 7 days, from its readings' history (past.ts). */
async function fillPast(row: CalcRow): Promise<void> {
  const key = await historyKeyForReading(row.itemId, { deviceSlug: row.deviceSlug, entityId: CALC_ITEM_SLUG });
  if (!key) return;
  // The step going on now is left to the live readings.
  const until = Math.floor(Date.now() / PAST_STEP_MS) * PAST_STEP_MS;
  const sources = await Promise.all(
    row.sources.map(async (id) => {
      const at = await resolveHistoryTarget(id);
      const item = knownItems.item(id);
      const points = at.ok ? (await querySensorHistory(at.target.deviceSlug, at.target.entityId, "7d", { exact: true })).points : [];
      const holdMs = item?.connection === "matter" || item?.connection === "zigbee" || item?.connection === "octopus" ? REPORTS_CHANGES_HOLD_MS : CONNECTIVITY_SENSOR_ACTIVE_MS;
      return { unit: item?.unit ?? null, points, holdMs };
    })
  );
  const values = pastValues(row.op, row.whenMissing, row.unit, sources, until);
  await writeSensorReadings({ deviceSlug: key.deviceSlug, entityId: key.entityId, readings: values.map((v) => ({ value: v.value, timestampMs: v.at })) });
}

export const calculatedReadings = {
  async start(logger: Pick<FastifyBaseLogger, "warn">): Promise<void> {
    if (started) return;
    started = true;
    log = logger;
    await knownItems.start(logger);
    await reload();
    subscribeLive(({ state }) => {
      for (const row of usedBy.get(state.capabilityId) ?? []) workSoon(row);
    });
    let due: ReturnType<typeof setTimeout> | null = null;
    subscribeChanges((e) => {
      if (!["devices", "capabilities", "plugins", "zherodius"].includes(e.topic)) return;
      due ??= setTimeout(() => {
        due = null;
        void reload().catch(warn("calculated readings not loaded"));
      }, 1_000);
    });
    // A device going offline or a value growing old says nothing by itself.
    setInterval(() => {
      for (const row of rows) work(row, false);
    }, CHECK_MS).unref?.();
  },
  reload: async (): Promise<void> => {
    if (started) await reload();
  },

  /** Every reading that can be calculated with, as it counts now. `madeFrom`: a calculated reading's own readings. */
  readings() {
    return knownItems
      .all()
      .filter((i) => i.source_type === "sensor" && canCalculateWith(i.kind))
      .sort((a, b) => CALC_KINDS.indexOf(a.kind as never) - CALC_KINDS.indexOf(b.kind as never) || a.device_name.localeCompare(b.device_name) || a.name.localeCompare(b.name))
      .map((i) => ({
        id: i.id,
        deviceId: i.device_id,
        deviceName: i.device_name,
        areaName: i.room_name,
        name: i.name,
        kind: i.kind,
        unit: i.unit,
        difference: i.difference,
        ...now(i.id),
        madeFrom: rows.find((r) => r.itemId === i.id)?.sources ?? null,
      }));
  },

  /** Add one; its past is filled in from its readings' history. Gives the new device's id. */
  async add(body: unknown, sync: (changed: string[]) => Promise<void>, who: string | null): Promise<string> {
    await knownItems.load();
    const input = checked(body, null);
    const id = await insertCalculated(input);
    await sync([id]);
    await reload();
    const row = rows.find((r) => r.deviceId === id);
    if (row) void fillPast(row).catch(warn("the past of a calculated reading not filled in"));
    void logActivity({ kind: "device", deviceId: id, text: `${input.name} added (calculated reading, ${CALC_OP_WORDS[input.op].toLowerCase()} of ${input.sources.length})`, who });
    return id;
  },

  /** Change one. Its kind and unit stay, so panels, limits and charts keep their meaning. */
  async change(deviceId: string, body: unknown, sync: (changed: string[]) => Promise<void>, who: string | null): Promise<boolean> {
    await reload();
    const row = rows.find((r) => r.deviceId === deviceId);
    if (!row) return false;
    const input = checked(body, row);
    await updateCalculated(deviceId, input);
    await sync([deviceId]);
    await reload();
    void logActivity({ kind: "device", deviceId, text: `${input.name} changed (calculated reading)`, who });
    return true;
  },
};
