/**
 * The one way Nexternel writes a moment in full: "Wednesday 18 November 2026, 10:37".
 * Never "Today" or "Yesterday": a screen left open, a screenshot or a wall display must still be right
 * tomorrow. Day and month names follow the screen's language; the order stays the same everywhere.
 */
export function fullDateTime(when: string | number | Date, locale?: string): string {
  return `${fullDate(when, locale)}, ${clockTime(when, locale)}`;
}

/** "Wednesday 18 November 2026". */
export function fullDate(when: string | number | Date, locale?: string): string {
  const d = new Date(when);
  const parts = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")} ${part("year")}`;
}

/** "10:37". */
export function clockTime(when: string | number | Date, locale?: string): string {
  return new Date(when).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

/** "18 Nov 2026, 10:37": the short form, where a line has little room. */
export function shortDateTime(when: string | number | Date, locale?: string): string {
  const parts = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }).formatToParts(new Date(when));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("year")}, ${clockTime(when, locale)}`;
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
