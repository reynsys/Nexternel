/**
 * An automation while it is being made. Number boxes hold what is typed (text), so a box can be empty;
 * `toDefinition` turns it into what the server takes, and the shared rules say what is still missing.
 */
import {
  ALL_DAYS,
  automationItemGroup,
  controlHasOnOff,
  parseAutomation,
  undoOf,
  type AutomationChange,
  type AutomationDefinition,
  CELSIUS,
  fromShown,
  roomDegrees,
  shownUnit,
  toShown,
  type Measure,
  type SecurityState,
} from "@nexternel/domain";
import type { Capability } from "../../../api";
import { isInternalRelayEntity } from "../../../lib/capability-labels";

export type WhenKind = "reading" | "switch" | "security" | "remote" | "time" | "sun" | "press";
export type DraftWhen = { kind: WhenKind; itemId: string; /** A remote's button. */ press: string; is: "above" | "below"; yes: boolean; value: string; forMin: string; at: string; event: "sunrise" | "sunset"; days: number[]; security: SecurityState };
export type DraftCheck = { key: number; kind: "time" | "reading" | "switch" | "security"; security: SecurityState; from: string; until: string; itemId: string; is: "above" | "below"; yes: boolean; value: string };
/**
 * What an item is told: one of the choices of `actionsFor`, with its number when it takes one.
 * A message (`notify`): its words, who it goes to (`to`, empty = everyone), a camera's picture, and
 * with `hasButton` a button whose item and choice are kept in the same fields as an item's.
 */
export type DraftAction = { key: number; notify: boolean; text: string; to: string[]; picture: string; hasButton: boolean; itemId: string; do: string; value: string; cover: "blinds" | "door" | "" };
export type DraftAfter = { type: "stay" | "after" | "at" | "back"; min: string; at: string; value: string; forMin: string };
export type Draft = { id: string | null; name: string; when: DraftWhen; onlyIf: DraftCheck[]; then: DraftAction[]; after: DraftAfter };

let keys = 0;
export const nextKey = () => ++keys;

export const newCheck = (): DraftCheck => ({ key: nextKey(), kind: "time", security: "away", from: "22:00", until: "07:00", itemId: "", is: "above", yes: true, value: "" });
export const newAction = (notify = false): DraftAction => ({ key: nextKey(), notify, text: "", to: [], picture: "", hasButton: false, itemId: "", do: "", value: "", cover: "" });
export const newDraft = (): Draft => ({
  id: null,
  name: "",
  when: { kind: "reading", itemId: "", press: "", is: "above", yes: true, value: "", forMin: "5", at: "07:00", event: "sunset", days: [...ALL_DAYS], security: "away" },
  onlyIf: [],
  then: [],
  after: { type: "stay", min: "10", at: "23:00", value: "", forMin: "5" },
});

const isNumber = (c: Capability | undefined) => Boolean(c && automationItemGroup(c.kind) === "number");
export const isOnOff = (c: Capability) => {
  const g = automationItemGroup(c.kind);
  return g === "switch" || (g === "control" && controlHasOnOff(c.kind));
};
/** Readings: numbers, doors, motion, presence. A text reading cannot be compared. */
export const isReading = (c: Capability) => {
  const g = automationItemGroup(c.kind);
  return g === "yesno" || (g === "number" && !(typeof c.state?.value === "string" && c.state.value.trim() !== "" && !Number.isFinite(Number(c.state.value))));
};
export const isRemote = (c: Capability) => automationItemGroup(c.kind) === "remote";
/** The presses a remote can send. */
export const pressesOf = (c: Capability | undefined): string[] => (c?.features as { presses?: string[] } | null | undefined)?.presses ?? [];
export const canBeTold = (c: Capability) => c.hasCommand && (c.kind !== "switch" || !isInternalRelayEntity(c.name)) && ["switch", "control"].includes(automationItemGroup(c.kind));

export type ActionChoice = { id: string; label: string; number?: { label: string; min: number; max: number; step: number; start: number; optional?: boolean } };

/** What an item can be told, by what it is. */
export function actionsFor(c: Capability | undefined, cover: DraftAction["cover"]): ActionChoice[] {
  if (!c) return [];
  const f = (c.features ?? {}) as { min?: number; max?: number; step?: number; brightness?: boolean; presets?: string[] };
  const degrees = { label: `Temperature (${shownUnit(CELSIUS)})`, min: roomDegrees(f.min ?? 10), max: roomDegrees(f.max ?? 30), step: f.step ?? 0.5, start: roomDegrees(20) };
  const off: ActionChoice = { id: "off", label: "Turn off" };
  const percent = (label: string, min: number, start: number, optional = false) => ({ label, min, max: 100, step: 1, start, optional });
  switch (c.kind) {
    case "light":
      return [{ id: "on", label: "Turn on", ...(f.brightness ? { number: percent("Brightness (%)", 1, 100, true) } : {}) }, off];
    case "fan":
      return [{ id: "on", label: "Turn on", number: percent("Speed (%)", 1, 50, true) }, off];
    case "climate":
      return [{ id: "on", label: "Turn on", number: { ...degrees, optional: true } }, off];
    case "thermostat":
      return [{ id: "target", label: "Set temperature", number: degrees }, ...(f.presets ?? []).map((p) => ({ id: `preset:${p}`, label: p }))];
    case "cover":
      return [
        ...(cover === "blinds" ? [{ id: "open", label: "Open" }, { id: "position", label: "Set position", number: percent("Open (%)", 1, 50) }] : []),
        { id: "close", label: "Close" },
      ];
    default:
      return [{ id: "on", label: "Turn on" }, off];
  }
}

const NUMBER_KEY: Record<string, "brightness" | "speed" | "target"> = { light: "brightness", fan: "speed", climate: "target" };
const num = (s: string): number | string => (s.trim() === "" ? "" : Number(s.replace(",", ".")));
/** A typed value as it is kept: in the item's own unit. */
const kept = (s: string, m: Measure | undefined): number | string => {
  const n = num(s);
  return typeof n === "number" && m ? fromShown(n, m) : n;
};
const boxOf = (value: number | undefined, m: Measure | undefined): string => (value === undefined ? "" : String(m ? toShown(value, m) : value));

function changeOf(a: DraftAction, c: Capability): unknown {
  if (a.do === "open") return { position: 100 };
  if (a.do === "close") return { position: 0 };
  if (a.do === "position") return { position: num(a.value) };
  if (a.do === "target") return { target: kept(a.value, CELSIUS) };
  if (a.do.startsWith("preset:")) return { preset: a.do.slice(7) };
  if (a.do === "off") return { on: false };
  if (a.do !== "on") return {};
  const key = NUMBER_KEY[c.kind];
  return { on: true, ...(key && a.value.trim() !== "" ? { [key]: key === "target" ? kept(a.value, CELSIUS) : num(a.value) } : {}) };
}

function rawItem(a: DraftAction, caps: Map<string, Capability>): unknown {
  const c = caps.get(a.itemId);
  if (!c) return { type: "switch", itemId: "" };
  if (c.kind === "switch") return { type: "switch", itemId: c.id, on: a.do === "on" };
  return { type: "control", itemId: c.id, change: changeOf(a, c), ...(c.kind === "cover" && a.cover ? { cover: a.cover } : {}) };
}

function rawThen(d: Draft, caps: Map<string, Capability>): unknown[] {
  return d.then.map((a) =>
    a.notify
      ? { type: "notify", text: a.text, ...(a.to.length ? { to: a.to } : {}), ...(a.picture ? { picture: a.picture } : {}), ...(a.hasButton ? { button: rawItem(a, caps) } : {}) }
      : rawItem(a, caps)
  );
}

/** What is made so far as the server takes it. Throws AutomationError (shared rules) with what is missing. */
export function toDefinition(d: Draft, caps: Map<string, Capability>): AutomationDefinition {
  const w = d.when;
  const when =
    w.kind === "time"
      ? { type: "time", at: w.at, days: w.days }
      : w.kind === "sun"
        ? { type: "sun", event: w.event, days: w.days }
        : w.kind === "remote"
          ? { type: "remote", itemId: w.itemId, press: w.press }
        : w.kind === "press"
          ? { type: "press" }
        : w.kind === "security"
          ? { type: "security", is: w.security }
        : w.kind === "switch" || !isNumber(caps.get(w.itemId))
          ? { type: w.kind === "switch" ? "switch" : "state", itemId: w.itemId, is: w.yes, forMin: num(w.forMin) }
          : { type: "reading", itemId: w.itemId, is: w.is, value: kept(w.value, caps.get(w.itemId)), forMin: num(w.forMin) };
  const onlyIf = d.onlyIf.map((c) =>
    c.kind === "time"
      ? { type: "time", from: c.from, until: c.until }
      : c.kind === "security"
        ? { type: "security", is: c.security }
      : c.kind === "reading" && isNumber(caps.get(c.itemId))
        ? { type: "reading", itemId: c.itemId, is: c.is, value: kept(c.value, caps.get(c.itemId)) }
        : { type: "state", itemId: c.itemId, is: c.yes }
  );
  const a = d.after;
  const after = a.type === "after" ? { type: "after", min: num(a.min) } : a.type === "at" ? { type: "at", at: a.at } : a.type === "back" ? { type: "back", value: kept(a.value, "itemId" in when ? caps.get(w.itemId) : undefined), forMin: num(a.forMin) } : { type: "stay" };
  return parseAutomation({ when, onlyIf, then: rawThen(d, caps), after });
}

/** Only the Then part (Try now). */
export function toThen(d: Draft, caps: Map<string, Capability>): AutomationDefinition["then"] {
  return parseAutomation({ when: { type: "time", at: "00:00", days: [0] }, then: rawThen(d, caps) }).then;
}

/** Whether anything in Then can be undone afterwards, and in which word. */
export function undoWord(d: Draft, caps: Map<string, Capability>): string | null {
  const kinds = new Set<string>();
  for (const a of d.then) {
    const c = caps.get(a.itemId);
    if (a.notify || !c || !a.do) continue;
    const u = c.kind === "switch" ? (a.do === "on" ? "off" : "on") : undoOf({ type: "control", itemId: c.id, change: changeOf(a, c) as AutomationChange });
    if (u) kinds.add(u);
  }
  if (!kinds.size) return null;
  const only = kinds.size === 1 ? [...kinds][0] : "";
  return only === "off" ? "Turn off" : only === "on" ? "Turn on again" : only === "close" ? "Close" : "Put back";
}

const targetBox = (change: AutomationChange) => (change.target === undefined ? "" : String(roomDegrees(change.target)));
function doOf(change: AutomationChange): { do: string; value: string } {
  if (change.position !== undefined) return change.position === 0 ? { do: "close", value: "" } : change.position === 100 ? { do: "open", value: "" } : { do: "position", value: String(change.position) };
  if (change.on === false) return { do: "off", value: "" };
  if (change.on) return { do: "on", value: String(change.brightness ?? change.speed ?? targetBox(change)) };
  return change.preset ? { do: `preset:${change.preset}`, value: "" } : { do: "target", value: targetBox(change) };
}

export function fromAutomation(a: { id: string; name: string; definition: AutomationDefinition }, caps: Map<string, Capability>): Draft {
  const empty = newDraft();
  const { when: w, onlyIf, then, after } = a.definition;
  const when = { ...empty.when };
  if (w.type === "time") Object.assign(when, { kind: "time", at: w.at, days: w.days });
  else if (w.type === "sun") Object.assign(when, { kind: "sun", event: w.event, days: w.days });
  else if (w.type === "press") Object.assign(when, { kind: "press" });
  else if (w.type === "security") Object.assign(when, { kind: "security", security: w.is });
  else if (w.type === "remote") Object.assign(when, { kind: "remote", itemId: w.itemId, press: w.press });
  else {
    Object.assign(when, { kind: w.type === "switch" ? "switch" : "reading", itemId: w.itemId, forMin: String(w.forMin) });
    Object.assign(when, w.type === "reading" ? { is: w.is, value: boxOf(w.value, caps.get(w.itemId)) } : { yes: w.is });
  }
  return {
    id: a.id,
    name: a.name,
    when,
    onlyIf: onlyIf.map((c) => {
      const base = newCheck();
      if (c.type === "time") return { ...base, from: c.from, until: c.until };
      if (c.type === "security") return { ...base, kind: "security", security: c.is };
      if (c.type === "reading") return { ...base, kind: "reading", itemId: c.itemId, is: c.is, value: boxOf(c.value, caps.get(c.itemId)) };
      const cap = caps.get(c.itemId);
      return { ...base, kind: cap && isOnOff(cap) ? "switch" : "reading", itemId: c.itemId, yes: c.is };
    }),
    then: then.map((t) => {
      const base = newAction(t.type === "notify");
      if (t.type === "notify") {
        const b = t.button;
        const button = !b ? {} : b.type === "switch" ? { itemId: b.itemId, do: b.on ? "on" : "off" } : { itemId: b.itemId, cover: (b.cover ?? "") as DraftAction["cover"], ...doOf(b.change) };
        return { ...base, text: t.text, to: t.to ?? [], picture: t.picture ?? "", hasButton: Boolean(b), ...button };
      }
      if (t.type === "switch") return { ...base, itemId: t.itemId, do: t.on ? "on" : "off" };
      return { ...base, itemId: t.itemId, cover: t.cover ?? "", ...doOf(t.change) };
    }),
    after: {
      ...empty.after,
      type: after.type,
      ...(after.type === "after" ? { min: String(after.min) } : after.type === "at" ? { at: after.at } : after.type === "back" ? { value: boxOf(after.value, "itemId" in w ? caps.get(w.itemId) : undefined), forMin: String(after.forMin) } : {}),
    },
  };
}
