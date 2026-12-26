/**
 * The automation engine (engine.ts) wired to this server: live values, the device path, the Activity
 * log, the bell and the clock. Everything else uses `automations` from here.
 */
import { actionText, automationItemLabel, stateText, type AutomationAction, type AutomationNotify } from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { logActivity, switchedBy } from "../activity/activity.js";
import { act, type SwitchAction } from "../live/act.js";
import { publishChange } from "../live/changes.js";
import { knownItems } from "../live/known-items.js";
import { subscribePresses } from "../live/presses.js";
import { getCameraPlay } from "../cameras/service.js";
import { go2rtcFrame } from "../cameras/go2rtc.js";
import { addNotification } from "../notifications/service.js";
import { sendToPhones } from "../phones/service.js";
import { bellTopicOn } from "../notifications/topics.js";
import { getPlace, type HomePlace } from "../system/home.js";
import { switchTimers } from "../timers/service.js";
import { subscribeLive, type LiveCapabilityState } from "../telemetry/state-cache.js";
import { AutomationEngine, type AutomationStatus, type EngineDeps } from "./engine.js";
import { listAutomations, readAlive, saveAutomationState, setAutomationEnabled, writeAlive } from "./store.js";
import { sunTimes } from "./sun.js";

const ALIVE_MS = 30_000;

let place: HomePlace | null = null;
let engine: AutomationEngine | null = null;
let log: Pick<FastifyBaseLogger, "warn" | "info"> | null = null;

const warn = (what: string) => (err: unknown) => log?.warn({ err }, what);

/** A camera's picture now, for a message (none when the camera is gone, off or does not answer). */
async function cameraPicture(cameraId: string): Promise<Buffer | null> {
  const play = await getCameraPlay(cameraId).catch(() => null);
  return play?.enabled ? go2rtcFrame(play.streamId) : null;
}

/** A message the owner put in an automation: the bell, and the phones of the people it is for. */
async function sendMessage(m: AutomationNotify, from: string): Promise<void> {
  await addNotification({ source: "automations", sourceName: from, level: "info", title: m.text }, { phones: false });
  const picture = m.picture ? await cameraPicture(m.picture) : null;
  const label = m.button ? actionText(m.button, knownItems.words()) : "";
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
  known: knownItems.known,
  exists: (id) => knownItems.item(id) !== null,
  label: (id) => automationItemLabel(id, knownItems.words()),
  stateText: (id, is) => stateText(knownItems.item(id)?.kind, is),
  switchedBy,
  timerUntil: (id) => switchTimers.until(id),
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
  await knownItems.load();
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
    await knownItems.start(logger);
    await reload();
    // Told after the device path has finished with the report (who switched it, the waiting press).
    subscribeLive(({ state }) => engine?.heard(state.capabilityId));
    subscribePresses((itemId, press) => engine?.pressed(itemId, press));
    setInterval(() => {
      try {
        engine?.tick();
      } catch (err) {
        warn("automations: a look at the clock failed")(err);
      }
    }, 1_000);
    every(ALIVE_MS, "automations: time not kept", () => writeAlive(Date.now()));
  },
  reload,
  /** The items as they are now: an automation is checked against these, as the screen that made it shows them. */
  freshItems: knownItems.load,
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
  item: knownItems.item,
  words: knownItems.words,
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
        const text = automationItemLabel(a.itemId, knownItems.words());
        return act(a, who).then(
          () => ({ text, problem: null }),
          (err: unknown) => ({ text, problem: err instanceof Error ? err.message : "Did not work" })
        );
      })
    );
  },
};
