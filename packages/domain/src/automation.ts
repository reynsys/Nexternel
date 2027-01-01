/**
 * Automations: "When … (only if …) then … afterwards …". One shape for the server that runs them and
 * the screen that makes them, and one way to put them in words, so the sentence an owner reads is
 * made from exactly what Nexternel will do.
 */
import { roomDegrees, shownText } from "./degrees.js";
import { SECURITY_STATE_WORDS, SECURITY_STATES, type SecurityState } from "./security.js";
import { clockText, homeFormat } from "./home-format.js";

export type AutomationWhen =
  /** A number passing a limit, for at least `forMin` minutes. */
  | { type: "reading"; itemId: string; is: "above" | "below"; value: number; forMin: number }
  /** A yes/no reading (door, motion, presence) being so, for at least `forMin` minutes. */
  | { type: "state"; itemId: string; is: boolean; forMin: number }
  /** A switch (or light, fan…) being turned on or off, and staying so for `forMin` minutes. */
  | { type: "switch"; itemId: string; is: boolean; forMin: number }
  /** A time ("07:00") on these days (0 = Sunday). */
  | { type: "time"; at: string; days: number[] }
  | { type: "sun"; event: "sunrise" | "sunset"; days: number[] }
  /** A press on a remote button; `press` is the remote's own word for it ("single", "button_1_double"). */
  | { type: "remote"; itemId: string; press: string }
  /** Security becoming armed, disarmed or an alarm. */
  | { type: "security"; is: SecurityState }
  /** Someone presses its Button on a dashboard (Press to Start). */
  | { type: "press" };

export type AutomationCheck =
  | { type: "time"; from: string; until: string }
  | { type: "reading"; itemId: string; is: "above" | "below"; value: number }
  /** A yes/no reading or a switch being so. */
  | { type: "state"; itemId: string; is: boolean }
  | { type: "security"; is: SecurityState };

/** What a control is set to (the parts an automation can set). */
export type AutomationChange = { on?: boolean; brightness?: number; speed?: number; target?: number; preset?: string; position?: number };

/** What an item is told. */
export type AutomationItemAction =
  | { type: "switch"; itemId: string; on: boolean }
  /** `cover`: what the owner says it is. Only blinds may be opened; a door or gate is only closed. */
  | { type: "control"; itemId: string; change: AutomationChange; cover?: "blinds" | "door" };

/**
 * A message: to the bell, and to the phones of the people it is for.
 * `to`: people (user ids); left out = everyone. `picture`: a camera whose picture goes with it.
 * `button`: one thing the person can do from the message itself (it is not done by the automation).
 */
export type AutomationNotify = { type: "notify"; text: string; to?: string[]; picture?: string; button?: AutomationItemAction };

export type AutomationAction = AutomationItemAction | AutomationNotify;

/** Who a message goes to and what goes with it: the names the words need. */
export type AutomationNames = { people?: readonly { id: string; name: string }[]; cameras?: readonly { id: string; name: string }[] };

export type AutomationAfter =
  | { type: "stay" }
  | { type: "after"; min: number }
  | { type: "at"; at: string }
  /** When the When is over, for `forMin` minutes (a remote button: when it is pressed again). `value`: the limit to come back past (numbers only). */
  | { type: "back"; value?: number; forMin: number };

export type AutomationDefinition = {
  when: AutomationWhen;
  onlyIf: AutomationCheck[];
  then: AutomationAction[];
  after: AutomationAfter;
};

export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
export const AUTOMATION_NAME_MAX = 80;
const MAX_MINUTES = 24 * 60;

/** What the words need to know of an item. */
export type AutomationItem = {
  id: string;
  name: string;
  deviceName: string;
  customName?: string | null;
  kind: string;
  unit: string | null;
  /** How far apart two temperatures are (a calculated reading): degrees.ts. */
  difference?: boolean;
};

const YES_NO_KINDS = new Set(["door", "motion", "binary_sensor", "alarm"]);
const CONTROL_KINDS = new Set(["thermostat", "light", "climate", "cover", "fan"]);

export type AutomationItemGroup = "number" | "yesno" | "switch" | "control" | "remote";
export function automationItemGroup(kind: string): AutomationItemGroup {
  if (kind === "switch") return "switch";
  if (kind === "remote") return "remote";
  if (CONTROL_KINDS.has(kind)) return "control";
  return YES_NO_KINDS.has(kind) ? "yesno" : "number";
}

/** A control that is on or off (heating has a temperature, blinds a position). */
export function controlHasOnOff(kind: string): boolean {
  return kind === "light" || kind === "fan" || kind === "climate";
}

/**
 * A part of an automation that is missing or wrong. `field` says which box (for the screen to mark it):
 * "name", "when.item", "when.press", "when.value", "when.forMin", "when.at", "when.days", "when.place",
 * "onlyIf.<n>.item|value|from|until", "then" (nothing in it), "then.<n>.item|do|value|text",
 * "then.<n>.button.item|do|value", "after.type|min|at|value|forMin". `note`: the words for under that box.
 */
export class AutomationError extends Error {
  readonly field: string | null;
  readonly note: string | null;
  constructor(message: string, field: string | null = null, note: string | null = null) {
    super(message);
    this.field = field;
    this.note = note;
  }
}

/** The part names on screen. */
export const AUTOMATION_PARTS = { when: "Trigger", onlyIf: "Conditions", then: "Actions", after: "Reset" } as const;

/** The Trigger that is a Button on a dashboard (Rey's words, 12/12/2026). */
export const PRESS_TO_START = "Press to Start";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Where a check is: the part's name on screen and the box. */
type At = { part: string; field: string };
const at = (part: string, field: string): At => ({ part, field });
const fail = (where: At, note: string): never => {
  throw new AutomationError(`${where.part}: ${note}.`, where.field, `${note.charAt(0).toUpperCase()}${note.slice(1)}.`);
};

function number(v: unknown, where: At): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? n : fail(where, "enter a number");
}
function minutes(v: unknown, where: At, least: number): number {
  const n = number(v, where);
  return !Number.isInteger(n) || n < least || n > MAX_MINUTES ? fail(where, `${least} to ${MAX_MINUTES} minutes`) : n;
}
function clock(v: unknown, where: At): string {
  return typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? fail(where, "enter a time") : v;
}
function itemId(v: unknown, where: At, what: string): string {
  return typeof v !== "string" || !v ? fail(where, `choose ${what}`) : v;
}
function days(v: unknown): number[] {
  const list = Array.isArray(v) ? ALL_DAYS.filter((d) => v.includes(d)) : [];
  return list.length ? list : fail(at(AUTOMATION_PARTS.when, "when.days"), "choose at least one day");
}
const securityState = (v: unknown, where: At): SecurityState => SECURITY_STATES.find((s) => s === v) ?? fail(where, "choose how Security is");
const side = (v: unknown): "above" | "below" => (v === "below" ? "below" : "above");

function parseWhen(raw: unknown): AutomationWhen {
  const w = rec(raw);
  const P = AUTOMATION_PARTS.when;
  switch (w.type) {
    case "reading":
      return { type: "reading", itemId: itemId(w.itemId, at(P, "when.item"), "a reading"), is: side(w.is), value: number(w.value, at(P, "when.value")), forMin: minutes(w.forMin, at(P, "when.forMin"), 0) };
    case "state":
    case "switch":
      return { type: w.type, itemId: itemId(w.itemId, at(P, "when.item"), w.type === "switch" ? "a switch" : "a reading"), is: w.is === true, forMin: minutes(w.forMin, at(P, "when.forMin"), 0) };
    case "time":
      return { type: "time", at: clock(w.at, at(P, "when.at")), days: days(w.days) };
    case "sun":
      return { type: "sun", event: w.event === "sunrise" ? "sunrise" : "sunset", days: days(w.days) };
    case "press":
      return { type: "press" };
    case "security":
      return { type: "security", is: securityState(w.is, at(P, "when.security")) };
    case "remote":
      return {
        type: "remote",
        itemId: itemId(w.itemId, at(P, "when.item"), "a remote"),
        press: typeof w.press === "string" && w.press ? w.press.slice(0, 100) : fail(at(P, "when.press"), "choose a button"),
      };
    default:
      return fail(at(P, "when.kind"), "choose what starts it");
  }
}

function parseCheck(raw: unknown, n: number): AutomationCheck {
  const c = rec(raw);
  const P = AUTOMATION_PARTS.onlyIf;
  const f = (box: string) => at(P, `onlyIf.${n}.${box}`);
  if (c.type === "time") {
    const from = clock(c.from, f("from"));
    const until = clock(c.until, f("until"));
    if (from === until) fail(f("until"), "the two times are the same");
    return { type: "time", from, until };
  }
  if (c.type === "reading") return { type: "reading", itemId: itemId(c.itemId, f("item"), "a reading"), is: side(c.is), value: number(c.value, f("value")) };
  if (c.type === "state") return { type: "state", itemId: itemId(c.itemId, f("item"), "a reading or switch"), is: c.is === true };
  if (c.type === "security") return { type: "security", is: securityState(c.is, f("security")) };
  return fail(f("kind"), "choose what to check");
}

function parseChange(raw: unknown, where: (box: string) => At): AutomationChange {
  const c = rec(raw);
  const out: AutomationChange = {};
  if (typeof c.on === "boolean") out.on = c.on;
  for (const key of ["brightness", "speed", "target", "position"] as const) if (c[key] !== undefined) out[key] = number(c[key], where("value"));
  if (typeof c.preset === "string" && c.preset) out.preset = c.preset;
  if (!Object.keys(out).length) fail(where("do"), "choose what to do");
  return out;
}

/** What a device is told: an action, or a message's button (`where` names the boxes). */
function parseItemAction(raw: unknown, where: (box: string) => At): AutomationItemAction {
  const a = rec(raw);
  if (a.type === "switch") return { type: "switch", itemId: itemId(a.itemId, where("item"), "a device"), on: a.on === true };
  if (a.type === "control") {
    const id = itemId(a.itemId, where("item"), "a device");
    const change = parseChange(a.change, where);
    const cover = a.cover === "blinds" || a.cover === "door" ? a.cover : undefined;
    if (change.position !== undefined && change.position !== 0 && cover !== "blinds") fail(where("do"), "an automation can close a door or gate, but not open it");
    return { type: "control", itemId: id, change, ...(cover ? { cover } : {}) };
  }
  return fail(where("do"), "choose what to do");
}

function parseAction(raw: unknown, n: number): AutomationAction {
  const a = rec(raw);
  const P = AUTOMATION_PARTS.then;
  if (a.type !== "notify") return parseItemAction(a, (box) => at(P, `then.${n}.${box}`));
  const text = typeof a.text === "string" ? a.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!text) fail(at(P, `then.${n}.text`), "write the message");
  const to = Array.isArray(a.to) ? [...new Set(a.to.filter((v): v is string => typeof v === "string" && v !== ""))].slice(0, 50) : [];
  const picture = typeof a.picture === "string" && a.picture ? a.picture : undefined;
  const button = a.button !== undefined && a.button !== null ? parseItemAction(a.button, (box) => at("Message button", `then.${n}.button.${box}`)) : undefined;
  return { type: "notify", text, ...(to.length ? { to } : {}), ...(picture ? { picture } : {}), ...(button ? { button } : {}) };
}

/** Read and check an automation sent by a screen or kept in the database. Throws AutomationError in plain words. */
export function parseAutomation(raw: unknown): AutomationDefinition {
  const d = rec(raw);
  const when = parseWhen(d.when);
  const onlyIf = (Array.isArray(d.onlyIf) ? d.onlyIf : []).map(parseCheck);
  const then = (Array.isArray(d.then) ? d.then : []).map(parseAction);
  if (!then.length) fail(at(AUTOMATION_PARTS.then, "then"), "add a device or a message");
  if (then.length > 50 || onlyIf.length > 20) throw new AutomationError("This automation is too long.");
  const seen = new Set<string>();
  then.forEach((a, n) => {
    if (a.type === "notify") return;
    if (seen.has(a.itemId)) fail(at(AUTOMATION_PARTS.then, `then.${n}.item`), "the same device is there twice");
    seen.add(a.itemId);
  });
  return { when, onlyIf, then, after: parseAfter(d.after, when, then) };
}

function parseAfter(raw: unknown, when: AutomationWhen, then: AutomationAction[]): AutomationAfter {
  const a = rec(raw);
  const P = AUTOMATION_PARTS.after;
  if (!then.some((t) => undoOf(t) !== null)) return { type: "stay" };
  if (a.type === "after") return { type: "after", min: minutes(a.min, at(P, "after.min"), 1) };
  if (a.type === "at") return { type: "at", at: clock(a.at, at(P, "after.at")) };
  if (a.type === "back") {
    if (when.type === "time" || when.type === "sun" || when.type === "press" || when.type === "security") fail(at(P, "after.type"), "choose a time");
    if (when.type === "remote") return { type: "back", forMin: 0 };
    const forMin = minutes(a.forMin, at(P, "after.forMin"), 0);
    if (when.type !== "reading") return { type: "back", forMin };
    const value = number(a.value, at(P, "after.value"));
    if (when.is === "above" ? value > when.value : value < when.value) fail(at(P, "after.value"), `the value cannot be ${when.is} the one in the Trigger`);
    return { type: "back", value, forMin };
  }
  return { type: "stay" };
}

export type AutomationUndo = "off" | "on" | "close" | "before";

/** What Afterwards does to an item: the opposite, close, or (heating) the setting from before. Null: nothing. */
export function undoOf(a: AutomationAction): AutomationUndo | null {
  if (a.type === "notify") return null;
  if (a.type === "switch") return a.on ? "off" : "on";
  if (a.change.position !== undefined) return a.change.position > 0 ? "close" : null;
  if (a.change.on !== undefined) return a.change.on ? "off" : "on";
  return a.change.target !== undefined || a.change.preset !== undefined ? "before" : null;
}

/** Every item an automation needs. */
export function automationItemIds(d: AutomationDefinition): string[] {
  const ids = [
    ...("itemId" in d.when ? [d.when.itemId] : []),
    ...d.onlyIf.flatMap((c) => ("itemId" in c ? [c.itemId] : [])),
    ...d.then.flatMap((a) => ("itemId" in a ? [a.itemId] : a.type === "notify" && a.button ? [a.button.itemId] : [])),
  ];
  return [...new Set(ids)];
}

// --- in words ---

/** Device and item ("Kitchen Climate Humidity"); once when both have the same name (a calculated reading). */
export function deviceItemName(deviceName: string, name: string, between = " "): string {
  return deviceName.trim().toLowerCase() === name.trim().toLowerCase() ? name : `${deviceName}${between}${name}`;
}

/** A remote's own word for a press, on screen: "button_1_double" is "Button 1 double". */
export function pressWord(press: string): string {
  const s = press.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** An item's name in a sentence: its own name when that is enough, else with its device. */
export function automationItemLabel(id: string, items: readonly AutomationItem[]): string {
  const item = items.find((i) => i.id === id);
  if (!item) return "a removed device";
  if (item.kind === "remote") return item.customName ? item.name : item.deviceName;
  const same = (n: string) => n.trim().toLowerCase() === item.name.trim().toLowerCase();
  const unique = items.filter((i) => same(i.name)).length === 1;
  const group = automationItemGroup(item.kind);
  const speaks = Boolean(item.customName) || group === "switch" || group === "control" || item.kind === "door";
  return unique && speaks ? item.name : deviceItemName(item.deviceName, item.name);
}

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function daysText(list: number[]): string {
  if (list.length === 7) return "";
  const key = [...list].sort((a, b) => a - b).join("");
  if (key === "12345") return ", Monday to Friday";
  if (key === "06") return ", Saturday and Sunday";
  return `, ${joined([1, 2, 3, 4, 5, 6, 0].filter((d) => list.includes(d)).map((d) => DAY[d]!))}`;
}
function joined(parts: string[]): string {
  return parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
const held = (min: number) => (min > 0 ? ` for ${min} min` : "");
/** A reading's value in a sentence, in the home's own unit ("70%", "21.5 °C"). */
function valueText(value: number, item: AutomationItem | undefined): string {
  return item?.unit === "%" ? `${value}%` : shownText(value, { unit: item?.unit, difference: item?.difference });
}
/** What heating is set to, in words. */
export const roomDegreesText = (celsius: number): string => `${roomDegrees(celsius)} ${homeFormat().temperature}`;

/** A yes/no item being so, in words ("is open"). */
export function stateText(kind: string | undefined, is: boolean): string {
  if (kind === "door") return is ? "is open" : "is closed";
  if (kind === "motion") return is ? "detects motion" : "detects no motion";
  if (kind === "binary_sensor") return is ? "detects a person" : "detects no person";
  if (kind === "alarm") return is ? "is detected" : "is not detected";
  return is ? "is on" : "is off";
}

export type AutomationWords = { when: string; onlyIf: string | null; then: string; after: string | null; sentence: string };

/** What one action does, in words. */
export function actionText(a: AutomationAction, items: readonly AutomationItem[], names: AutomationNames = {}): string {
  if (a.type === "notify") {
    const people = (a.to ?? []).map((id) => names.people?.find((p) => p.id === id)?.name ?? "someone removed");
    const camera = a.picture ? names.cameras?.find((c) => c.id === a.picture)?.name : undefined;
    const extras = [
      a.picture ? `a picture from ${camera ?? "a camera removed"}` : "",
      a.button ? `a button to ${actionText(a.button, items)}` : "",
    ].filter(Boolean);
    return `send “${a.text}” to ${people.length ? joined(people) : "everyone"}${extras.length ? ` with ${joined(extras)}` : ""}`;
  }
  const name = automationItemLabel(a.itemId, items);
  if (a.type === "switch") return `turn ${a.on ? "on" : "off"} ${name}`;
  const c = a.change;
  if (c.position !== undefined) return c.position === 0 ? `close ${name}` : c.position === 100 ? `open ${name}` : `set ${name} to ${c.position}% open`;
  if (c.on === false) return `turn off ${name}`;
  const to = [
    c.brightness !== undefined ? `${c.brightness}%` : "",
    c.speed !== undefined ? `${c.speed}%` : "",
    c.target !== undefined ? roomDegreesText(c.target) : "",
    c.preset ?? "",
  ].filter(Boolean);
  return to.length ? `${c.on ? "turn on" : "set"} ${name} ${c.on ? "at" : "to"} ${joined(to)}` : `turn on ${name}`;
}

const UNDO_WORDS: Record<AutomationUndo, string> = { off: "turn off", on: "turn on again", close: "close", before: "put back" };

export function describeAutomation(d: AutomationDefinition, items: readonly AutomationItem[], names: AutomationNames = {}): AutomationWords {
  const label = (id: string) => automationItemLabel(id, items);
  const value = (id: string, v: number) => valueText(v, items.find((i) => i.id === id));
  const kind = (id: string) => items.find((i) => i.id === id)?.kind;
  const w = d.when;
  const when =
    w.type === "reading"
      ? `${label(w.itemId)} is ${w.is} ${value(w.itemId, w.value)}${held(w.forMin)}`
      : w.type === "state"
        ? `${label(w.itemId)} ${stateText(kind(w.itemId), w.is)}${held(w.forMin)}`
        : w.type === "switch"
          ? w.forMin > 0
            ? `${label(w.itemId)} has been ${w.is ? "on" : "off"}${held(w.forMin)}`
            : `${label(w.itemId)} is turned ${w.is ? "on" : "off"}`
          : w.type === "time"
            ? `${clockText(w.at)}${daysText(w.days)}`
            : w.type === "remote"
              ? `“${pressWord(w.press)}” is pressed on ${label(w.itemId)}`
            : w.type === "security"
              ? `Security is ${SECURITY_STATE_WORDS[w.is]}`
            : w.type === "sun"
              ? `${w.event === "sunrise" ? "Sunrise" : "Sunset"}${daysText(w.days)}`
              : PRESS_TO_START;
  const checks = d.onlyIf.map((c) =>
    c.type === "time"
      ? `between ${clockText(c.from)} and ${clockText(c.until)}`
      : c.type === "reading"
        ? `${label(c.itemId)} is ${c.is} ${value(c.itemId, c.value)}`
        : c.type === "security"
          ? `Security is ${SECURITY_STATE_WORDS[c.is]}`
        : `${label(c.itemId)} ${stateText(kind(c.itemId), c.is)}`
  );
  const actions = d.then.map((a) => actionText(a, items, names));
  const undo = d.then.flatMap((a) => {
    const u = undoOf(a);
    return u && a.type !== "notify" ? [{ u, name: label(a.itemId) }] : [];
  });
  const f = d.after;
  const at =
    f.type === "after"
      ? `after ${f.min} min`
      : f.type === "at"
        ? `at ${clockText(f.at)}`
        : f.type === "back" && w.type === "reading"
          ? `when ${label(w.itemId)} is ${w.is === "above" ? "below" : "above"} ${value(w.itemId, f.value ?? 0)}${held(f.forMin)}`
          : f.type === "back" && (w.type === "state" || w.type === "switch")
            ? `when ${label(w.itemId)} ${stateText(kind(w.itemId), !w.is)}${held(f.forMin)}`
            : f.type === "back" && w.type === "remote"
              ? `when “${pressWord(w.press)}” is pressed again`
              : null;
  const undoText = (Object.keys(UNDO_WORDS) as AutomationUndo[])
    .map((u) => ({ u, names: undo.filter((x) => x.u === u).map((x) => x.name) }))
    .filter((x) => x.names.length)
    .map((x) => `${UNDO_WORDS[x.u]} ${joined(x.names)}`);
  const after = at && undoText.length ? `${joined(undoText)} ${at}` : null;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const start =
    w.type === "time" ? `At ${when}` : w.type === "sun" ? `At ${when.charAt(0).toLowerCase()}${when.slice(1)}` : w.type === "press" ? "When its Button is pressed" : `When ${when}`;
  const only = checks.length ? `, only if ${joined(d.onlyIf.map((c, i) => (c.type === "time" ? `it is ${checks[i]}` : checks[i]!)))}` : "";
  return {
    when,
    onlyIf: checks.length ? cap(joined(checks)) : null,
    then: cap(joined(actions)),
    after: after ? cap(after) : null,
    sentence: `${start}${only}: ${joined(actions)}.${after ? ` ${cap(after)}.` : ""}`,
  };
}
