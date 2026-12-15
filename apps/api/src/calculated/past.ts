/**
 * The last 7 days of a new calculated reading, worked out from its readings' own history, so its chart is
 * not empty on the first day. Done once, when it is added: a later change does not rewrite the past.
 */
import { calculate, type CalcOp, type CalcWhenMissing } from "@nexternel/domain";
import type { HistoryPoint } from "../history/influx.js";

/** History for 7 days comes in steps of this length (history/influx.ts). */
export const PAST_STEP_MS = 5 * 60_000;

export type PastSource = {
  unit: string | null;
  points: HistoryPoint[];
  /** How long a value counts after it was reported. */
  holdMs: number;
};

/** One result per step in which something was reported, up to (not including) `untilMs`. */
export function pastValues(op: CalcOp, whenMissing: CalcWhenMissing, unit: string | null, sources: PastSource[], untilMs: number): { at: number; value: number }[] {
  const step = (t: number) => Math.ceil(t / PAST_STEP_MS) * PAST_STEP_MS;
  const series = sources.map((s) => s.points.map((p) => ({ at: step(Date.parse(p.t)), value: p.v })).sort((a, b) => a.at - b.at));
  const starts = series.flatMap((s) => (s.length ? [s[0]!.at] : []));
  if (!starts.length) return [];
  const next = series.map(() => 0);
  const out: { at: number; value: number }[] = [];
  for (let at = Math.min(...starts); at < untilMs; at += PAST_STEP_MS) {
    const now = series.map((s, i) => {
      while (next[i]! < s.length && s[next[i]!]!.at <= at) next[i]!++;
      const last = s[next[i]! - 1];
      return { unit: sources[i]!.unit, value: last && at - last.at <= sources[i]!.holdMs ? last.value : null };
    });
    const { value } = calculate(op, whenMissing, unit, now);
    if (value !== null) out.push({ at, value });
  }
  return out;
}
