/**
 * Security: Arm Home, Arm Away and Disarm. What the owner chooses (Settings → Security), the words on
 * screen, and the shapes the server and the screens share. The part that decides is in
 * apps/api/src/security/engine.ts.
 */

/** Armed for a home with people in it (doors and windows), or an empty one (everything). */
export type SecurityMode = "home" | "away";

/** What Automations can use as Trigger or Condition. */
export const SECURITY_STATES = ["disarmed", "home", "away", "alarm"] as const;
export type SecurityState = (typeof SECURITY_STATES)[number];
export const SECURITY_STATE_WORDS: Record<SecurityState, string> = { disarmed: "Disarmed", home: "Armed Home", away: "Armed Away", alarm: "Alarm" };
export const SECURITY_MODE_WORDS: Record<SecurityMode, string> = { home: "Arm Home", away: "Arm Away" };

/** Items that can be a sensor here. Smoke, gas and leak alarms ("alarm") are never part of Arm / Disarm. */
export const SECURITY_SENSOR_KINDS = ["door", "motion", "binary_sensor"] as const;
export const isSecuritySensor = (kind: string): boolean => (SECURITY_SENSOR_KINDS as readonly string[]).includes(kind);
/** What the alarm can turn on. */
export const isSecuritySiren = (kind: string): boolean => kind === "switch";
export const isSecurityLight = (kind: string): boolean => kind === "switch" || kind === "light";

export type SecuritySensor = {
  itemId: string;
  /** Counts in Arm Home / Arm Away. */
  home: boolean;
  away: boolean;
  /** Gives the time to come in before the alarm (the way in). */
  wait: boolean;
};

export type SecurityConfig = {
  sensors: SecuritySensor[];
  /** Seconds: after Arm Away, and after someone comes in. */
  leaveSec: number;
  enterSec: number;
  siren: string | null;
  sirenMin: number;
  lights: string[];
  /** People who get the messages; empty = everyone. */
  to: string[];
  camera: string | null;
  /** Accounts that must type a code; null = every wall screen account. */
  askOn: string[] | null;
};

export const SECURITY_LIMITS = { sec: 300, sirenMin: 20, sensors: 200, lights: 50 } as const;
export const SECURITY_CODE = /^\d{4,8}$/;

export const emptySecurity = (): SecurityConfig => ({ sensors: [], leaveSec: 45, enterSec: 30, siren: null, sirenMin: 3, lights: [], to: [], camera: null, askOn: null });

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const ids = (v: unknown, most: number): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))].slice(0, most) : []);
const whole = (v: unknown, least: number, most: number, usual: number): number => (typeof v === "number" && Number.isInteger(v) && v >= least && v <= most ? v : usual);
const id = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Read what is kept (or sent by a screen): what makes no sense gets its usual value. `base`: what is not said stays. */
export function readSecurity(raw: unknown, base: SecurityConfig = emptySecurity()): SecurityConfig {
  const o = rec(raw);
  const seen = new Set<string>();
  const sensors = !Array.isArray(o.sensors)
    ? base.sensors
    : o.sensors.flatMap((s): SecuritySensor[] => {
        const r = rec(s);
        const itemId = id(r.itemId);
        if (!itemId || seen.has(itemId) || (r.home !== true && r.away !== true)) return [];
        seen.add(itemId);
        return [{ itemId, home: r.home === true, away: r.away === true, wait: r.wait === true }];
      }).slice(0, SECURITY_LIMITS.sensors);
  const has = (k: string) => o[k] !== undefined;
  return {
    sensors,
    leaveSec: whole(o.leaveSec, 0, SECURITY_LIMITS.sec, base.leaveSec),
    enterSec: whole(o.enterSec, 0, SECURITY_LIMITS.sec, base.enterSec),
    siren: has("siren") ? id(o.siren) : base.siren,
    sirenMin: whole(o.sirenMin, 1, SECURITY_LIMITS.sirenMin, base.sirenMin),
    lights: has("lights") ? ids(o.lights, SECURITY_LIMITS.lights) : base.lights,
    to: has("to") ? ids(o.to, 50) : base.to,
    camera: has("camera") ? id(o.camera) : base.camera,
    askOn: has("askOn") ? (Array.isArray(o.askOn) ? ids(o.askOn, 50) : null) : base.askOn,
  };
}

/** Every item Security needs. */
export const securityItemIds = (c: SecurityConfig): string[] => [...new Set([...c.sensors.map((s) => s.itemId), ...(c.siren ? [c.siren] : []), ...c.lights])];

/** Where Security is now. "leaving": the time to leave runs; "entering": the time to come in runs. */
export type SecurityPhase = "disarmed" | "leaving" | "armed" | "entering" | "alarm";

export type SecuritySensorNow = {
  id: string;
  name: string;
  kind: string;
  /** Open, motion, a person; null: no signal. */
  active: boolean | null;
  /** In words: "Closed", "No signal". */
  text: string;
  /** Counts right now (false while it is not used in this mode, or was left out). */
  used: boolean;
};

/** What a Security panel shows. */
export type SecurityNow = {
  now: string;
  phase: SecurityPhase;
  mode: SecurityMode | null;
  /** When this state began, and who made it so ("Rey, phone"). */
  since: string | null;
  by: string | null;
  /** The time to leave or to come in ends then. */
  until: string | null;
  /** How long it is in all (seconds). */
  length: number;
  /** What set it off: "Back door opened". */
  cause: { text: string; at: string } | null;
  siren: boolean;
  /** One line about a sensor without a signal, while armed. */
  silent: string | null;
  sensors: SecuritySensorNow[];
  /** This account types a code. */
  askCode: boolean;
};

/** Something in the way when arming: shown with "Arm without it". */
export type SecurityProblem = { id: string; text: string };
