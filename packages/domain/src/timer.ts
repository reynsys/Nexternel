/** A timer on an item: on for a set time, then off by itself (server: apps/api/src/timers). */
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 24 * 60;
/** The times to choose from; any other one is typed. */
export const TIMER_CHOICES = [5, 10, 20, 30, 60, 120] as const;

/** Switches, lights and fans. Not doors, gates and blinds (they do not go "off"), nor heating (it has its own plan). */
export function canHaveTimer(kind: string, hasCommand: boolean): boolean {
  return hasCommand && (kind === "switch" || kind === "light" || kind === "fan");
}

export function isTimerMinutes(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= TIMER_MIN_MINUTES && v <= TIMER_MAX_MINUTES;
}

/** A length of time in words: "20 min", "1 h", "1 h 20 min". */
export function minutesText(min: number): string {
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}

/** What is left, short enough for a small button: "18 min", "1 h 20", and the seconds of the last minute. */
export function timeLeftText(ms: number): string {
  if (ms <= 0) return "0 s";
  if (ms < 60_000) return `${Math.ceil(ms / 1000)} s`;
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`;
}
