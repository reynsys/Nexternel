/**
 * From a meter's readings to what was used. Only what was USED is kept, never the meter's own number, so
 * a new meter, or one that starts again at zero, can never make a negative or a giant bar.
 *
 * Meters come in three sorts: a total so far, a total that starts again every midnight, and only the power
 * now (W). The first two are handled alike: a lower number means the counting started again.
 */

/** Use is kept per half hour. */
export const SLOT_MS = 30 * 60_000;

export type MeterState = { value: number; at: number };
/** Something used between two moments; below zero: sent out (power only). */
export type Used = { from: number; to: number; amount: number };

export type CounterRules = {
  /** More than this in an hour is not use but another meter or a wrong reading. */
  maxPerHour: number;
  /** The last midnight at the home before this moment. */
  midnight(at: number): number;
};

const HOUR = 3_600_000;

export function counterStep(prev: MeterState | null, next: MeterState, rules: CounterRules): { used: Used | null; state: MeterState } {
  if (!prev || next.at <= prev.at) return { used: null, state: prev && next.at <= prev.at ? prev : next };
  const room = (from: number) => rules.maxPerHour * ((next.at - from) / HOUR + 0.05);
  const more = next.value - prev.value;
  if (more >= 0) {
    const used = more > 0 && more <= room(prev.at) ? { from: prev.at, to: next.at, amount: more } : null;
    return { used, state: next };
  }
  // A hair lower: the meter corrected itself. What it counted before stands.
  if (-more <= Math.min(0.5, prev.value * 0.01)) return { used: null, state: prev };
  // Started again: at midnight, or a moment ago. What it shows now has been used since.
  const midnight = rules.midnight(next.at);
  const from = prev.at < midnight ? midnight : prev.at;
  const used = next.value > 0 && next.value <= room(from) && next.at > from ? { from, to: next.at, amount: next.value } : null;
  return { used, state: next };
}

/** Power in kW: the last one held until now, unless the meter was silent for longer than `holdMs`. */
export function powerStep(prev: MeterState | null, next: MeterState, holdMs: number): { used: Used | null; state: MeterState } {
  if (!prev || next.at <= prev.at) return { used: null, state: prev && next.at <= prev.at ? prev : next };
  const amount = next.at - prev.at <= holdMs ? (prev.value * (next.at - prev.at)) / HOUR : 0;
  return { used: amount ? { from: prev.at, to: next.at, amount } : null, state: next };
}

/** Put it in its half hours, evenly over the time it was used in. Gives [start of the half hour, amount]. */
export function spread(used: Used): [number, number][] {
  const out: [number, number][] = [];
  const whole = used.to - used.from;
  for (let slot = Math.floor(used.from / SLOT_MS) * SLOT_MS; slot < used.to; slot += SLOT_MS) {
    const ms = Math.min(used.to, slot + SLOT_MS) - Math.max(used.from, slot);
    if (ms > 0) out.push([slot, (used.amount * ms) / whole]);
  }
  return out;
}
