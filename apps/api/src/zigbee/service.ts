/**
 * Zigbee devices as they run in this server: the line to Zigbee2MQTT (client.ts) joined to the shared device path,
 * and the steps of Devices → Add device → Zigbee device.
 *
 * Zigbee2MQTT runs only in homes with a Zigbee device: it is started when the add window looks for the first one,
 * and stopped again when none is left. New devices can join only while the add window is looking.
 */
import { logActivity } from "../activity/activity.js";
import { kindFromSensorType } from "../capabilities/kinds.js";
import type { CapabilityRow } from "../capabilities/store.js";
import type { ControlState } from "../devices/controls.js";
import type { ItemSender } from "../devices/device-path.js";
import { devicePath } from "../devices/device-path-store.js";
import { itemsOf, syncPlannedItems, type ItemMap } from "../devices/item-plan.js";
import { publishChange, subscribeChanges } from "../live/changes.js";
import { publishPress } from "../live/presses.js";
import { removeServiceContainer, serviceExists, startService, stopService } from "../system/optional-services.js";
import { createZigbeeClient, type JoinEvent, type ZigbeeNode } from "./client.js";
import { planZigbeeItems, saysWhatWasSent, type Values, type ZigbeeItem } from "./items.js";
import { sticksHere, type Stick } from "./sticks.js";
import { forgetUnfinished, listUnfinished, listZigbeeDevices, noteUnfinished, readStick, saveStick, saveZigbeeDevice, writeStartSettings, type ZigbeeAbout, type ZigbeeDevice } from "./store.js";

/** Without Zigbee2MQTT for this long, its devices count as offline. */
const GONE_MS = 30_000;
/** A device reports only what changes, so what it last said is written again this often while it answers (history, last seen). */
const STILL_SO_MS = 5 * 60_000;
/** The service without any device is stopped this long after the add window was last used. */
const UNUSED_MS = 20 * 60_000;
/** How long new devices can join. */
const LOOK_S = 180;
/** A device that joined says what it is within this time. */
const INTRODUCE_MS = 120_000;
/** Blinds on their way: they count as going where they were sent for this long. */
const MOVING_MS = 90_000;

type Known = ZigbeeDevice & { items: ItemMap; plan: Map<string, ZigbeeItem>; online: boolean | null };
const nodes = new Map<string, ZigbeeNode>();
const values = new Map<string, Values>();
const available = new Map<string, boolean>();
const devices = new Map<string, Known>();
/** The last change sent to each control ("ieee slug"), to read the device's answer in the owner's own numbers. */
const asked = new Map<string, { sent: Values; change: ControlState; until: number }>();
let goneTimer: ReturnType<typeof setTimeout> | null = null;
let timersStarted = false;
/** Zigbee2MQTT has said which devices it has. */
let listed = false;
let lastUsed = 0;

export type FoundItem = { slug: string; name: string; kind: string; unit: string | null; value: unknown };
export type ConnectState =
  | { step: "idle" | "preparing" | "looking" | "connecting" }
  | { step: "failed"; message: string }
  | { step: "found"; about: ZigbeeAbout; items: FoundItem[] };

type Job = { state: ConnectState; name: string; ieee: string | null; dropped: boolean; plan: ZigbeeItem[]; heard(e: JoinEvent): void };
/** The add window's device (one at a time). */
let connecting: Job | null = null;

const client = createZigbeeClient({
  onBridge(online) {
    if (online) {
      if (goneTimer) clearTimeout(goneTimer);
      goneTimer = null;
      // A device that sleeps can be silent for hours: what it last said counts again at once.
      for (const d of devices.values()) report(d);
      return;
    }
    goneTimer ??= setTimeout(() => {
      goneTimer = null;
      for (const d of devices.values()) setOnline(d, false);
    }, GONE_MS);
  },
  onNodes(list) {
    listed = true;
    nodes.clear();
    for (const n of list) nodes.set(n.ieee, n);
    for (const d of devices.values()) void followNode(d);
  },
  onValues(ieee, now, kept) {
    values.set(ieee, { ...values.get(ieee), ...now });
    if (!kept) available.set(ieee, true);
    const d = devices.get(ieee);
    if (!d) return;
    report(d, new Set(Object.keys(now)));
    // A press kept from before (replayed on connecting) is not a press.
    if (!kept) reportPresses(d, now);
  },
  onAvailable(ieee, online) {
    available.set(ieee, online);
    const d = devices.get(ieee);
    if (d) report(d);
  },
  onJoin: (e) => connecting?.heard(e),
});

function setOnline(d: Known, online: boolean) {
  if (d.online === online) return;
  d.online = online;
  if (online) devicePath.deviceOnline([d.deviceId]);
  else devicePath.deviceOffline([d.deviceId]);
}

/** A control's value; where the device's own steps say what was asked for, in the numbers it was asked in. */
function controlNow(d: Known, item: ZigbeeItem, v: Values): unknown {
  const now = item.read(v);
  const key = `${d.ieee} ${item.slug}`, a = asked.get(key);
  if (!a || now === undefined) return now;
  if (saysWhatWasSent(v, a.sent)) return { ...(now as ControlState), ...a.change };
  if (item.kind === "control" && item.controlType === "cover" && Date.now() < a.until) return a.change;
  if (Date.now() > a.until) asked.delete(key);
  return now;
}

/** Hand the device's values to the device path. `changed`: only items made of these properties. */
function report(d: Known, changed?: Set<string>, but?: (kind: string) => boolean) {
  const up = client.isOnline() && available.get(d.ieee) === true;
  if (client.isOnline() && available.get(d.ieee) === false) setOnline(d, false);
  if (!up) return;
  setOnline(d, true);
  const v = values.get(d.ieee) ?? {};
  for (const [slug, at] of d.items) {
    const item = d.plan.get(slug);
    // A press is told once, when it comes (reportPresses).
    if (!item || presses(item) || (changed && !item.uses.some((p) => changed.has(p))) || but?.(at.kind)) continue;
    const now = item.kind === "control" ? controlNow(d, item, v) : item.read(v);
    if (now === undefined) continue;
    if (item.kind === "control") devicePath.reportControl(at.itemId, now);
    else devicePath.reportItem(at.itemId, now, { kind: at.kind, retained: false, history: at.kind === "switch" ? null : { deviceSlug: d.slug, entityId: slug } });
  }
}

const presses = (i: ZigbeeItem | undefined) => i?.kind === "sensor" && i.presses !== undefined;

/** Remote buttons: each message with a press is one press. */
function reportPresses(d: Known, now: Values) {
  for (const [slug, at] of d.items) {
    const item = d.plan.get(slug);
    const press = presses(item) ? item!.read(now) : undefined;
    if (typeof press !== "string") continue;
    devicePath.reportItem(at.itemId, press, { kind: at.kind, retained: false, history: null });
    publishPress(at.itemId, press);
  }
}

/** What the device is made of can change with a new Nexternel version or new device firmware: its items follow. */
async function followNode(d: Known): Promise<void> {
  const node = nodes.get(d.ieee);
  if (!node) return;
  const plan = planZigbeeItems(node.exposes, d.name).filter((i) => !d.leftOut.includes(i.slug));
  // A device that says nothing about itself yet is not a device without items.
  if (!plan.length) return;
  const first = !d.plan.size;
  d.plan = new Map(plan.map((i) => [i.slug, i]));
  // A remote's list of buttons is kept with its item, so it is written again on each start.
  if ((first && plan.some(presses)) || plan.length !== d.items.size || plan.some((i) => !d.items.has(i.slug))) {
    try {
      d.items = await syncPlannedItems(d.deviceId, plan, { keepNames: true });
      publishChange("devices");
    } catch {
      /* tried again with its next list */
    }
  }
  if (first) report(d);
}

async function loadDevices(): Promise<void> {
  const list = await listZigbeeDevices();
  const here = new Set(list.map((d) => d.ieee));
  for (const id of devices.keys()) if (!here.has(id)) devices.delete(id);
  for (const d of list) {
    const items = await itemsOf(d.deviceId), before = devices.get(d.ieee);
    devices.set(d.ieee, { ...d, items, plan: before?.plan ?? new Map(), online: before?.online ?? null });
    await followNode(devices.get(d.ieee)!);
  }
}

async function until(ready: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 300));
  }
  return true;
}

/** Zigbee2MQTT runs with this home's stick; it is downloaded the first time. Does not wait for the stick. */
async function bringUp(stick: Stick): Promise<void> {
  const changed = writeStartSettings(stick);
  const there = await serviceExists("zigbee");
  if (there && changed) await removeServiceContainer("zigbee");
  if (!there || changed) await startService("zigbee", { wait: true });
  client.start();
}

/** On a start of Nexternel, and after a restore. */
export async function startZigbee(): Promise<void> {
  await loadDevices();
  if (!timersStarted) {
    timersStarted = true;
    setInterval(() => {
      for (const d of devices.values()) report(d, undefined, (kind) => kind === "switch");
    }, STILL_SO_MS).unref();
    setInterval(() => void stopUnused().catch(() => undefined), 5 * 60_000).unref();
    // Names, items and replaced devices can change anywhere in Nexternel.
    let soon: ReturnType<typeof setTimeout> | null = null;
    subscribeChanges((e) => {
      if (!devices.size || soon || !["devices", "capabilities"].includes(e.topic)) return;
      soon = setTimeout(() => {
        soon = null;
        void loadDevices().catch(() => undefined);
      }, 500);
    });
  }
  const stick = await readStick();
  const unfinished = await listUnfinished();
  if (!stick || (!devices.size && !unfinished.length)) {
    if (await serviceExists("zigbee")) client.start();
    return;
  }
  await bringUp(stick);
  // Without the stick there is no answer: the devices are then offline, and say so.
  if (!client.isOnline()) goneTimer ??= setTimeout(() => {
    goneTimer = null;
    if (!client.isOnline()) for (const d of devices.values()) setOnline(d, false);
  }, GONE_MS);
  if (unfinished.length && (await until(() => client.isOnline() && listed, 120_000))) for (const ieee of unfinished) if (connecting?.ieee !== ieee) await letGo(ieee);
}

/** Stop talking to Zigbee2MQTT (before its files are replaced by a backup's). */
export function pauseZigbee(): void {
  client.stop();
  listed = false;
  nodes.clear();
  values.clear();
  available.clear();
}

async function stopUnused(): Promise<void> {
  if (devices.size || connecting || Date.now() - lastUsed < UNUSED_MS || !(await serviceExists("zigbee"))) return;
  if ((await listZigbeeDevices()).length || (await listUnfinished()).length) return;
  client.stop();
  await stopService("zigbee");
}

/** The device is told to leave the network. False: it did not answer (it sleeps or is away), and was only forgotten here. */
async function letGo(ieee: string): Promise<boolean> {
  let told = true;
  if (nodes.has(ieee)) {
    try {
      await client.ask("device/remove", { id: ieee });
    } catch {
      told = false;
      await client.ask("device/remove", { id: ieee, force: true });
    }
  }
  nodes.delete(ieee);
  values.delete(ieee);
  available.delete(ieee);
  await forgetUnfinished(ieee);
  return told;
}

// ─── Add device ──────────────────────────────────────────────────────────────

export class ZigbeeRefusedError extends Error {}
/** Why adding stopped, in words for the owner. */
class StoppedError extends Error {}

/** The sticks the add window can use: those plugged in, and the one this home uses. */
export async function stickState(): Promise<{ sticks: { id: string; name: string }[]; using: string | null; locked: boolean }> {
  const here = sticksHere().map((s) => ({ id: s.id, name: s.name }));
  return { sticks: here, using: (await readStick())?.id ?? null, locked: devices.size > 0 };
}

async function chooseStick(wanted: unknown): Promise<Stick> {
  const here = sticksHere();
  if (!here.length) throw new ZigbeeRefusedError("No Zigbee stick found. Plug it into the Nexternel server.");
  const mine = await readStick();
  const stick = here.find((s) => s.id === wanted) ?? here.find((s) => s.id === mine?.id) ?? (here.length === 1 ? here[0] : undefined);
  if (!stick) throw new ZigbeeRefusedError("Choose the Zigbee stick");
  // The devices belong to the network on their stick: another one would not know them.
  if (devices.size && mine && mine.id !== stick.id) throw new ZigbeeRefusedError(`Your Zigbee devices use another stick: ${mine.name}. Plug it in.`);
  return stick;
}

const allowJoining = (seconds: number) => client.ask("permit_join", { time: seconds });

/** Step 1: look for a new device. Answers at once; connectState() says how it goes. */
export async function connectDevice(name: string, stickId: unknown): Promise<void> {
  if (connecting && ["preparing", "looking", "connecting"].includes(connecting.state.step)) throw new ZigbeeRefusedError("Another Zigbee device is being added. Wait until it is done.");
  const stick = await chooseStick(stickId);
  dropConnecting();
  lastUsed = Date.now();
  let introduced: "successful" | "failed" | null = null;
  const job: Job = {
    state: { step: "preparing" }, name, ieee: null, dropped: false, plan: [],
    heard(e) {
      // The first new device; one that is already in Nexternel only came back.
      if (!job.ieee && (e.type === "joined" || e.type === "started") && !devices.has(e.ieee)) job.ieee = e.ieee;
      if (e.ieee === job.ieee && (e.type === "successful" || e.type === "failed")) introduced = e.type;
    },
  };
  connecting = job;
  void (async () => {
    try {
      await saveStick(stick);
      await bringUp(stick);
      if (!(await until(() => client.isOnline() || job.dropped, 120_000))) throw new StoppedError("The Zigbee stick does not answer. Unplug it, plug it in again and try once more.");
      if (job.dropped) return;
      await allowJoining(LOOK_S);
      job.state = { step: "looking" };
      const joined = await until(() => job.ieee !== null || job.dropped || !client.isOnline(), LOOK_S * 1000);
      if (job.dropped && !job.ieee) return;
      if (!job.ieee) throw new StoppedError(joined ? "The Zigbee stick stopped answering." : "No new device found. Put it in pairing mode, near the Zigbee stick, and try again.");
      const ieee = job.ieee;
      await noteUnfinished(ieee);
      if (!job.dropped) job.state = { step: "connecting" };
      const known = () => nodes.get(ieee)?.ready === true;
      await until(() => introduced !== null || known() || job.dropped, INTRODUCE_MS);
      if (job.dropped) return void (await letGo(ieee));
      if (introduced !== "failed") await until(known, 5_000);
      const node = nodes.get(ieee);
      if (!node?.ready) {
        await letGo(ieee).catch(() => undefined);
        job.ieee = null;
        throw new StoppedError("The device stopped answering while it was connecting. Put it in pairing mode again and try once more.");
      }
      job.plan = planZigbeeItems(node.exposes, name);
      const ask = job.plan.flatMap((i) => i.uses);
      const readable = new Set(node.exposes.flatMap((e) => [e, ...(e.features ?? [])]).filter((e) => ((e.access ?? 0) & 4) === 4 && e.property).map((e) => e.property!));
      const first = ask.filter((p) => readable.has(p));
      if (first.length) client.get(ieee, first);
      job.state = { step: "found", about: aboutOf(node), items: [] };
    } catch (err) {
      if (!(err instanceof StoppedError)) console.error("Zigbee device not connected:", err);
      job.state = { step: "failed", message: err instanceof StoppedError ? err.message : "Zigbee could not be started. The first time, it needs the internet to download it." };
    } finally {
      if (client.isOnline()) await allowJoining(0).catch(() => undefined);
      lastUsed = Date.now();
    }
  })();
}

const aboutOf = (n: ZigbeeNode): ZigbeeAbout => ({ maker: n.maker, model: n.model, description: n.description, version: n.version, battery: n.battery });

export function connectState(): ConnectState {
  const job = connecting;
  if (!job) return { step: "idle" };
  if (job.state.step !== "found" || !job.ieee) return job.state;
  // Its first values can arrive a little after it is known.
  const v = values.get(job.ieee) ?? {};
  return {
    ...job.state,
    items: job.plan.map((i) => ({
      slug: i.slug,
      name: i.name,
      kind: i.kind === "relay" ? "switch" : i.kind === "control" ? i.controlType : kindFromSensorType(i.sensorType),
      unit: i.kind === "sensor" ? i.unit || null : null,
      value: i.read(v) ?? null,
    })),
  };
}

/** The add window was closed, or starts again: a device that joined but was not added is let go. */
export function dropConnecting(): void {
  const job = connecting;
  connecting = null;
  if (!job) return;
  const settled = job.state.step === "found" || job.state.step === "failed";
  job.dropped = true;
  // Still busy: its own steps see `dropped` and let the device go.
  if (settled && job.ieee) void letGo(job.ieee).catch(() => undefined);
}

/** Step 2: the joined device becomes a Nexternel device with the items chosen. */
export async function addConnectedDevice(o: { name: string; roomId: string | null; items: { slug: string; name: string }[] }): Promise<string> {
  const job = connecting;
  if (!job || !job.ieee || job.state.step !== "found") throw new ZigbeeRefusedError("The device is no longer connected. Connect it again.");
  const chosen = new Map(o.items.map((i) => [i.slug, i.name.trim().slice(0, 100)]));
  const plan = job.plan.filter((i) => chosen.has(i.slug)).map((i) => ({ ...i, name: chosen.get(i.slug) || i.name }));
  if (!plan.length) throw new ZigbeeRefusedError("Choose at least one reading or switch");
  const leftOut = job.plan.filter((i) => !chosen.has(i.slug)).map((i) => i.slug);
  const saved = await saveZigbeeDevice({ ieee: job.ieee, name: o.name, roomId: o.roomId, about: job.state.about, leftOut });
  connecting = null;
  const d: Known = { ...saved, items: await syncPlannedItems(saved.deviceId, plan, { keepNames: true }), plan: new Map(plan.map((i) => [i.slug, i])), online: null };
  devices.set(saved.ieee, d);
  report(d);
  publishChange("devices");
  lastUsed = Date.now();
  return saved.deviceId;
}

/** The owner removes a Zigbee device. */
export async function removeZigbeeDevice(deviceId: string): Promise<void> {
  const d = [...devices.values()].find((x) => x.deviceId === deviceId) ?? (await listZigbeeDevices()).find((x) => x.deviceId === deviceId);
  if (!d) return;
  devices.delete(d.ieee);
  lastUsed = Date.now();
  let told = false;
  try {
    told = await letGo(d.ieee);
  } catch {
    // Zigbee2MQTT is not there now: it lets go of the device when it is back.
    await noteUnfinished(d.ieee).catch(() => undefined);
  }
  if (!told) await logActivity({ kind: "device", deviceId, text: `${d.name} was removed, but it did not answer: reset it before it is added again` }).catch(() => undefined);
}

// ─── Presses and changes ─────────────────────────────────────────────────────

function itemAt(item: CapabilityRow): { d: Known; plan: ZigbeeItem } | null {
  for (const d of devices.values()) {
    if (d.deviceId !== item.device_id) continue;
    for (const [slug, i] of d.items) if (i.itemId === item.id) { const plan = d.plan.get(slug); return plan ? { d, plan } : null; }
  }
  return null;
}

function change(item: CapabilityRow, wanted: ControlState): void {
  const at = itemAt(item);
  if (!at) throw new Error("This device is not connected");
  const sent = at.plan.ask?.(wanted, values.get(at.d.ieee) ?? {});
  if (!sent) throw new Error(`${at.d.name} cannot do that`);
  if (at.plan.kind === "control") asked.set(`${at.d.ieee} ${at.plan.slug}`, { sent, change: wanted, until: Date.now() + MOVING_MS });
  client.set(at.d.ieee, sent);
  // Blinds that stopped somewhere else: where they really are.
  if (at.plan.kind === "control" && at.plan.controlType === "cover") setTimeout(() => devices.get(at.d.ieee) === at.d && report(at.d, new Set(at.plan.uses)), MOVING_MS + 1_000).unref();
}

export const zigbeeSender: ItemSender = {
  unavailable(item) {
    if (!client.isOnline()) return sticksHere().length ? "The Zigbee service is not running" : "The Zigbee stick is not plugged in";
    const at = itemAt(item);
    if (!at) return "This device is not connected";
    return available.get(at.d.ieee) === false ? `${at.d.name} is offline` : null;
  },
  async send(item, on) {
    change(item, { on });
  },
  async sendControl(item, wanted) {
    change(item, wanted);
  },
};
