/**
 * The part of Nexternel that runs automations. It hears every live value, looks at the clock every
 * second, and switches only through the one device path (which waits for the device's own answer).
 *
 * The rules it keeps:
 * - A reading that is not known (device offline, sensor not answering, too old) never starts anything.
 * - What the sentence says is what happens: "When … only if …" runs as soon as both are so.
 * - A device that does not answer is tried 3 times; the result is always written down.
 * - Someone switching an item during a run wins: the automation leaves that item alone.
 * - An item with a timer (timers/engine.ts) is turned off by its timer, not by Reset.
 * - What a run still has to turn off is kept in the database, so a restart does not forget it, and a
 *   turn-off that gets no answer is tried again every minute for a day.
 * - A start missed while Nexternel was off is not done late; it is written down.
 * - An automation that keeps running again and again is switched off, and the bell says so.
 *
 * Everything outside (clock, database, devices, bell) comes in through EngineDeps, so tests drive time.
 */
import { SECURITY_STATE_WORDS, type SecurityState, pressWord, undoOf, type AutomationAction, type AutomationCheck, type AutomationDefinition, type AutomationNotify, roomDegreesText, timeText } from "@nexternel/domain";
import { reportConfirms, type ControlState } from "../devices/controls.js";
import { OFF_AGAIN_FOR_MS, OFF_AGAIN_MS, tryTimes, TRIES } from "./tries.js";

/** How long a reading may be away before its "for … min" starts again. */
const GAP_MS = 5 * 60_000;
/** Waiting for a reading to come back, but the reading is gone this long: turn off to be safe. */
export const LOST_READING_MS = 30 * 60_000;
/** A start this late (a short restart) still counts as on time. */
export const LATE_MS = 2 * 60_000;
const CLOCK_JUMP_MS = 60_000;
export const LOOP_RUNS = 20;
const LOOP_MS = 10 * 60_000;

/** `fresh`: the device itself reported it at `at` (not an older value kept or marked as old then). */
export type Live = { value: unknown; at: number; fresh: boolean };
/** An item's value now, or why it is not known. */
export type Known = { live: Live; why: null } | { live: null; why: string };

type RunItem = {
  action: AutomationAction;
  /** Heating, and every device of a Button: how it was before (a switch: on or off). */
  before?: ControlState | boolean;
  /** A Button's device: put back as it was before, not just the other way. */
  restore?: boolean;
  doneAt: number;
};
export type RunState = {
  startedAt: number;
  endAt: number | null;
  backSince: number | null;
  lostSince: number | null;
  items: RunItem[];
  /** Turning off got no answer: since when, and when to try again. */
  ending?: { since: number; next: number };
};
/** `end`: about turning off again, not about the run itself. */
export type LastResult = { at: number; ok: boolean; text: string; end?: boolean };
export type AutomationState = {
  holdSince: number | null;
  fired: boolean;
  prev: boolean | null;
  unknownSince: number | null;
  lastSlot: number | null;
  recent: number[];
  run: RunState | null;
  last: LastResult | null;
};
export const emptyState = (): AutomationState => ({ holdSince: null, fired: false, prev: null, unknownSince: null, lastSlot: null, recent: [], run: null, last: null });

export type EngineAutomation = { id: string; name: string; enabled: boolean; definition: AutomationDefinition; /** Last changed. */ changedAt: number; state: AutomationState };

export type LogResult = "ok" | "problem" | "stopped";
export type EngineDeps = {
  now(): number;
  wait(ms: number): Promise<void>;
  known(itemId: string): Known;
  /** The item is still in Nexternel. */
  exists(itemId: string): boolean;
  label(itemId: string): string;
  /** A yes/no item being so, in words: "is open". */
  stateText(itemId: string, is: boolean): string;
  /** Who switched this item just now (null: at the device itself, or not known). */
  switchedBy(itemId: string): string | null;
  /** When this item's timer turns it off (null: it has no timer). */
  timerUntil(itemId: string): number | null;
  act(action: Exclude<AutomationAction, { type: "notify" }>, who: string): Promise<void>;
  notify(level: "info" | "warning", from: string, title: string, body: string, problem: boolean): void;
  /** A message the owner put in the automation: to the bell and to the phones of the people it is for. */
  message(m: AutomationNotify, from: string): void;
  log(a: { id: string; name: string }, result: LogResult, text: string, detail: string): void;
  save(id: string, state: AutomationState): void;
  disable(id: string): void;
  changed(): void;
  sun(day: Date): { sunrise: number; sunset: number } | null;
  hasPlace(): boolean;
  /** Security now: disarmed, armed (home / away) or alarm. */
  security?(): SecurityState;
};

export type AutomationStatus = { kind: "off" | "running" | "problem" | "waiting" | "ok" | "never"; at: string | null; text: string | null; nextAt: string | null };

const clockOn = (day: Date, at: string) => {
  const [h, m] = at.split(":").map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
};
const hhmm = (t: number) => timeText(t);
const dayFrom = (t: number, add: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
};

/** On or off, for a switch, a yes/no reading, or a control that has on and off. Null: neither. */
function asYesNo(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  const on = value && typeof value === "object" ? (value as ControlState).on : undefined;
  return typeof on === "boolean" ? on : null;
}
const asNumber = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** The item is still as this action left it (nobody changed it since). */
function stillSo(action: AutomationAction, value: unknown): boolean {
  if (action.type === "notify") return true;
  if (action.type === "switch") return asYesNo(value) === action.on;
  // A light dimmed by hand is still on; what counts is on or off.
  if (action.change.on !== undefined) return asYesNo(value) === action.change.on;
  return reportConfirms((value ?? {}) as ControlState, action.change as ControlState);
}

/** The item is already exactly as this action sets it (brightness and all). */
function exactlySo(action: AutomationAction, value: unknown): boolean {
  if (action.type === "notify") return true;
  if (action.type === "switch") return asYesNo(value) === action.on;
  return reportConfirms((value ?? {}) as ControlState, action.change as ControlState);
}

/** The action that undoes one (Afterwards), or null. */
export function undoAction(item: RunItem): Exclude<AutomationAction, { type: "notify" }> | null {
  const { action } = item;
  if (action.type === "notify") return null;
  const back = item.restore ? restoreAction(action, item.before) : null;
  if (back) return back;
  const before = typeof item.before === "object" ? item.before : undefined;
  const undo = undoOf(action);
  if (!undo) return null;
  if (action.type === "switch") return { type: "switch", itemId: action.itemId, on: !action.on };
  if (undo === "close") return { type: "control", itemId: action.itemId, change: { position: 0 } };
  if (undo === "before") {
    // The earlier named setting (Eco…) decides its own temperature; else the earlier temperature.
    const change = action.change.preset !== undefined && before?.preset ? { preset: before.preset } : before?.target !== undefined ? { target: before.target } : null;
    return change ? { type: "control", itemId: action.itemId, change } : null;
  }
  return { type: "control", itemId: action.itemId, change: { on: undo === "on" } };
}
/**
 * A Button's device back as it was: on or off, and the brightness, speed or temperature the Button
 * changed; blinds to their position. A door or gate is never opened. Null: the usual undo.
 */
function restoreAction(action: Exclude<AutomationAction, { type: "notify" }>, before: ControlState | boolean | undefined): Exclude<AutomationAction, { type: "notify" }> | null {
  if (before === undefined) return null;
  if (action.type === "switch") return typeof before === "boolean" ? { type: "switch", itemId: action.itemId, on: before } : null;
  if (typeof before !== "object") return null;
  const c = action.change;
  if (c.position !== undefined) {
    return action.cover === "blinds" && typeof before.position === "number" ? { type: "control", itemId: action.itemId, change: { position: before.position } } : null;
  }
  if (c.on === undefined || typeof before.on !== "boolean") return null;
  if (!before.on) return { type: "control", itemId: action.itemId, change: { on: false } };
  const was = before as ControlState & { speed?: number };
  return {
    type: "control",
    itemId: action.itemId,
    change: {
      on: true,
      ...(c.brightness !== undefined && was.brightness !== undefined ? { brightness: was.brightness } : {}),
      ...(c.speed !== undefined && was.speed !== undefined ? { speed: was.speed } : {}),
      ...(c.target !== undefined && was.target !== undefined ? { target: was.target } : {}),
    },
  };
}
const turnsOff = (a: Exclude<AutomationAction, { type: "notify" }>) => (a.type === "switch" ? !a.on : a.change.on === false);
const makesSafe = (item: RunItem) => ["off", "close"].includes(undoOf(item.action) ?? "");

function doneText(a: Exclude<AutomationAction, { type: "notify" }>): string {
  if (a.type === "switch") return a.on ? "on" : "off";
  const c = a.change;
  if (c.position !== undefined) return c.position === 0 ? "closed" : `${c.position}% open`;
  if (c.on === false) return "off";
  return [c.on ? "on" : "", c.brightness !== undefined ? `${c.brightness}%` : "", c.speed !== undefined ? `${c.speed}%` : "", c.target !== undefined ? roomDegreesText(c.target) : "", c.preset ?? ""]
    .filter(Boolean)
    .join(", ");
}

export class AutomationEngine {
  private list = new Map<string, EngineAutomation>();
  private saved = new Map<string, string>();
  /** Automations switching something right now. */
  private busy = new Set<string>();
  private lastTick: number;
  private ticked = false;

  /** `aliveUntil`: when Nexternel was last running (null: not known). */
  constructor(private deps: EngineDeps, aliveUntil: number | null = null) {
    this.lastTick = aliveUntil ?? deps.now();
  }

  /** The automations as they are in the database. What is running goes on. */
  configure(rows: Omit<EngineAutomation, "state">[], states: Map<string, AutomationState>): void {
    const next = new Map<string, EngineAutomation>();
    for (const r of rows) {
      const had = this.list.get(r.id);
      const state = had?.state ?? states.get(r.id) ?? emptyState();
      if (had && JSON.stringify(had.definition.when) !== JSON.stringify(r.definition.when)) {
        Object.assign(state, { holdSince: null, fired: false, prev: null, unknownSince: null, recent: [] });
      }
      if (had && had.enabled !== r.enabled) Object.assign(state, { holdSince: null, fired: false, prev: null, unknownSince: null, recent: [] });
      // A new Afterwards counts for what is running now.
      if (had && state.run && JSON.stringify(had.definition.after) !== JSON.stringify(r.definition.after)) {
        state.run.backSince = null;
        state.run.endAt = this.endOf(r.definition, state.run.startedAt);
        if (r.definition.after.type === "stay") state.run = null;
      }
      next.set(r.id, { ...r, state });
      if (!had) this.saved.set(r.id, JSON.stringify(state));
    }
    // Gone (a backup put back): what it turned on is still turned off.
    const gone = [...this.list.values()].filter((a) => !next.has(a.id));
    this.list = next;
    for (const a of gone) this.endNow(a);
    for (const a of next.values()) this.keep(a);
  }

  /** The value of an item changed (or it became known or not known). */
  heard(itemId: string): void {
    for (const a of this.list.values()) {
      this.giveWay(a, itemId);
      const w = a.definition.when;
      const used = ("itemId" in w && w.itemId === itemId) || a.definition.onlyIf.some((c) => "itemId" in c && c.itemId === itemId);
      if (used) this.look(a);
    }
  }

  /** Armed, disarmed or an alarm: every automation it starts. */
  securityChanged(): void {
    const now = this.deps.security?.();
    for (const a of this.list.values()) {
      const w = a.definition.when;
      if (!a.enabled || w.type !== "security" || w.is !== now) continue;
      const no = this.firstNo(a.definition.onlyIf);
      if (no) {
        this.deps.log(a, "stopped", "Did not run", no);
        this.deps.changed();
      } else void this.start(a);
    }
  }

  /** A remote button was pressed: every automation it starts. */
  pressed(itemId: string, press: string): void {
    for (const a of this.list.values()) {
      const w = a.definition.when;
      if (!a.enabled || w.type !== "remote" || w.itemId !== itemId || w.press !== press) continue;
      const what = `${this.deps.label(itemId)}: ${pressWord(press)}`;
      if (a.state.run && !a.state.run.ending && a.definition.after.type === "back") {
        // Pressed again: turning off is never stopped by a Condition.
        void this.finish(a, what, true);
        continue;
      }
      const no = this.firstNo(a.definition.onlyIf);
      if (no) {
        this.deps.log(a, "stopped", "Did not run", `${what} · ${no}`);
        this.deps.changed();
      } else void this.start(a, what);
    }
  }

  /** Called every second. */
  tick(): void {
    const now = this.deps.now();
    const before = Math.min(this.lastTick, now);
    // The clock itself was moved (a Raspberry Pi gets the right time some minutes after starting):
    // that is not time a reading has held.
    const jump = this.ticked ? now - this.lastTick : 0;
    this.ticked = true;
    this.lastTick = now;
    for (const a of this.list.values()) {
      if (Math.abs(jump) > CLOCK_JUMP_MS) this.moveClock(a.state, jump);
      this.giveWay(a);
      this.look(a);
      this.lookAtClock(a, before, now);
      this.lookAtEnd(a, now);
    }
  }

  private moveClock(s: AutomationState, by: number): void {
    if (s.holdSince !== null) s.holdSince += by;
    if (s.unknownSince !== null) s.unknownSince += by;
    if (s.run?.backSince) s.run.backSince += by;
    if (s.run?.lostSince) s.run.lostSince += by;
  }

  // --- starting ---

  private look(a: EngineAutomation): void {
    const w = a.definition.when;
    if (!a.enabled || w.type === "time" || w.type === "sun" || w.type === "press" || w.type === "remote" || w.type === "security") return;
    const s = a.state;
    const now = this.deps.now();
    const so = this.holds(w);
    if (so === null) {
      s.unknownSince ??= now;
      if (now - s.unknownSince > GAP_MS) s.holdSince = null;
      return this.keep(a);
    }
    s.unknownSince = null;
    const first = s.prev === null;
    s.prev = so;
    if (!so) {
      s.holdSince = null;
      s.fired = false;
      return this.keep(a);
    }
    if (s.holdSince === null) {
      // "Is turned on" needs the turning: a switch already on when the automation is made does not count.
      if (w.type === "switch" && first) s.fired = true;
      s.holdSince = now;
    }
    if (!s.fired && now - s.holdSince >= w.forMin * 60_000 && !this.busy.has(a.id)) {
      const no = this.firstNo(a.definition.onlyIf);
      if (!no) {
        s.fired = true;
        if (s.run && !s.run.ending) {
          // Again while it is still running: the time starts again, nothing is switched twice.
          if (a.definition.after.type === "after") s.run.endAt = this.endOf(a.definition, now);
        } else void this.start(a);
      } else if (w.type === "switch") {
        s.fired = true;
        this.deps.log(a, "stopped", "Did not run", no);
        this.deps.changed();
      }
      // A reading goes on waiting: it runs as soon as the checks are so, while the reading still is.
    }
    this.keep(a);
  }

  /** The moments this automation starts on a day. */
  private slot(a: EngineAutomation, day: Date): number | null {
    const w = a.definition.when;
    if (w.type !== "time" && w.type !== "sun") return null;
    if (!w.days.includes(day.getDay())) return null;
    if (w.type === "time") return clockOn(day, w.at);
    const sun = this.deps.sun(day);
    return sun ? sun[w.event] : null;
  }

  private lookAtClock(a: EngineAutomation, before: number, now: number): void {
    if (!a.enabled) return;
    for (const add of [0, -1]) {
      const slot = this.slot(a, dayFrom(now, add));
      if (slot === null || slot > now || slot <= before || slot <= a.changedAt) continue;
      // Once per moment, also when the clock is put back. Sunset moves: the same one is within minutes.
      if (a.state.lastSlot !== null && slot <= a.state.lastSlot + LATE_MS) continue;
      a.state.lastSlot = slot;
      if (now - slot > LATE_MS) {
        const why = `Nexternel was off from ${hhmm(before)} to ${hhmm(now)}`;
        this.result(a, "problem", "Did not run", why);
      } else {
        const no = this.firstNo(a.definition.onlyIf);
        if (no) {
          this.deps.log(a, "stopped", "Did not run", no);
          this.deps.changed();
        } else void this.start(a);
      }
      this.keep(a);
      return;
    }
  }

  /**
   * `pressed`: who pressed its Button, or which remote button (a person's presses are not a loop).
   * Gives the devices that did not do it, in words (empty: all did); null when it did not start.
   */
  private async start(a: EngineAutomation, pressed?: string): Promise<string[] | null> {
    if (this.busy.has(a.id)) return null;
    const s = a.state;
    const now = this.deps.now();
    if (!pressed) s.recent = [...s.recent.filter((t) => now - t < LOOP_MS), now];
    if (s.recent.length > LOOP_RUNS) {
      s.recent = [];
      a.enabled = false;
      const listed = this.list.get(a.id);
      if (listed) listed.enabled = false;
      this.result(a, "problem", "Switched off", `It ran more than ${LOOP_RUNS} times in 10 minutes`);
      this.deps.disable(a.id);
      this.endNow(a);
      return null;
    }
    this.busy.add(a.id);
    try {
      const def = a.definition;
      // A Button puts every device back as it was; a device already so has nothing to put back.
      const button = def.when.type === "press";
      const items: RunItem[] = def.then.filter((t) => t.type !== "notify").map((action) => {
        // Pressed again while it runs (a remote): how it was before the first press, not as this automation set it.
        const had = s.run?.items.find((i) => (i.action as { itemId: string }).itemId === (action as { itemId: string }).itemId)?.before;
        if (had !== undefined && !button) return { action, doneAt: now, before: had };
        const live = (button || undoOf(action) === "before") && "itemId" in action ? this.deps.known(action.itemId).live : null;
        return { action, doneAt: now, ...(live ? { before: live.value as ControlState | boolean } : {}), ...(button ? { restore: true } : {}) };
      });
      const toUndo = button ? items.filter((i) => !(i.before !== undefined && exactlySo(i.action, i.before)) && undoAction(i) !== null) : items;
      // Kept before anything is switched: if Nexternel stops halfway, it still turns off what it turned on.
      // A Button's run is kept also with Reset "Nothing": pressing again puts it back.
      const keepRun = def.after.type !== "stay" || button;
      const run: RunState | null = keepRun && toUndo.length ? { startedAt: now, endAt: this.endOf(def, now), backSince: null, lostSince: null, items: toUndo } : null;
      s.run = run;
      this.keep(a);
      for (const t of def.then) if (t.type === "notify") this.deps.message(t, a.name);
      const results = await Promise.all(
        items.map(async (item) => {
          const problem = await this.try3(item.action as Exclude<AutomationAction, { type: "notify" }>, a.name);
          item.doneAt = this.deps.now();
          return { item, problem };
        })
      );
      // What never happened is not this run's to turn off.
      if (run) {
        run.items = results.filter((r) => !r.problem && run.items.includes(r.item)).map((r) => r.item);
        if (!run.items.length && s.run === run) s.run = null;
      }
      this.report(a, false, results.map((r) => ({ action: r.item.action, problem: r.problem })), def.then.some((t) => t.type === "notify"), pressed);
      return results.filter((r) => r.problem).map((r) => `${this.deps.label((r.item.action as { itemId: string }).itemId)}: ${r.problem}`);
    } finally {
      this.busy.delete(a.id);
      this.keep(a);
      if (!this.list.has(a.id) || !this.list.get(a.id)!.enabled) this.endNow(a);
    }
  }

  // --- ending ---

  private endOf(d: AutomationDefinition, from: number): number | null {
    if (d.after.type === "after") return from + d.after.min * 60_000;
    if (d.after.type !== "at") return null;
    const today = clockOn(new Date(from), d.after.at);
    return today > from ? today : clockOn(dayFrom(from, 1), d.after.at);
  }

  /** Someone else changed an item of a run: it is theirs now. */
  private giveWay(a: EngineAutomation, only?: string): void {
    const run = a.state.run;
    if (!run || this.busy.has(a.id)) return;
    const theirs = run.items.filter((i) => {
      const id = (i.action as { itemId: string }).itemId;
      if (only && id !== only) return false;
      const k = this.deps.known(id);
      // Only a report newer than our own change tells anything (after a restart an older value comes first).
      return k.live !== null && k.live.fresh && k.live.at > i.doneAt && !stillSo(i.action, k.live.value);
    });
    if (!theirs.length) return;
    run.items = run.items.filter((i) => !theirs.includes(i));
    const text = theirs.map((i) => {
      const id = (i.action as { itemId: string }).itemId;
      const who = this.deps.switchedBy(id);
      return `${this.deps.label(id)}: changed ${who ? `by ${who}` : "by someone else or at the device"}`;
    });
    if (!run.items.length) a.state.run = null;
    this.deps.log(a, "stopped", run.items.length ? "Partly stopped" : "Stopped", text.join(" · "));
    this.keep(a);
    this.deps.changed();
  }

  private lookAtEnd(a: EngineAutomation, now: number): void {
    const run = a.state.run;
    if (!run || this.busy.has(a.id)) return;
    if (run.ending) {
      if (now >= run.ending.next) void this.finish(a);
      return;
    }
    if (run.endAt !== null) {
      if (now >= run.endAt) void this.finish(a);
      return;
    }
    const { when, after } = a.definition;
    if (after.type !== "back" || !("itemId" in when) || when.type === "remote") return;
    const k = this.deps.known(when.itemId);
    let back: boolean | null = null;
    if (k.live) {
      if (when.type === "reading") {
        const n = asNumber(k.live.value);
        back = n === null ? null : when.is === "above" ? n < after.value! : n > after.value!;
      } else {
        const v = asYesNo(k.live.value);
        back = v === null ? null : v !== when.is;
      }
    }
    if (back === null) {
      if (run.lostSince === null) {
        run.lostSince = now;
        this.keep(a);
      }
      // Nothing may stay on for ever because a sensor died. Turning ON again is never done blind.
      if (now - run.lostSince >= LOST_READING_MS && run.items.some(makesSafe)) {
        run.items = run.items.filter(makesSafe);
        void this.finish(a, `${k.why ?? this.deps.label(when.itemId)} for 30 min`);
      }
      return;
    }
    run.lostSince = null;
    if (!back) run.backSince = null;
    else {
      run.backSince ??= now;
      if (now - run.backSince >= after.forMin * 60_000) void this.finish(a);
    }
    this.keep(a);
  }

  /** Gives the devices that were not put back, in words (empty: all were). `person`: someone pressed its switch off. */
  private async finish(a: EngineAutomation, why?: string, person = false): Promise<string[]> {
    const run = a.state.run;
    if (!run || this.busy.has(a.id)) return [];
    this.busy.add(a.id);
    try {
      const all = run.items.flatMap((item) => {
        const action = undoAction(item);
        return action ? [{ item, action }] : [];
      });
      // Someone gave it a time of its own: that decides when it goes off.
      const timed = person ? [] : all.filter((t) => turnsOff(t.action) && this.deps.timerUntil(t.action.itemId) !== null);
      const todo = all.filter((t) => !timed.includes(t));
      const again = Boolean(run.ending);
      const results = await Promise.all(todo.map(async (t) => ({ ...t, problem: await this.try3(t.action, a.name, again ? 1 : TRIES) })));
      const now = this.deps.now();
      const left = results.filter((r) => r.problem && makesSafe(r.item)).map((r) => r.item);
      const since = run.ending?.since ?? now;
      const goOn = left.length > 0 && now - since < OFF_AGAIN_FOR_MS;
      const news = again ? results.filter((r) => !r.problem) : results;
      if (news.length || timed.length || (again && !goOn)) {
        const timers = timed.map((t) => `${this.deps.label(t.action.itemId)}: timer until ${hhmm(this.deps.timerUntil(t.action.itemId) ?? now)}`);
        const told = news.length || timed.length ? news : results;
        this.report(a, true, told.map((r) => ({ action: r.action, problem: r.problem })), false, [why, ...timers].filter(Boolean).join(" · ") || undefined);
      }
      if (goOn) {
        run.items = left;
        run.ending = { since, next: now + OFF_AGAIN_MS };
        const names = left.map((i) => this.deps.label((i.action as { itemId: string }).itemId)).join(", ");
        a.state.last = { at: now, ok: false, text: `${names} not turned off yet. Trying every minute`, end: true };
      } else if (a.state.run === run) a.state.run = null;
      return results.filter((r) => r.problem).map((r) => `${this.deps.label((r.action as { itemId: string }).itemId)}: ${r.problem}`);
    } finally {
      this.busy.delete(a.id);
      this.keep(a);
      this.deps.changed();
    }
  }

  /** The automation is switched off or deleted while it is running: end it now. */
  private endNow(a: EngineAutomation): void {
    if (a.state.run && !a.state.run.ending) void this.finish(a, "Automation switched off or deleted");
  }

  /** Switched off on a screen: what it turned on is turned off. */
  async switchedOff(id: string): Promise<void> {
    const a = this.list.get(id);
    if (a) {
      a.enabled = false;
      this.endNow(a);
    }
  }

  /** About to be deleted: end its run first, so nothing stays on with nobody to turn it off. Gives what could not be. */
  async endForDelete(id: string): Promise<string | null> {
    const a = this.list.get(id);
    if (!a) return null;
    if (this.busy.has(id)) return "It is switching something right now. Try again in a minute.";
    a.enabled = false;
    if (!a.state.run) return null;
    await this.finish(a, "Automation deleted");
    const run = a.state.run as RunState | null;
    return run ? (a.state.last?.text ?? "Something could not be turned off.") : null;
  }

  /**
   * Its Button pressed on a dashboard (Press to Start). Off: does the Actions. On (what it did is
   * still so): puts it back, as Reset would. Waits for the devices' answers and gives what the Button
   * shows: `on` afterwards, and the devices that did not do it (empty text: all did).
   */
  async press(id: string, by: string): Promise<{ ok: boolean; text: string; on: boolean }> {
    const a = this.list.get(id);
    const on = () => Boolean(a?.state.run);
    if (!a || a.definition.when.type !== "press") return { ok: false, text: "This automation is no longer started by a Button", on: false };
    if (this.busy.has(id)) return { ok: false, text: "Still switching", on: on() };
    if (a.state.run) {
      // Turning off is never stopped by a Condition, nor by the automation being switched off.
      const failed = await this.finish(a, `Turned off by ${by}`, true);
      return { ok: !failed.length, text: failed.join(" · "), on: on() };
    }
    if (!a.enabled) return { ok: false, text: "This automation is switched off", on: false };
    const no = this.firstNo(a.definition.onlyIf);
    if (no) {
      this.deps.log(a, "stopped", "Did not run", `Pressed by ${by} · ${no}`);
      this.deps.changed();
      return { ok: false, text: no, on: false };
    }
    const failed = await this.start(a, `Pressed by ${by}`);
    if (failed === null) return { ok: false, text: "Still switching", on: on() };
    return { ok: !failed.length, text: failed.join(" · "), on: on() };
  }

  // --- doing and telling ---

  /** Up to 3 times. Gives null when the device confirmed it, else why not. */
  private async try3(action: Exclude<AutomationAction, { type: "notify" }>, name: string, tries = TRIES): Promise<string | null> {
    // Every automation first hears the change that started this one; only then is anything switched.
    await Promise.resolve();
    return tryTimes(() => this.deps.act(action, name), this.deps.wait, tries);
  }

  private report(a: EngineAutomation, end: boolean, results: { action: AutomationAction; problem: string | null }[], notified: boolean, why?: string): void {
    const good = end ? "Ended" : "Ran";
    const parts = results.map((r) => {
      const action = r.action as Exclude<AutomationAction, { type: "notify" }>;
      return `${this.deps.label(action.itemId)}: ${r.problem ?? doneText(action)}`;
    });
    if (notified) parts.push("Message sent");
    if (why) parts.unshift(why);
    const failed = results.some((r) => r.problem);
    this.result(a, failed ? "problem" : "ok", failed ? `${good}, with a problem` : good, parts.join(" · "), end);
  }

  private result(a: EngineAutomation, result: "ok" | "problem", text: string, detail: string, end = false): void {
    const ok = result === "ok";
    const last = a.state.last;
    // A good ending does not hide a problem of the run before it, nor change when it last ran.
    if (!(end && ok && last && !last.end)) {
      a.state.last = { at: end && ok ? (a.state.run?.startedAt ?? this.deps.now()) : this.deps.now(), ok, text: ok ? text : `${text}. ${detail}`, ...(end && !ok ? { end } : {}) };
    }
    this.deps.log(a, result, text, detail);
    if (!ok) this.deps.notify("warning", "Automations", `${a.name}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`, detail, true);
    this.deps.changed();
  }

  private keep(a: EngineAutomation): void {
    const json = JSON.stringify(a.state);
    if (this.saved.get(a.id) === json) return;
    this.saved.set(a.id, json);
    this.deps.save(a.id, a.state);
  }

  // --- what is so now ---

  private holds(w: AutomationDefinition["when"]): boolean | null {
    if (!("itemId" in w) || w.type === "remote") return null;
    const k = this.deps.known(w.itemId);
    if (!k.live) return null;
    if (w.type === "reading") {
      const n = asNumber(k.live.value);
      return n === null ? null : w.is === "above" ? n > w.value : n < w.value;
    }
    const v = asYesNo(k.live.value);
    return v === null ? null : v === w.is;
  }

  /** The first check that is not so, in words; null when all are. Not known counts as not so. */
  private firstNo(checks: AutomationCheck[]): string | null {
    for (const c of checks) {
      if (c.type === "time") {
        const t = hhmm(this.deps.now());
        const inside = c.from < c.until ? t >= c.from && t < c.until : t >= c.from || t < c.until;
        if (!inside) return `Not between ${c.from} and ${c.until}`;
        continue;
      }
      if (c.type === "security") {
        if (this.deps.security?.() !== c.is) return `Security is not ${SECURITY_STATE_WORDS[c.is]}`;
        continue;
      }
      const k = this.deps.known(c.itemId);
      if (!k.live) return k.why;
      if (c.type === "reading") {
        const n = asNumber(k.live.value);
        if (n === null || !(c.is === "above" ? n > c.value : n < c.value)) return `${this.deps.label(c.itemId)} is not ${c.is} ${c.value}`;
      } else if (asYesNo(k.live.value) !== c.is) return `${this.deps.label(c.itemId)} ${this.deps.stateText(c.itemId, !c.is)}`;
    }
    return null;
  }

  /** What it did is still so (its switch shows On; pressing puts it back). */
  isOn(id: string): boolean {
    return Boolean(this.list.get(id)?.state.run);
  }

  /** The automations started by Press to Start: switches on dashboards. */
  buttons(): { id: string; name: string; enabled: boolean; on: boolean }[] {
    return [...this.list.values()].filter((a) => a.definition.when.type === "press").map((a) => ({ id: a.id, name: a.name, enabled: a.enabled, on: Boolean(a.state.run) }));
  }

  /** Its switch set on or off (or the other way): a press only when that changes anything. */
  async setButton(id: string, to: boolean | "toggle", by: string): Promise<{ ok: boolean; text: string; on: boolean }> {
    const want = to === "toggle" ? !this.isOn(id) : to;
    if (want === this.isOn(id) && this.list.get(id)?.definition.when.type === "press") return { ok: true, text: "", on: want };
    return this.press(id, by);
  }

  status(id: string): AutomationStatus | null {
    const a = this.list.get(id);
    if (!a) return null;
    const iso = (t: number | null | undefined) => (t ? new Date(t).toISOString() : null);
    const s = a.state;
    const say = (kind: AutomationStatus["kind"], at: number | null, text: string | null): AutomationStatus => ({ kind, at: iso(at), text, nextAt: iso(this.next(a)) });
    if (s.run?.ending) return say("problem", s.last?.at ?? null, s.last?.text ?? null);
    if (!a.enabled) return s.last && !s.last.ok && s.last.text.startsWith("Switched off") ? say("problem", s.last.at, s.last.text) : say("off", null, null);
    const cannot = this.cannot(a);
    if (cannot) return say("problem", null, `Cannot run: ${cannot}`);
    if (s.last && !s.last.ok) return say("problem", s.last.at, s.last.text);
    if (s.run) return say("running", s.run.startedAt, null);
    const w = a.definition.when;
    if ("forMin" in w && s.holdSince !== null && !s.fired && this.deps.now() - s.holdSince >= w.forMin * 60_000) {
      const no = this.firstNo(a.definition.onlyIf);
      if (no) return say("waiting", null, no);
    }
    return s.last ? say("ok", s.last.at, null) : say("never", null, null);
  }

  private cannot(a: EngineAutomation): string | null {
    const d = a.definition;
    if (d.when.type === "sun" && !this.deps.hasPlace()) return "no place chosen";
    for (const part of [d.when, ...d.onlyIf]) {
      if (!("itemId" in part)) continue;
      const k = this.deps.known(part.itemId);
      // A remote sleeps until it is pressed: no value from it is nothing wrong.
      if (part.type === "remote" && this.deps.exists(part.itemId)) continue;
      if (!k.live) return k.why;
    }
    return null;
  }

  private next(a: EngineAutomation): number | null {
    if (!a.enabled) return null;
    const now = this.deps.now();
    for (let add = 0; add < 8; add++) {
      const slot = this.slot(a, dayFrom(now, add));
      if (slot !== null && slot > now) return slot;
    }
    return null;
  }
}
