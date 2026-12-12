/**
 * Automations: "When … (only if …) then … afterwards …". One shape for the server that runs them and
 * the screen that makes them, and one way to put them in words, so the sentence an owner reads is
 * made from exactly what Nexternel will do.
 */

export type AutomationWhen =
  /** A number passing a limit, for at least `forMin` minutes. */
  | { type: "reading"; itemId: string; is: "above" | "below"; value: number; forMin: number }
  /** A yes/no reading (door, motion, presence) being so, for at least `forMin` minutes. */
  | { type: "state"; itemId: string; is: boolean; forMin: number }
  /** A switch (or light, fan…) being turned on or off, and staying so for `forMin` minutes. */
  | { type: "switch"; itemId: string; is: boolean; forMin: number }
  /** A time ("07:00") on these days (0 = Sunday). */
  | { type: "time"; at: string; days: number[] }
  | { type: "sun"; event: "sunrise" | "sunset"; days: number[] };

export type AutomationCheck =
  | { type: "time"; from: string; until: string }
  | { type: "reading"; itemId: string; is: "above" | "below"; value: number }
  /** A yes/no reading or a switch being so. */
  | { type: "state"; itemId: string; is: boolean };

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
  /** When the When is over, for `forMin` minutes. `value`: the limit to come back past (numbers only). */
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
};

const YES_NO_KINDS = new Set(["door", "motion", "binary_sensor"]);
const CONTROL_KINDS = new Set(["thermostat", "light", "climate", "cover", "fan"]);

export type AutomationItemGroup = "number" | "yesno" | "switch" | "control";
export function automationItemGroup(kind: string): AutomationItemGroup {
  if (kind === "switch") return "switch";
  if (CONTROL_KINDS.has(kind)) return "control";
  return YES_NO_KINDS.has(kind) ? "yesno" : "number";
}

/** A control that is on or off (heating has a temperature, blinds a position). */
export function controlHasOnOff(kind: string): boolean {
  return kind === "light" || kind === "fan" || kind === "climate";
}

export class AutomationError extends Error {}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function number(v: unknown, what: string): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  if (!Number.isFinite(n)) throw new AutomationError(`${what}: enter a number.`);
  return n;
}
function minutes(v: unknown, what: string, least: number): number {
  const n = number(v, what);
  if (!Number.isInteger(n) || n < least || n > MAX_MINUTES) throw new AutomationError(`${what}: ${least} to ${MAX_MINUTES} minutes.`);
  return n;
}
function clock(v: unknown, what: string): string {
  if (typeof v !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new AutomationError(`${what}: enter a time.`);
  return v;
}
function itemId(v: unknown, what: string): string {
  if (typeof v !== "string" || !v) throw new AutomationError(`${what}: choose an item.`);
  return v;
}
function days(v: unknown): number[] {
  const list = Array.isArray(v) ? ALL_DAYS.filter((d) => v.includes(d)) : [];
  if (!list.length) throw new AutomationError("When: choose at least one day.");
  return list;
}
const side = (v: unknown): "above" | "below" => (v === "below" ? "below" : "above");

function parseWhen(raw: unknown): AutomationWhen {
  const w = rec(raw);
  switch (w.type) {
    case "reading":
      return { type: "reading", itemId: itemId(w.itemId, "When"), is: side(w.is), value: number(w.value, "When, value"), forMin: minutes(w.forMin, "When, for", 0) };
    case "state":
    case "switch":
      return { type: w.type, itemId: itemId(w.itemId, "When"), is: w.is === true, forMin: minutes(w.forMin, "When, for", 0) };
    case "time":
      return { type: "time", at: clock(w.at, "When"), days: days(w.days) };
    case "sun":
      return { type: "sun", event: w.event === "sunrise" ? "sunrise" : "sunset", days: days(w.days) };
    default:
      throw new AutomationError("When: choose what starts it.");
  }
}

function parseCheck(raw: unknown): AutomationCheck {
  const c = rec(raw);
  if (c.type === "time") {
    const from = clock(c.from, "Only if, from");
    const until = clock(c.until, "Only if, until");
    if (from === until) throw new AutomationError("Only if: the two times are the same.");
    return { type: "time", from, until };
  }
  if (c.type === "reading") return { type: "reading", itemId: itemId(c.itemId, "Only if"), is: side(c.is), value: number(c.value, "Only if, value") };
  if (c.type === "state") return { type: "state", itemId: itemId(c.itemId, "Only if"), is: c.is === true };
  throw new AutomationError("Only if: choose what to check.");
}

function parseChange(raw: unknown): AutomationChange {
  const c = rec(raw);
  const out: AutomationChange = {};
  if (typeof c.on === "boolean") out.on = c.on;
  for (const key of ["brightness", "speed", "target", "position"] as const) if (c[key] !== undefined) out[key] = number(c[key], "Then, value");
  if (typeof c.preset === "string" && c.preset) out.preset = c.preset;
  if (!Object.keys(out).length) throw new AutomationError("Then: choose what to do.");
  return out;
}

function parseItemAction(raw: unknown): AutomationItemAction {
  const a = rec(raw);
  if (a.type === "switch") return { type: "switch", itemId: itemId(a.itemId, "Then"), on: a.on === true };
  if (a.type === "control") {
    const change = parseChange(a.change);
    const cover = a.cover === "blinds" || a.cover === "door" ? a.cover : undefined;
    if (change.position !== undefined && change.position !== 0 && cover !== "blinds") {
      throw new AutomationError("An automation can close a door or gate, but not open it.");
    }
    return { type: "control", itemId: itemId(a.itemId, "Then"), change, ...(cover ? { cover } : {}) };
  }
  throw new AutomationError("Then: choose what to do.");
}

function parseAction(raw: unknown): AutomationAction {
  const a = rec(raw);
  if (a.type !== "notify") return parseItemAction(a);
  const text = typeof a.text === "string" ? a.text.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (!text) throw new AutomationError("Then: write the message.");
  const to = Array.isArray(a.to) ? [...new Set(a.to.filter((v): v is string => typeof v === "string" && v !== ""))].slice(0, 50) : [];
  const picture = typeof a.picture === "string" && a.picture ? a.picture : undefined;
  let button: AutomationItemAction | undefined;
  if (a.button !== undefined && a.button !== null) {
    try {
      button = parseItemAction(a.button);
    } catch (err) {
      throw err instanceof AutomationError ? new AutomationError(err.message.replace(/^Then/, "Message button")) : err;
    }
  }
  return { type: "notify", text, ...(to.length ? { to } : {}), ...(picture ? { picture } : {}), ...(button ? { button } : {}) };
}

/** Read and check an automation sent by a screen or kept in the database. Throws AutomationError in plain words. */
export function parseAutomation(raw: unknown): AutomationDefinition {
  const d = rec(raw);
  const when = parseWhen(d.when);
  const onlyIf = (Array.isArray(d.onlyIf) ? d.onlyIf : []).map(parseCheck);
  const then = (Array.isArray(d.then) ? d.then : []).map(parseAction);
  if (!then.length) throw new AutomationError("Then: add an item or a message.");
  if (then.length > 50 || onlyIf.length > 20) throw new AutomationError("This automation is too long.");
  const used = then.flatMap((a) => (a.type === "notify" ? [] : [a.itemId]));
  if (new Set(used).size !== used.length) throw new AutomationError("Then: the same item is there twice.");
  return { when, onlyIf, then, after: parseAfter(d.after, when, then) };
}

function parseAfter(raw: unknown, when: AutomationWhen, then: AutomationAction[]): AutomationAfter {
  const a = rec(raw);
  if (!then.some((t) => undoOf(t) !== null)) return { type: "stay" };
  if (a.type === "after") return { type: "after", min: minutes(a.min, "Afterwards", 1) };
  if (a.type === "at") return { type: "at", at: clock(a.at, "Afterwards") };
  if (a.type === "back") {
    if (when.type === "time" || when.type === "sun") throw new AutomationError("Afterwards: choose a time.");
    const forMin = minutes(a.forMin, "Afterwards, for", 0);
    if (when.type !== "reading") return { type: "back", forMin };
    const value = number(a.value, "Afterwards, value");
    if (when.is === "above" ? value > when.value : value < when.value) {
      throw new AutomationError(`Afterwards: the value cannot be ${when.is} ${when.value}.`);
    }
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

/** An item's name in a sentence: its own name when that is enough, else with its device. */
export function automationItemLabel(id: string, items: readonly AutomationItem[]): string {
  const item = items.find((i) => i.id === id);
  if (!item) return "a removed item";
  const same = (n: string) => n.trim().toLowerCase() === item.name.trim().toLowerCase();
  const unique = items.filter((i) => same(i.name)).length === 1;
  const group = automationItemGroup(item.kind);
  const speaks = Boolean(item.customName) || group === "switch" || group === "control" || item.kind === "door";
  return unique && speaks ? item.name : `${item.deviceName} ${item.name}`;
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
const unitText = (unit: string | null | undefined) => (unit ? (unit === "%" ? "%" : ` ${unit}`) : "");

/** A yes/no item being so, in words ("is open"). */
export function stateText(kind: string | undefined, is: boolean): string {
  if (kind === "door") return is ? "is open" : "is closed";
  if (kind === "motion") return is ? "detects motion" : "detects no motion";
  if (kind === "binary_sensor") return is ? "detects a person" : "detects no person";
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
    c.target !== undefined ? `${c.target} °C` : "",
    c.preset ?? "",
  ].filter(Boolean);
  return to.length ? `${c.on ? "turn on" : "set"} ${name} ${c.on ? "at" : "to"} ${joined(to)}` : `turn on ${name}`;
}

const UNDO_WORDS: Record<AutomationUndo, string> = { off: "turn off", on: "turn on again", close: "close", before: "put back" };

export function describeAutomation(d: AutomationDefinition, items: readonly AutomationItem[], names: AutomationNames = {}): AutomationWords {
  const label = (id: string) => automationItemLabel(id, items);
  const unit = (id: string) => unitText(items.find((i) => i.id === id)?.unit);
  const kind = (id: string) => items.find((i) => i.id === id)?.kind;
  const w = d.when;
  const when =
    w.type === "reading"
      ? `${label(w.itemId)} is ${w.is} ${w.value}${unit(w.itemId)}${held(w.forMin)}`
      : w.type === "state"
        ? `${label(w.itemId)} ${stateText(kind(w.itemId), w.is)}${held(w.forMin)}`
        : w.type === "switch"
          ? w.forMin > 0
            ? `${label(w.itemId)} has been ${w.is ? "on" : "off"}${held(w.forMin)}`
            : `${label(w.itemId)} is turned ${w.is ? "on" : "off"}`
          : w.type === "time"
            ? `${w.at}${daysText(w.days)}`
            : `${w.event === "sunrise" ? "Sunrise" : "Sunset"}${daysText(w.days)}`;
  const checks = d.onlyIf.map((c) =>
    c.type === "time"
      ? `between ${c.from} and ${c.until}`
      : c.type === "reading"
        ? `${label(c.itemId)} is ${c.is} ${c.value}${unit(c.itemId)}`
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
        ? `at ${f.at}`
        : f.type === "back" && w.type === "reading"
          ? `when ${label(w.itemId)} is ${w.is === "above" ? "below" : "above"} ${f.value}${unit(w.itemId)}${held(f.forMin)}`
          : f.type === "back" && (w.type === "state" || w.type === "switch")
            ? `when ${label(w.itemId)} ${stateText(kind(w.itemId), !w.is)}${held(f.forMin)}`
            : null;
  const undoText = (Object.keys(UNDO_WORDS) as AutomationUndo[])
    .map((u) => ({ u, names: undo.filter((x) => x.u === u).map((x) => x.name) }))
    .filter((x) => x.names.length)
    .map((x) => `${UNDO_WORDS[x.u]} ${joined(x.names)}`);
  const after = at && undoText.length ? `${joined(undoText)} ${at}` : null;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const start = w.type === "time" ? `At ${when}` : w.type === "sun" ? `At ${when.charAt(0).toLowerCase()}${when.slice(1)}` : `When ${when}`;
  const only = checks.length ? `, only if ${joined(d.onlyIf.map((c, i) => (c.type === "time" ? `it is ${checks[i]}` : checks[i]!)))}` : "";
  return {
    when,
    onlyIf: checks.length ? cap(joined(checks)) : null,
    then: cap(joined(actions)),
    after: after ? cap(after) : null,
    sentence: `${start}${only}: ${joined(actions)}.${after ? ` ${cap(after)}.` : ""}`,
  };
}
