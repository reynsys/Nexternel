import { dateWords, timeText } from "@nexternel/domain";

/**
 * The one way Nexternel writes a moment in full: "Wednesday 18 November 2026, 10:37".
 * Never "Today" or "Yesterday": a screen left open, a screenshot or a wall display must still be right
 * tomorrow. Day and month names follow the screen's language; the order and the clock are the home's (Settings → General).
 */
export function fullDateTime(when: string | number | Date, locale?: string): string {
  return `${fullDate(when, locale)}, ${clockTime(when)}`;
}

/** "Wednesday 18 November 2026". */
export function fullDate(when: string | number | Date, locale?: string, year = true): string {
  const d = new Date(when);
  const parts = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return dateWords({ weekday: part("weekday"), day: part("day"), month: part("month"), year: year ? part("year") : undefined });
}

/** "10:37", or "10:37 am" where the home has a 12-hour clock. */
export function clockTime(when: string | number | Date): string {
  return timeText(when);
}

/** "18 Nov 2026"; `year` false: "18 Nov". */
export function shortDate(when: string | number | Date, year = true, locale?: string): string {
  const parts = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).formatToParts(new Date(when));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return dateWords({ day: part("day"), month: part("month"), year: year ? part("year") : undefined });
}

/** "18 Nov 2026, 10:37": the short form, where a line has little room. */
export function shortDateTime(when: string | number | Date, locale?: string): string {
  return `${shortDate(when, true, locale)}, ${clockTime(when)}`;
}

/**
 * The one way Nexternel says when something last happened: "Just now", "5 min ago", and from one hour on
 * the moment itself ("18 Nov 2026, 10:37"), never "3 h ago" or "2 days ago".
 */
export function sinceText(when: string | number | Date, now: number = Date.now(), locale?: string): string {
  const minutes = Math.floor((now - new Date(when).getTime()) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  return shortDateTime(when, locale);
}
