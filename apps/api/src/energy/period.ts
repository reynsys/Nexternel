/** Days, weeks (from the home's first day), months and years at the home, in its own time (the server's TZ). */
import { daysIntoWeek, type EnergyPeriod } from "@nexternel/domain";

export type Span = { start: number; end: number };

const pad = (n: number) => String(n).padStart(2, "0");
/** The day a moment falls on, YYYY-MM-DD. */
export function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function midnightBefore(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
export function parseDay(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const ms = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return dayOf(ms) === text ? ms : null;
}

/** The period a day is in, or the one `step` before or after it. */
export function periodOf(period: EnergyPeriod, at: number, step = 0): Span {
  const d = new Date(at);
  const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
  const t = (a: number, b: number, c: number) => new Date(a, b, c).getTime();
  if (period === "day") return { start: t(y, m, day + step), end: t(y, m, day + step + 1) };
  if (period === "week") {
    const first = day - daysIntoWeek(d.getDay()) + step * 7;
    return { start: t(y, m, first), end: t(y, m, first + 7) };
  }
  if (period === "month") return { start: t(y, m + step, 1), end: t(y, m + step + 1, 1) };
  return { start: t(y + step, 0, 1), end: t(y + step + 1, 0, 1) };
}

/** Its bars: hours of a day, days of a week or month, months of a year. */
export function barsOf(period: EnergyPeriod, span: Span): number[] {
  const out: number[] = [];
  const d = new Date(span.start);
  for (let i = 0, t = span.start; t < span.end; i++) {
    out.push(t);
    t =
      period === "day" ? t + 3_600_000
      : period === "year" ? new Date(d.getFullYear(), i + 1, 1).getTime()
      : new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime();
  }
  return out;
}

/**
 * Values of one day's hours under the same hours of another: the days the clock changes have 23 or 25.
 * An hour that is there twice counts in one bar; one the other day does not have joins the hour before it.
 */
export function underSameHours(hours: number[], values: (number | null)[], onto: number[]): (number | null)[] {
  const out: (number | null)[] = onto.map(() => null);
  const clock = onto.map((t) => new Date(t).getHours());
  hours.forEach((t, i) => {
    const v = values[i];
    if (v === null || v === undefined) return;
    const h = new Date(t).getHours();
    let at = clock.indexOf(h);
    for (let k = h - 1; at < 0 && k >= 0; k--) at = clock.indexOf(k);
    if (at >= 0) out[at] = (out[at] ?? 0) + v;
  });
  return out;
}

/** The same moment in the period before: yesterday at this time, last month on this day at this time. */
export function sameMomentBefore(period: EnergyPeriod, now: number): number {
  const d = new Date(now);
  const before = periodOf(period, now, -1);
  const clock = [d.getHours(), d.getMinutes(), d.getSeconds()] as const;
  const at =
    period === "day" ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, ...clock)
    : period === "week" ? new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7, ...clock)
    : period === "month" ? new Date(d.getFullYear(), d.getMonth() - 1, d.getDate(), ...clock)
    : new Date(d.getFullYear() - 1, d.getMonth(), d.getDate(), ...clock);
  // 31 March has no day in February: all of February then.
  return Math.min(at.getTime(), before.end);
}
