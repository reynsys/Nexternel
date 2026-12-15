/** The timers (engine.ts) wired to this server. Everything else uses `switchTimers` from here. */
import { automationItemLabel, canHaveTimer, deviceItemName, isTimerMinutes } from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { logActivity } from "../activity/activity.js";
import { canCommand } from "../devices/device-path.js";
import { act } from "../live/act.js";
import { knownItems } from "../live/known-items.js";
import { addNotification } from "../notifications/service.js";
import { bellTopicOn } from "../notifications/topics.js";
import { subscribeLive } from "../telemetry/state-cache.js";
import { TimerEngine, type TimerDeps, type TimerShown } from "./engine.js";
import { forgetTimer, listTimers, saveTimer } from "./store.js";

/** All the timers, with the server's clock: a screen's own clock may be wrong. */
export type TimersEvent = { type: "timers"; now: string; timers: TimerShown[] };

let engine: TimerEngine | null = null;
let log: Pick<FastifyBaseLogger, "warn"> | null = null;
const listeners = new Set<(e: TimersEvent) => void>();
/** One write after another, so an older state never lands on a newer one. */
let writing: Promise<void> = Promise.resolve();

const write = (fn: () => Promise<void>) => {
  writing = writing.then(fn).catch((err: unknown) => log?.warn({ err }, "timer not kept"));
};
/** One line of the Activity log, named as the switching itself is. */
const note = (id: string, text: string, who: string | null) => {
  const item = knownItems.item(id);
  const name = item ? deviceItemName(item.device_name, item.name, " · ") : "A removed device";
  void logActivity({ kind: "switch", deviceId: item?.device_id ?? null, text: `${name}${text}`, who });
};
const label = (id: string) => automationItemLabel(id, knownItems.words());

function shown(): TimersEvent {
  return { type: "timers", now: new Date().toISOString(), timers: engine?.list() ?? [] };
}

const deps: TimerDeps = {
  now: () => Date.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  known: knownItems.known,
  exists: (id) => knownItems.item(id) !== null,
  turn: (itemId, on, who) =>
    act(knownItems.item(itemId)?.kind === "switch" ? { type: "switch", itemId, on } : { type: "control", itemId, change: { on } }, who),
  save: (t) => {
    const copy = structuredClone(t);
    write(() => saveTimer(copy));
  },
  forget: (id) => write(() => forgetTimer(id)),
  changed: () => {
    const event = shown();
    for (const l of listeners) l(event);
  },
  log: (id, text, who) => note(id, `: ${text}`, who),
  warn(id, title, body) {
    note(id, ` ${title}. ${body}`, null);
    void (async () => {
      if (await bellTopicOn("devices")) await addNotification({ source: "system", sourceName: "Nexternel", level: "warning", title: `${label(id)} ${title}`, body });
    })().catch((err: unknown) => log?.warn({ err }, "timer message not sent"));
  },
};

/** A timer this item cannot have, or a time outside the limits (shown to the person as it is). */
export class TimerRefusedError extends Error {}

export const switchTimers = {
  async start(logger: Pick<FastifyBaseLogger, "warn">): Promise<void> {
    if (engine) return;
    log = logger;
    await knownItems.start(logger);
    engine = new TimerEngine(deps, await listTimers());
    subscribeLive(({ state }) => engine?.heard(state.capabilityId));
    setInterval(() => engine?.tick(), 1_000);
  },
  /** On for this many minutes. Throws when the item does not come on. */
  async set(itemId: string, minutes: unknown, who: string): Promise<void> {
    if (!engine) throw new TimerRefusedError("Timers are not running yet");
    if (!knownItems.item(itemId)) await knownItems.load();
    const item = knownItems.item(itemId);
    if (!item || !canHaveTimer(item.kind, canCommand(item))) throw new TimerRefusedError("This item has no timer");
    if (!isTimerMinutes(minutes)) throw new TimerRefusedError("Choose a time from 1 minute to 24 hours");
    await engine.set(itemId, minutes, who);
  },
  /** Stay on: no timer any more, nothing is switched. */
  cancel: (itemId: string, who: string): boolean => engine?.cancel(itemId, who) ?? false,
  until: (itemId: string): number | null => engine?.until(itemId) ?? null,
  shown,
  subscribe(listener: (e: TimersEvent) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
