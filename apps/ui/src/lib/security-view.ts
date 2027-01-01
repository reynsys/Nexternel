/** What a Security panel says, from what the server tells. */
import { SECURITY_MODE_WORDS, SECURITY_STATE_WORDS, type SecurityNow, type SecuritySensorNow } from "@nexternel/domain";

export type SecurityTone = "off" | "on" | "warn" | "alarm";

export const minuteSecond = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Whole seconds left at `serverNow` (never below 0). */
export const secondsLeft = (until: string | null, serverNow: number) => (until ? Math.max(0, Math.ceil((new Date(until).getTime() - serverNow) / 1000)) : 0);

export function securityTone(n: SecurityNow): SecurityTone {
  if (n.phase === "alarm") return "alarm";
  if (n.phase === "disarmed") return "off";
  return n.phase === "armed" && !n.silent ? "on" : "warn";
}

export function securityTitle(n: SecurityNow, left: number): string {
  if (n.phase === "disarmed") return "Disarmed";
  if (n.phase === "alarm") return "Alarm";
  if (n.phase === "leaving") return `Leaving ${minuteSecond(left)}`;
  if (n.phase === "entering") return `Coming in ${minuteSecond(left)}`;
  return n.mode ? SECURITY_STATE_WORDS[n.mode] : "Armed";
}

/** The line under it. `moment` writes a time: "08:12", or with its date when that is another day. */
export function securityLine(n: SecurityNow, moment: (iso: string) => string): string {
  if (n.phase === "leaving") return [n.mode && SECURITY_MODE_WORDS[n.mode], n.by].filter(Boolean).join(" · ");
  if (n.phase === "entering" || n.phase === "alarm") {
    const cause = n.cause ? `${n.cause.text} · ${moment(n.cause.at)}` : "";
    return [cause, n.phase === "alarm" && n.siren ? "siren on" : ""].filter(Boolean).join(" · ");
  }
  if (n.silent) return n.silent;
  return n.since ? [`Since ${moment(n.since)}`, n.by].filter(Boolean).join(" · ") : "";
}

/** How a sensor's state is shown: wanting attention, plain, or not counting now. */
export function sensorTone(s: SecuritySensorNow, n: Pick<SecurityNow, "phase">): "alarm" | "warn" | "plain" | "unused" {
  if (!s.used) return "unused";
  if (s.active === null) return "warn";
  if (!s.active) return "plain";
  if (n.phase === "alarm") return "alarm";
  return s.kind === "door" ? "warn" : "plain";
}

/** Open doors and silent sensors first, so they are seen without scrolling; the rest as chosen in Settings. */
export function sensorOrder(n: SecurityNow): SecuritySensorNow[] {
  const rank = { alarm: 0, warn: 1, plain: 2, unused: 3 } as const;
  return n.sensors.map((s, i) => ({ s, i, r: rank[sensorTone(s, n)] })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s);
}
