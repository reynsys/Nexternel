/**
 * A second device that measures the same electricity, gas … (Rey 16/12: the supplier's and an own one). It never adds to the
 * main one: what it saw waits until the main meter reports, which then counts for that time. Only when the
 * main meter has gone silent does the waiting part count, and the main one starts afresh when it is back.
 */
import type { Used } from "./meter.js";

/** The part of it after `since` (and before `until`). */
export function clip(used: Used, since: number, until = Infinity): Used | null {
  const from = Math.max(used.from, since);
  const to = Math.min(used.to, until);
  if (to <= from) return null;
  return { from, to, amount: (used.amount * (to - from)) / (used.to - used.from) };
}

export class SecondMeter {
  private waiting: Used[] = [];

  saw(used: Used | null): void {
    if (used) this.waiting.push(used);
  }

  /** The main meter reported at `at`. `counted`: it counted the time before; else the second one did. Gives what to add. */
  mainReported(at: number, counted: boolean): Used[] {
    const out = counted ? [] : this.waiting.flatMap((u) => clip(u, 0, at) ?? []);
    this.waiting = this.waiting.flatMap((u) => clip(u, at) ?? []);
    return out;
  }

  /** The main meter is silent since `since`: everything seen after that counts. */
  takeOver(since: number): Used[] {
    const out = this.waiting.flatMap((u) => clip(u, since) ?? []);
    this.waiting = [];
    return out;
  }
}
