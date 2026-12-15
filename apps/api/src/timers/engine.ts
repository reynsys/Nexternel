/**
 * Timers: an item turned on for a set time ("on for 20 min"), then off by itself.
 *
 * The rules it keeps:
 * - One timer per item: a new time replaces the one before.
 * - The timer is kept before anything is switched, so a restart never leaves an item on for good. Its time
 *   passed while Nexternel was off: the item is turned off at the start.
 * - Turned off by anyone or anything: the timer ends with it.
 * - Turning off that gets no answer is tried again every minute for a day, and the bell says so.
 *
 * Everything outside (clock, database, devices, bell) comes in through TimerDeps, so tests drive time.
 */
import { minutesText } from "@nexternel/domain";
import type { Known } from "../automations/engine.js";
import { OFF_AGAIN_FOR_MS, OFF_AGAIN_MS, tryTimes, TRIES } from "../automations/tries.js";

/** After a start the devices first have to connect before one counts as not answering. */
export const START_WAIT_MS = 2 * 60_000;
const CLOCK_JUMP_MS = 60_000;

export type SwitchTimer = {
  itemId: string;
  endAt: number;
  setAt: number;
  who: string;
  /** Since when the item is known to be on (null: still turning on). */
  onAt: number | null;
  /** Turning off got no answer: since when, when to try again, and why. */
  ending: { since: number; next: number; why: string } | null;
};

export type TimerDeps = {
  now(): number;
  wait(ms: number): Promise<void>;
  known(itemId: string): Known;
  exists(itemId: string): boolean;
  /** Turn the item on or off; done only when the device confirms it. */
  turn(itemId: string, on: boolean, who: string): Promise<void>;
  save(timer: SwitchTimer): void;
  forget(itemId: string): void;
  changed(): void;
  log(itemId: string, text: string, who: string | null): void;
  warn(itemId: string, title: string, body: string): void;
};

/** What screens show of a timer. */
export type TimerShown = { itemId: string; endAt: string; problem: string | null };

const WHO = "Timer";

const isOn = (k: Known): boolean | null => {
  const v = k.live?.value;
  const on = v && typeof v === "object" ? (v as { on?: unknown }).on : v;
  return typeof on === "boolean" ? on : null;
};

export class TimerEngine {
  private timers = new Map<string, SwitchTimer>();
  /** Items being turned off by their timer right now. */
  private busy = new Set<string>();
  /** Set since this start: these move with a clock that is put right (a Raspberry Pi soon after starting). */
  private setHere = new Set<string>();
  private readonly startedAt: number;
  private lastTick: number;

  constructor(
    private deps: TimerDeps,
    kept: SwitchTimer[] = []
  ) {
    this.startedAt = this.lastTick = deps.now();
    // Nexternel stopped while one was turning on: it may be on, so its time counts.
    for (const t of kept) this.timers.set(t.itemId, { ...t, onAt: t.onAt ?? t.setAt });
  }

  list(): TimerShown[] {
    return [...this.timers.values()].map((t) => ({ itemId: t.itemId, endAt: new Date(t.endAt).toISOString(), problem: t.ending?.why ?? null }));
  }

  until(itemId: string): number | null {
    return this.timers.get(itemId)?.endAt ?? null;
  }

  /** On for this long from now; turned on first when it is not on. Throws when it does not come on. */
  async set(itemId: string, minutes: number, who: string): Promise<void> {
    const before = this.timers.get(itemId);
    const now = this.deps.now();
    const on = isOn(this.deps.known(itemId)) === true;
    const timer: SwitchTimer = { itemId, endAt: now + minutes * 60_000, setAt: now, who, onAt: on ? now : null, ending: null };
    this.put(timer);
    if (!on) {
      try {
        await this.deps.turn(itemId, true, who);
      } catch (err) {
        // The timer that was running goes on; a newer one is not touched.
        if (this.timers.get(itemId) === timer) {
          if (before) this.put(before);
          else this.drop(itemId);
        }
        throw err;
      }
      if (this.timers.get(itemId) !== timer) return;
      timer.onAt = this.deps.now();
      this.deps.save(timer);
    }
    this.deps.log(itemId, `timer ${minutesText(minutes)}, until ${hhmm(timer.endAt)}`, who);
  }

  /** The item stays as it is. */
  cancel(itemId: string, who: string): boolean {
    if (!this.timers.has(itemId)) return false;
    this.drop(itemId);
    this.deps.log(itemId, "timer removed, stays on", who);
    return true;
  }

  /** The item reported its value. */
  heard(itemId: string): void {
    const t = this.timers.get(itemId);
    if (!t || t.onAt === null || this.busy.has(itemId)) return;
    const k = this.deps.known(itemId);
    // Only a report newer than the turning on tells anything (after a restart an older value comes first).
    if (k.live && k.live.fresh && k.live.at > t.onAt && isOn(k) === false) this.drop(itemId);
  }

  /** Called every second. */
  tick(): void {
    const now = this.deps.now();
    const jump = now - this.lastTick;
    this.lastTick = now;
    for (const t of [...this.timers.values()]) {
      if (Math.abs(jump) > CLOCK_JUMP_MS && this.setHere.has(t.itemId)) {
        t.endAt += jump;
        t.setAt += jump;
        if (t.onAt !== null) t.onAt += jump;
        this.put(t);
      }
      if (this.busy.has(t.itemId) || t.onAt === null) continue;
      if (!this.deps.exists(t.itemId)) {
        this.drop(t.itemId);
        continue;
      }
      if (now < (t.ending?.next ?? t.endAt)) continue;
      if (!this.deps.known(t.itemId).live && now - this.startedAt < START_WAIT_MS) continue;
      void this.end(t);
    }
  }

  private async end(t: SwitchTimer): Promise<void> {
    const { itemId } = t;
    this.busy.add(itemId);
    const problem = await tryTimes(() => this.deps.turn(itemId, false, WHO), this.deps.wait, t.ending ? 1 : TRIES);
    this.busy.delete(itemId);
    // Meanwhile a new time was chosen, or it was told to stay on.
    if (this.timers.get(itemId) !== t) return this.heard(itemId);
    if (!problem) return this.drop(itemId);
    const now = this.deps.now();
    if (!t.ending) this.deps.warn(itemId, "still on after its timer", `${problem}. Trying again every minute.`);
    const since = t.ending?.since ?? now;
    if (now - since >= OFF_AGAIN_FOR_MS) {
      this.deps.warn(itemId, "not turned off by its timer", `${problem}. Tried for 24 hours.`);
      return this.drop(itemId);
    }
    t.ending = { since, next: now + OFF_AGAIN_MS, why: problem.replace(/\. Tried \d+ times$/, "") };
    this.put(t);
    // It may have been turned off by hand while this was trying.
    this.heard(itemId);
  }

  private put(t: SwitchTimer): void {
    if (this.timers.get(t.itemId) !== t) this.setHere.add(t.itemId);
    this.timers.set(t.itemId, t);
    this.deps.save(t);
    this.deps.changed();
  }

  private drop(itemId: string): void {
    this.timers.delete(itemId);
    this.setHere.delete(itemId);
    this.deps.forget(itemId);
    this.deps.changed();
  }
}

const hhmm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
