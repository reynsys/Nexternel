import { dateWords, daysIntoWeek, numberDate } from "@nexternel/domain";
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
  return dateWords({ weekday: part("weekday"), day: part("day"), month: part("month") });
}

/** "16/12/2026", in the home's order (Settings → General). */
export const numberDay = numberDate;

/** The month's squares, from the home's first day of the week; null = before the 1st. */
export function monthCells(year: number, month: number): (number | null)[] {
  const before = daysIntoWeek(new Date(year, month, 1).getDay());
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

/** A name too long for the room beside the date: then every day's names go under its date. */
export const namesUnderDate = (list: [string, CalendarEntry[]][], px: number, textScale = 1) =>
  list.some(([, entries]) => entries.some((e) => e.label.length * LETTER_PX * textScale + NAME_EXTRA_PX > px));

/** The days that fit in `lines` lines with every name whole: fewer days rather than cut names. */
export function daysThatFit(list: [string, CalendarEntry[]][], lines: number, px: number, textScale = 1, dateLines = 0): [string, CalendarEntry[]][] {
  let left = lines;
  const out: [string, CalendarEntry[]][] = [];
  for (const day of list) {
    left -= dateLines + linesForNames(day[1].map((e) => e.label), px, textScale);
    if (left < 0) break;
    out.push(day);
  }
  return out;
}

/** One kind of thing in the Calendar (a bin, say): a column in the table and a name in the legend. */
export type CalendarKind = { key: string; label: string; colour: string | null };
const MAX_KINDS = 6;
export const kindKey = (source: string, label: string) => `${source} ${label}`;

/**
 * The kinds the sources bring, each source's in its own order; null when a table of dots would not be
 * clear: nothing there, too many kinds, or two in the same colour.
 */
export function calendarKinds(sources: readonly CalendarSource[]): CalendarKind[] | null {
  const kinds: CalendarKind[] = [];
  for (const s of sources) {
    const own: CalendarKind[] = [];
    for (const [, entries] of daysFrom(entriesByDay([s]), "", Infinity)) {
      entries.forEach((e, i) => {
        if (own.some((k) => k.label === e.label)) return;
        // No single day may hold them all: a new one goes before the first known one that follows it on its day.
        const next = own.findIndex((k) => entries.slice(i + 1).some((x) => x.label === k.label));
        own.splice(next < 0 ? own.length : next, 0, { key: kindKey(s.id, e.label), label: e.label, colour: e.colour });
      });
      if (kinds.length + own.length > MAX_KINDS) return null;
    }
    kinds.push(...own);
  }
  const colours = new Set(kinds.map((k) => k.colour?.toLowerCase() ?? null));
  return kinds.length && colours.size === kinds.length ? kinds : null;
}

export const LINE_PX = 24;
/** The table, at Normal text size: a row, the date, a kind's column, a line of the legend. */
export const ROW_PX = 28;
export const DATE_PX = 86;
export const KIND_PX = 26;
export const LEGEND_LINE_PX = 20;
/** Space and line around the part beside the month. */
const SIDE_EXTRA_PX = 17;
/** The part beside the month never takes more than this. */
const SIDE_MAX = 0.5;
/** A day with its dots needs this much; the day names a little less. */
const WEEK_PX = 30;
/** A warning's icon and space, and one of its lines. */
const WARN_ICON_PX = 28;
const WARN_LINE_PX = 19;

export type CalendarPlan = {
  /** The days beside the month (a wide, low tile), else under it. */
  side: boolean;
  /** Width of the part beside the month. */
  sidePx: number;
  /** Dots in a table with a legend, else each day with its names. */
  table: boolean;
  /** Rows of the table, or lines of names. */
  lines: number;
};

/**
 * How the month and the days share the tile. Beside the month the table takes only the width it needs;
 * under it, as many rows as the month leaves room for. Where a table has no room for two days, names.
 */
export function calendarPlan(o: { width: number; height: number; weeks: number; kinds: readonly CalendarKind[] | null; problems: readonly string[]; textScale?: number }): CalendarPlan {
  const scale = Math.max(1, o.textScale ?? 1);
  const side = o.width >= 440 && o.width > o.height * 1.5;
  const room = side ? o.height - 20 : o.height - 32 - (o.weeks + 1) * WEEK_PX;
  const warnPx = (px: number) =>
    o.problems.reduce((sum, p) => sum + Math.ceil((p.length * LETTER_PX * scale) / Math.max(1, px - WARN_ICON_PX)) * WARN_LINE_PX * scale, 0);
  const half = o.width * SIDE_MAX;

  if (o.kinds) {
    const names = o.kinds.map((k) => k.label);
    const tablePx = (DATE_PX + names.length * KIND_PX) * scale;
    const widestName = Math.max(...names.map((n) => n.length)) * LETTER_PX * scale + NAME_EXTRA_PX;
    const sidePx = Math.ceil(Math.min(half, Math.max(tablePx, widestName) + SIDE_EXTRA_PX));
    const px = side ? sidePx - SIDE_EXTRA_PX : o.width - 16;
    const legendPx = linesForNames(names, px, scale) * LEGEND_LINE_PX * scale + 8;
    const rows = Math.min(side ? 6 : 4, Math.floor((room - legendPx - warnPx(px)) / (ROW_PX * scale)));
    if (tablePx <= px && widestName <= px && rows >= 2) return { side, sidePx, table: true, lines: rows };
  }
  const px = side ? half - SIDE_EXTRA_PX : o.width - 16;
  const fit = Math.floor((room - warnPx(px)) / (LINE_PX * scale));
  return { side, sidePx: Math.ceil(half), table: false, lines: side ? Math.max(1, Math.min(6, fit)) : Math.max(0, Math.min(4, fit)) };
}
