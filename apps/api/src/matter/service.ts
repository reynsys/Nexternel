/**
 * Matter devices as they run in this server: the Matter Server's line (client.ts) joined to the shared device
 * path, and the steps of Devices → Add device → Matter device.
 *
 * The Matter Server runs only in homes with a Matter device: it is started when the add window connects the
 * first one, and stopped again when none is left.
 */
import { logActivity } from "../activity/activity.js";
import { kindFromSensorType } from "../capabilities/kinds.js";
import type { CapabilityRow } from "../capabilities/store.js";
import type { ControlState } from "../devices/controls.js";
import type { ItemSender } from "../devices/device-path.js";
import { devicePath } from "../devices/device-path-store.js";
import { itemsOf, syncPlannedItems, type ItemMap } from "../devices/item-plan.js";
import { readBoardWifiForMatter } from "../esphome/board-wifi.js";
import { publishChange, subscribeChanges } from "../live/changes.js";
import { serviceExists, startService, stopService } from "../system/optional-services.js";
import { createMatterClient, MatterError, type MatterNode } from "./client.js";
import { aboutDevice, askControl, askSwitch, cleanSetupCode, planMatterItems, readMatterItem, slugsOfAttribute, type MatterAsk, type MatterItem } from "./items.js";
import { forgetUnfinished, listMatterDevices, listUnfinished, MATTER_SOCKET, noteUnfinished, saveMatterDevice, saveMatterVersion, type MatterAbout, type MatterDevice } from "./store.js";

/** Without the Matter Server for this long, its devices count as offline. */
const GONE_MS = 30_000;
/** A device reports only what changes, so what it last said is written again this often while it answers (history, last seen). */
const STILL_SO_MS = 5 * 60_000;
/** The server without any device is stopped this long after the add window was last used. */
const UNUSED_MS = 20 * 60_000;
/** Looking for a new device. */
const LOOK_S = 120;

type Known = MatterDevice & { items: ItemMap; online: boolean | null };
const nodes = new Map<number, MatterNode>();
const devices = new Map<number, Known>();
let goneTimer: ReturnType<typeof setTimeout> | null = null;
let timersStarted = false;
let lastUsed = 0;

export type FoundItem = { slug: string; name: string; kind: string; unit: string | null; value: unknown };
export type ConnectState =
  | { step: "idle" }
  | { step: "preparing" | "connecting" }
  | { step: "failed"; message: string }
  | { step: "found"; about: MatterAbout; items: FoundItem[] };

/** The add window's device (one at a time). */
let connecting: { state: ConnectState; nodeId: number | null; dropped: boolean; plan: MatterItem[] } | null = null;

const client = createMatterClient({
  socketPath: MATTER_SOCKET,
  onOpen(list) {
    if (goneTimer) clearTimeout(goneTimer);
    goneTimer = null;
    nodes.clear();
    for (const n of list) nodes.set(n.nodeId, n);
    for (const d of devices.values()) void heardNode(d);
  },
  onClose() {
    goneTimer ??= setTimeout(() => {
      goneTimer = null;
      for (const d of devices.values()) setOnline(d, false);
    }, GONE_MS);
  },
  onNode(node) {
    nodes.set(node.nodeId, node);
    const d = devices.get(node.nodeId);
    if (d) void heardNode(d);
  },
  onNodeGone(nodeId) {
    nodes.delete(nodeId);
    const d = devices.get(nodeId);
    if (d) setOnline(d, false);
  },
  onAttribute(nodeId, path, value) {
    const node = nodes.get(nodeId);
    if (!node) return;
    node.attributes[path] = value;
    const d = devices.get(nodeId);
    if (!d) return;
    report(d, node, slugsOfAttribute(path, d.items.keys()));
  },
});

function setOnline(d: Known, online: boolean) {
  if (d.online === online) return;
  d.online = online;
  if (online) devicePath.deviceOnline([d.deviceId]);
  else devicePath.deviceOffline([d.deviceId]);
}

function report(d: Known, node: MatterNode, slugs: Iterable<string>) {
  for (const slug of slugs) {
    const item = d.items.get(slug);
    const now = item && readMatterItem(node.attributes, slug);
    if (!now) continue;
    if (now.control) devicePath.reportControl(item.itemId, now.value);
    else devicePath.reportItem(item.itemId, now.value, { kind: item.kind, retained: false, history: item.kind === "switch" ? null : { deviceSlug: d.slug, entityId: slug } });
  }
}

/** A device's whole state arrived: its items follow what it is made of (a bridge can gain or lose devices). */
async function heardNode(d: Known): Promise<void> {
  const node = nodes.get(d.nodeId);
  if (!node?.available) return setOnline(d, false);
  const about = aboutDevice(node.attributes);
  if (about.version) saveMatterVersion(d.deviceId, about.version);
  const plan = planMatterItems(node.attributes, d.name).filter((i) => !d.leftOut.includes(i.slug));
  // A device that says nothing about itself yet is not a device without items.
  if (plan.length && (plan.length !== d.items.size || plan.some((i) => !d.items.has(i.slug)))) {
    try {
      d.items = await syncPlannedItems(d.deviceId, plan, { keepNames: true });
      publishChange("devices");
    } catch {
      /* tried again with its next report */
    }
  }
  setOnline(d, true);
  report(d, node, d.items.keys());
}

async function loadDevices(): Promise<void> {
  const list = await listMatterDevices();
  const here = new Set(list.map((d) => d.nodeId));
  for (const id of devices.keys()) if (!here.has(id)) devices.delete(id);
  for (const d of list) devices.set(d.nodeId, { ...d, items: await itemsOf(d.deviceId), online: devices.get(d.nodeId)?.online ?? null });
}

/** Wait until the Matter Server answers; starts it first when this home has not used it (it is downloaded once). */
async function bringUp(): Promise<void> {
  if (client.isOpen()) return;
  if (!(await serviceExists("matter"))) await startService("matter", { wait: true });
  client.start();
  const until = Date.now() + 120_000;
  while (!client.isOpen()) {
    if (Date.now() > until) throw new Error("The Matter service did not start");
    await new Promise((r) => setTimeout(r, 500));
  }
}

/** On a start of Nexternel, and after a restore. */
export async function startMatter(): Promise<void> {
  await loadDevices();
  if (!timersStarted) {
    timersStarted = true;
    setInterval(() => {
      for (const d of devices.values()) {
        const node = nodes.get(d.nodeId);
        if (client.isOpen() && node?.available) report(d, node, [...d.items].filter(([, i]) => i.kind !== "switch").map(([slug]) => slug));
      }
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
  const unfinished = await listUnfinished();
  if (!devices.size && !unfinished.length) {
    if (await serviceExists("matter")) client.start();
    return;
  }
  await bringUp();
  for (const nodeId of unfinished) if (connecting?.nodeId !== nodeId) await letGo(nodeId);
}

/** Stop talking to the Matter Server (before its files are replaced by a backup's). */
export function pauseMatter(): void {
  client.stop();
  nodes.clear();
}

async function stopUnused(): Promise<void> {
  if (devices.size || connecting || Date.now() - lastUsed < UNUSED_MS || !(await serviceExists("matter"))) return;
  if ((await listMatterDevices()).length || (await listUnfinished()).length) return;
  client.stop();
  await stopService("matter");
}

/** The device forgets Nexternel (when it answers), and the Matter Server forgets the device. */
async function letGo(nodeId: number): Promise<boolean> {
  const answered = nodes.get(nodeId)?.available === true;
  await client.ask("remove_node", { node_id: nodeId }, 60_000);
  nodes.delete(nodeId);
  await forgetUnfinished(nodeId);
  return answered;
}

// ─── Add device ──────────────────────────────────────────────────────────────

export class MatterRefusedError extends Error {}

function whyNot(err: unknown, bluetooth: boolean): string {
  if (!(err instanceof MatterError)) return err instanceof Error && err.message === "The Matter service did not start" ? `${err.message}.` : "The Matter service could not be started. The first time, it needs the internet to download it.";
  switch (err.reason) {
    case "not-discovered":
      return bluetooth
        ? "Device not found. It must be on, ready to be set up, and near the Nexternel computer."
        : "Device not found on the network. The Nexternel computer has no Bluetooth: add the device in another app first, then share it and type the new code here.";
    case "passcode-mismatch":
      return "Wrong setup code.";
    case "invalid-payload":
      return "This is not a Matter setup code.";
    case "attestation-rejected":
      return "The device's Matter certificate was not accepted.";
    case "timeout":
      return "The device stopped answering. Try again.";
    default:
      return `The device could not be added: ${err.message}`;
  }
}

/** Step 1: connect the device with its setup code. Answers at once; connectState() says how it goes. */
export function connectDevice(rawCode: unknown, name: string): void {
  const code = cleanSetupCode(rawCode);
  if (!code) throw new MatterRefusedError("The setup code has 11 digits, or starts with MT:");
  if (connecting && (connecting.state.step === "preparing" || connecting.state.step === "connecting")) throw new MatterRefusedError("Another Matter device is being added. Wait until it is done.");
  dropConnecting();
  lastUsed = Date.now();
  const job: NonNullable<typeof connecting> = { state: { step: "preparing" }, nodeId: null, dropped: false, plan: [] };
  connecting = job;
  void (async () => {
    let bluetooth = false;
    try {
      await bringUp();
      bluetooth = client.info().bluetooth;
      job.state = { step: "connecting" };
      const wifi = readBoardWifiForMatter();
      if (wifi) await client.ask("set_wifi_credentials", { ssid: wifi.ssid, credentials: wifi.password });
      const raw = await client.ask<{ node_id: number; available: boolean; attributes: Record<string, unknown> }>(
        "commission_with_code",
        { code, network_only: !bluetooth, discovery_timeout_s: LOOK_S },
        (LOOK_S + 180) * 1000
      );
      const nodeId = Number(raw.node_id);
      job.nodeId = nodeId;
      await noteUnfinished(nodeId);
      nodes.set(nodeId, { nodeId, available: raw.available, attributes: raw.attributes });
      if (job.dropped) {
        await letGo(nodeId);
        return;
      }
      const a = raw.attributes;
      job.plan = planMatterItems(a, name);
      const about = aboutDevice(a);
      job.state = {
        step: "found",
        about: { maker: about.maker, model: about.model, serial: about.serial, version: about.version, network: about.network },
        items: job.plan.map((i) => ({
          slug: i.slug,
          name: i.name,
          kind: i.kind === "relay" ? "switch" : i.kind === "control" ? i.controlType : kindFromSensorType(i.sensorType),
          unit: i.kind === "sensor" ? i.unit || null : null,
          value: readMatterItem(a, i.slug)?.value ?? null,
        })),
      };
    } catch (err) {
      console.error("Matter device not connected:", err);
      job.state = { step: "failed", message: whyNot(err, bluetooth) };
    } finally {
      lastUsed = Date.now();
    }
  })();
}

export function connectState(): ConnectState {
  return connecting?.state ?? { step: "idle" };
}

/** The add window was closed, or starts again: a device connected but not added is let go. */
export function dropConnecting(): void {
  const job = connecting;
  connecting = null;
  if (!job) return;
  job.dropped = true;
  if (job.nodeId !== null) void letGo(job.nodeId).catch(() => undefined);
}

/** Step 2: the connected device becomes a Nexternel device with the items chosen. */
export async function addConnectedDevice(o: { name: string; roomId: string | null; items: { slug: string; name: string }[] }): Promise<string> {
  const job = connecting;
  if (!job || job.nodeId === null || job.state.step !== "found") throw new MatterRefusedError("The device is no longer connected. Connect it again.");
  const chosen = new Map(o.items.map((i) => [i.slug, i.name.trim().slice(0, 100)]));
  const plan = job.plan.filter((i) => chosen.has(i.slug)).map((i) => ({ ...i, name: chosen.get(i.slug) || i.name }));
  if (!plan.length) throw new MatterRefusedError("Choose at least one reading or switch");
  const nodeId = job.nodeId;
  const leftOut = job.plan.filter((i) => !chosen.has(i.slug)).map((i) => i.slug);
  const addresses = await client.ask<string[]>("get_node_ip_addresses", { node_id: nodeId }).catch(() => []);
  const address = (Array.isArray(addresses) ? addresses : []).find((x) => /^\d{1,3}(\.\d{1,3}){3}$/.test(x)) ?? null;
  const saved = await saveMatterDevice({ nodeId, name: o.name, roomId: o.roomId, about: job.state.about, leftOut, address });
  connecting = null;
  const d: Known = { ...saved, items: await syncPlannedItems(saved.deviceId, plan, { keepNames: true }), online: null };
  devices.set(nodeId, d);
  await heardNode(d);
  publishChange("devices");
  lastUsed = Date.now();
  return saved.deviceId;
}

/** The owner removes a Matter device. */
export async function removeMatterDevice(deviceId: string): Promise<void> {
  const d = [...devices.values()].find((x) => x.deviceId === deviceId) ?? (await listMatterDevices()).find((x) => x.deviceId === deviceId);
  if (!d) return;
  devices.delete(d.nodeId);
  let told = false;
  try {
    told = await letGo(d.nodeId);
  } catch {
    // The Matter Server is not there now: it lets go of the device when it is back.
    await noteUnfinished(d.nodeId).catch(() => undefined);
  }
  if (!told) await logActivity({ kind: "device", deviceId, text: `${d.name} was removed, but it did not answer: reset it before it is added again` }).catch(() => undefined);
}

// ─── Presses and changes ─────────────────────────────────────────────────────

function deviceOfItem(item: CapabilityRow): { d: Known; slug: string } | null {
  for (const d of devices.values()) {
    if (d.deviceId !== item.device_id) continue;
    for (const [slug, i] of d.items) if (i.itemId === item.id) return { d, slug };
  }
  return null;
}

async function askAll(nodeId: number, name: string, asks: MatterAsk[]): Promise<void> {
  if (!asks.length) throw new Error(`${name} cannot do that`);
  for (const a of asks) {
    try {
      if (a.do === "command") await client.ask("device_command", { node_id: nodeId, endpoint_id: a.endpoint, cluster_id: a.cluster, command_name: a.command, payload: a.payload });
      else {
        const r = await client.ask<{ Status: number }[]>("write_attribute", { node_id: nodeId, attribute_path: a.path, value: a.value });
        const bad = r?.find((x) => x.Status !== 0);
        if (bad) throw new Error(`${name} did not accept this (${bad.Status})`);
      }
    } catch (err) {
      if (err instanceof MatterError) throw new Error(err.code === null ? `No answer from ${name}` : `${name} did not accept this: ${err.message}`);
      throw err;
    }
  }
}

export const matterSender: ItemSender = {
  unavailable(item) {
    if (!client.isOpen()) return "The Matter service is not running";
    const at = deviceOfItem(item);
    if (!at) return "This device is not connected";
    return nodes.get(at.d.nodeId)?.available ? null : `${at.d.name} is offline`;
  },
  async send(item, on) {
    const at = deviceOfItem(item);
    if (at) await askAll(at.d.nodeId, at.d.name, askSwitch(at.slug, on));
  },
  async sendControl(item, change: ControlState) {
    const at = deviceOfItem(item);
    if (at) await askAll(at.d.nodeId, at.d.name, askControl(at.slug, change, nodes.get(at.d.nodeId)?.attributes ?? {}));
  },
};

export const matterHasBluetooth = (): boolean | null => (client.isOpen() ? client.info().bluetooth : null);
