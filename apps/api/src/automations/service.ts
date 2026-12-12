/**
 * The automation engine (engine.ts) wired to this server: live values, the device path, the Activity
 * log, the bell and the clock. Everything else uses `automations` from here.
 */
import { actionText, automationItemLabel, stateText, type AutomationAction, type AutomationItem, type AutomationNotify } from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { logActivity, switchedBy } from "../activity/activity.js";
import { listCapabilities, type CapabilityRow } from "../capabilities/store.js";
import { getPool } from "../db.js";
import { deriveDeviceConnectivityState, type Availability } from "../devices/connectivity.js";
import type { ControlState } from "../devices/controls.js";
import { reportConfirms } from "../devices/controls.js";
import { NotConfirmedError } from "../devices/device-path.js";
import { devicePath } from "../devices/device-path-store.js";
import { publishChange, subscribeChanges } from "../live/changes.js";
import { getCameraPlay } from "../cameras/service.js";
import { go2rtcFrame } from "../cameras/go2rtc.js";
import { addNotification } from "../notifications/service.js";
import { sendToPhones } from "../phones/service.js";
import { bellTopicOn } from "../notifications/topics.js";
import { getPlace, type HomePlace } from "../system/home.js";
import { getLiveState, subscribeLive, type LiveCapabilityState } from "../telemetry/state-cache.js";
import { AutomationEngine, type AutomationStatus, type EngineDeps, type Known } from "./engine.js";
import { knownValue } from "./known.js";
import { listAutomations, readAlive, saveAutomationState, setAutomationEnabled, writeAlive } from "./store.js";
import { sunTimes } from "./sun.js";

const DEVICES_MS = 10_000;
const ITEMS_MS = 5 * 60_000;
const ALIVE_MS = 30_000;

type SwitchAction = Exclude<AutomationAction, { type: "notify" }>;

let items = new Map<string, CapabilityRow>();
let words: AutomationItem[] = [];
let online = new Set<string>();
let place: HomePlace | null = null;
let engine: AutomationEngine | null = null;
let log: Pick<FastifyBaseLogger, "warn" | "info"> | null = null;

const warn = (what: string) => (err: unknown) => log?.warn({ err }, what);

async function loadItems(): Promise<void> {
  const rows = await listCapabilities();
  items = new Map(rows.map((c) => [c.id, c]));
  words = rows.map((c) => ({ id: c.id, name: c.name, deviceName: c.device_name, customName: c.custom_name, kind: c.kind, unit: c.unit }));
}

/** Which devices are online: the same rule as the Devices page. */
async function loadDevices(): Promise<void> {
  const r = await getPool().query<{ id: string; firmware_type: string | null; availability: string | null; is_enabled: boolean | null; last_seen_at: Date | null }>(
    `SELECT id, firmware_type, availability, is_enabled, last_seen_at FROM devices`
  );
  const of = new Map<string, CapabilityRow[]>();
  for (const c of items.values()) of.set(c.device_id, [...(of.get(c.device_id) ?? []), c]);
  online = new Set(
    r.rows
      .filter((d) => {
        const own = of.get(d.id) ?? [];
        const relays = own.filter((c) => c.source_type === "relay").length;
        const availability: Availability = d.availability === "online" || d.availability === "offline" ? d.availability : "unknown";
        return (
          deriveDeviceConnectivityState({
            firmwareType: d.firmware_type || "esphome",
            isEnabled: d.is_enabled !== false,
            availability,
            lastSeenAt: d.last_seen_at?.toISOString() ?? null,
            sensorCount: own.length - relays,
            relayCount: relays,
            capabilityLive: own.flatMap((c) => {
              const s = getLiveState(c.id);
              return s ? [{ kind: c.kind, quality: s.quality, updatedAt: s.updatedAt }] : [];
            }),
          }) === "online"
        );
      })
      .map((d) => d.id)
  );
}

function known(id: string): Known {
  const c = items.get(id) ?? null;
  return knownValue(
    c && { name: c.name, kind: c.kind, deviceName: c.device_name, connection: c.connection },
    getLiveState(id),
    // The smart meter has no connection of its own to judge: its reading's age decides.
    Boolean(c && (c.connection === "octopus" || online.has(c.device_id))),
    Date.now()
  );
}

/** Switch one item through the device path: done only when the device confirms it. */
async function act(action: SwitchAction, who: string): Promise<void> {
  if (!items.has(action.itemId)) throw new Error("no longer in Nexternel");
  const k = known(action.itemId);
  const value = getLiveState(action.itemId)?.value;
  const already = action.type === "switch" ? value === action.on : reportConfirms((value ?? {}) as ControlState, action.change as ControlState);
  // The device path takes "already so" as done; from an offline device that says nothing.
  if (!k.live && already) throw new Error(k.why);
  try {
    if (action.type === "switch") await devicePath.switchItem(action.itemId, action.on ? "on" : "off", who);
    else await devicePath.setControl(action.itemId, action.change, who);
  } catch (err) {
    // The device path speaks to the person who pressed; here nobody did.
    throw err instanceof NotConfirmedError ? new Error(`No answer from ${items.get(action.itemId)?.device_name ?? "the device"}`) : err;
  }
}

/** A camera's picture now, for a message (none when the camera is gone, off or does not answer). */
async function cameraPicture(cameraId: string): Promise<Buffer | null> {
  const play = await getCameraPlay(cameraId).catch(() => null);
  return play?.enabled ? go2rtcFrame(play.streamId) : null;
}

/** A message the owner put in an automation: the bell, and the phones of the people it is for. */
async function sendMessage(m: AutomationNotify, from: string): Promise<void> {
  await addNotification({ source: "automations", sourceName: from, level: "info", title: m.text }, { phones: false });
  const picture = m.picture ? await cameraPicture(m.picture) : null;
  const label = m.button ? actionText(m.button, words) : "";
  await sendToPhones({
    to: m.to?.length ? m.to : "everyone",
    kind: "automations",
    level: "info",
    sourceName: from,
    title: m.text,
    picture,
    button: m.button ? { action: m.button, label: label.charAt(0).toUpperCase() + label.slice(1) } : null,
  });
}

/**
 * Press to Start automations are switches on dashboards: their On / Off goes to the screens in the
 * same form as a switch's value, from here (not the devices' own store of values).
 */
type ButtonEvent = { type: "capability.updated"; state: LiveCapabilityState };
const buttonListeners = new Set<(e: ButtonEvent) => void>();
const buttonSent = new Map<string, LiveCapabilityState>();
function publishButtons(): void {
  const now = engine?.buttons() ?? [];
  for (const id of [...buttonSent.keys()]) if (!now.some((b) => b.id === id)) buttonSent.delete(id);
  for (const b of now) {
    if (buttonSent.get(b.id)?.value === b.on) continue;
    const state: LiveCapabilityState = { capabilityId: b.id, value: b.on, quality: "good", updatedAt: new Date().toISOString() };
    buttonSent.set(b.id, state);
    for (const l of buttonListeners) l({ type: "capability.updated", state });
  }
}

const deps: EngineDeps = {
  now: () => Date.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  known,
  label: (id) => automationItemLabel(id, words),
  stateText: (id, is) => stateText(items.get(id)?.kind, is),
  switchedBy,
  act,
  notify(level, from, title, body, problem) {
    void (async () => {
      // A notification the owner put in an automation always arrives; problems follow Settings → Notifications.
      if (problem && !(await bellTopicOn("automations"))) return;
      await addNotification({ source: "automations", sourceName: from, level, title, body });
    })().catch(warn("automation notification not sent"));
  },
  message(m, from) {
    void sendMessage(m, from).catch(warn("automation message not sent"));
  },
  log(a, result, text, detail) {
    void logActivity({ kind: "automation", text, automation: { id: a.id, name: a.name, result, detail } });
  },
  save: (id, state) => {
    // One after another per automation, so an older state never lands on a newer one.
    const json = structuredClone(state);
    saving.set(id, (saving.get(id) ?? Promise.resolve()).then(() => saveAutomationState(id, json)).catch(warn("automation state not kept")));
  },
  disable: (id) => void setAutomationEnabled(id, false).catch(warn("automation not switched off")),
  changed: () => {
    publishButtons();
    publishChange("automations");
  },
  sun: (day) => (place ? sunTimes(day, place.latitude, place.longitude) : null),
  hasPlace: () => place !== null,
};
const saving = new Map<string, Promise<unknown>>();

async function reload(): Promise<void> {
  await loadItems();
  place = await getPlace();
  const { list, broken } = await listAutomations();
  if (broken.length) log?.warn({ broken }, "automations that cannot be understood are left out");
  engine?.configure(
    list.map(({ state: _state, ...a }) => a),
    new Map(list.map((a) => [a.id, a.state]))
  );
  publishButtons();
}

function every(ms: number, what: string, fn: () => Promise<void>): void {
  setInterval(() => void fn().catch(warn(what)), ms).unref?.();
}

export const automations = {
  async start(logger: Pick<FastifyBaseLogger, "warn" | "info">): Promise<void> {
    if (engine) return;
    log = logger;
    engine = new AutomationEngine(deps, await readAlive());
    await reload();
    await loadDevices();
    // New, renamed or removed items and devices; also an item that reports before anyone said it is new.
    let due: ReturnType<typeof setTimeout> | null = null;
    const itemsSoon = () => {
      due ??= setTimeout(() => {
        due = null;
        void loadItems().then(loadDevices).catch(warn("items not loaded for automations"));
      }, 2_000);
    };
    subscribeLive(({ state }) => {
      // Told after the device path has finished with the report (who switched it, the waiting press).
      const id = state.capabilityId;
      const c = items.get(id);
      if (c && state.quality === "good" && !state.retained) online.add(c.device_id);
      if (!c) itemsSoon();
      engine?.heard(id);
    });
    subscribeChanges((e) => {
      if (["devices", "capabilities", "plugins", "zherodius"].includes(e.topic)) itemsSoon();
    });
    setInterval(() => {
      try {
        engine?.tick();
      } catch (err) {
        warn("automations: a look at the clock failed")(err);
      }
    }, 1_000);
    every(DEVICES_MS, "devices not loaded for automations", loadDevices);
    every(ITEMS_MS, "items not loaded for automations", loadItems);
    every(ALIVE_MS, "automations: time not kept", () => writeAlive(Date.now()));
  },
  reload,
  /** The items as they are now: an automation is checked against these, as the screen that made it shows them. */
  freshItems: async () => {
    await loadItems();
    await loadDevices();
  },
  status: (id: string): AutomationStatus | null => engine?.status(id) ?? null,
  /** A message's button pressed on a phone: by that person, through the device path. */
  act: (action: SwitchAction, who: string) => act(action, who),
  switchedOff: (id: string) => engine?.switchedOff(id),
  /** Press to Start automations: the switches they are on dashboards. */
  buttons: () => engine?.buttons() ?? [],
  isButton: (id: string) => Boolean(engine?.buttons().some((b) => b.id === id)),
  /** Its switch on a dashboard set on, off or the other way, by this person. */
  setButton: (id: string, to: boolean | "toggle", by: string) => engine?.setButton(id, to, by) ?? Promise.resolve({ ok: false, text: "Automations are not running yet", on: false }),
  /** Their On / Off now, and every change, for the screens' live connection. */
  buttonStates: () => [...buttonSent.values()],
  subscribeButtons(listener: (e: ButtonEvent) => void): () => void {
    buttonListeners.add(listener);
    return () => buttonListeners.delete(listener);
  },
  endForDelete: (id: string) => engine?.endForDelete(id) ?? Promise.resolve(null),
  item: (id: string) => items.get(id) ?? null,
  words: () => words,
  /** "Try now": the Then part, once, by the person who pressed it. */
  async tryNow(then: AutomationAction[], who: string): Promise<{ text: string; problem: string | null }[]> {
    return Promise.all(
      then.map(async (a) => {
        if (a.type === "notify") {
          return sendMessage(a, who).then(
            () => ({ text: "Message", problem: null }),
            (err: unknown) => ({ text: "Message", problem: err instanceof Error ? err.message : "Not sent" })
          );
        }
        const text = automationItemLabel(a.itemId, words);
        return act(a, who).then(
          () => ({ text, problem: null }),
          (err: unknown) => ({ text, problem: err instanceof Error ? err.message : "Did not work" })
        );
      })
    );
  },
};
