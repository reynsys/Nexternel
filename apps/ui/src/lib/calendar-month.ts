import type { CalendarEntry, CalendarSource } from "../api";

/** The Calendar panel's days. A day is text ("2026-12-16"), so no clock or time zone can move it. */
const two = (n: number) => String(n).padStart(2, "0");
export const dayKey = (year: number, month: number, day: number) => `${year}-${two(month + 1)}-${two(day)}`;
export const dayOf = (d: Date) => dayKey(d.getFullYear(), d.getMonth(), d.getDate());

/** "Wed 16 Dec", in the screen's language. */
export function shortDay(day: string, locale?: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const parts = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).formatToParts(new Date(y!, m! - 1, d!, 12));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}

/** The month's squares, Monday first; null = before the 1st. */
export function monthCells(year: number, month: number): (number | null)[] {
  const before = (new Date(year, month, 1).getDay() + 6) % 7;
  return [...Array<null>(before).fill(null), ...Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => i + 1)];
}

/** Every source's entries by day. */
export function entriesByDay(sources: readonly CalendarSource[]): Map<string, CalendarEntry[]> {
  const days = new Map<string, CalendarEntry[]>();
  for (const s of sources) for (const e of s.entries) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  return days;
}

/** The days with something on them from `from` on, at most `count`. */
export function daysFrom(days: Map<string, CalendarEntry[]>, from: string, count: number): [string, CalendarEntry[]][] {
  return [...days].filter(([d]) => d >= from).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, count);
}

/** Room of one letter at Normal text size, a little more than needed, so a name is never cut. */
const LETTER_PX = 7.8;
/** A name's dot and the space after it. */
const NAME_EXTRA_PX = 22;

/** Lines these names take side by side in `px`, each name whole. */
export function linesForNames(names: readonly string[], px: number, textScale = 1): number {
  let lines = 1;
  let used = 0;
  for (const n of names) {
    const w = n.length * LETTER_PX * textScale + NAME_EXTRA_PX;
    if (used && used + w > px) {
      lines++;
      used = 0;
    }
    used += w;
  }
  return lines;
}

/** The days that fit in `lines` lines with every name whole: fewer days rather than cut names. */
export function daysThatFit(list: [string, CalendarEntry[]][], lines: number, px: number, textScale = 1): [string, CalendarEntry[]][] {
  let left = lines;
  const out: [string, CalendarEntry[]][] = [];
  for (const day of list) {
    left -= linesForNames(day[1].map((e) => e.label), px, textScale);
    if (left < 0) break;
    out.push(day);
  }
  return out;
}

export const LINE_PX = 24;
/** A day with its dots needs this much; the day names a little less. */
const WEEK_PX = 30;

/**
 * How the month and the list of days share the tile: side by side in a wide, low one, else the list
 * under the month with as many lines as the month leaves room for.
 */
export function calendarLayout(o: { width: number; height: number; weeks: number; problems: number; textScale?: number }): { side: boolean; lines: number } {
  const line = LINE_PX * Math.max(1, o.textScale ?? 1);
  const warn = o.problems * 2 * line;
  if (o.width >= 440 && o.width > o.height * 1.5) return { side: true, lines: Math.max(1, Math.min(6, Math.floor((o.height - 20 - warn) / line))) };
  const left = o.height - 32 - warn - (o.weeks + 1) * WEEK_PX;
  return { side: false, lines: Math.max(0, Math.min(4, Math.floor(left / line))) };
}
