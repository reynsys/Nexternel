/**
 * How Nexternel reads an MQTT device that someone added by hand (Devices → Add device → MQTT device).
 *
 * Each reading or switch keeps a small "value map" (sensors.value_map / relays.value_map, copied to
 * capability_bindings.value_map):
 * - path: where the value sits inside a JSON message (["ENERGY", "Power"]); empty = the whole message,
 * - on / off: the device's own words for on and off ("ON", "1", "open", "true"…), used both ways: to
 *   understand its message and, for a switch, to send to it.
 *
 * Without a value map (every other device) nothing here changes how a message is read.
 */
import { parseMqttPayload } from "../telemetry/state-cache.js";

export type ValueMap = {
  path?: string[];
  on?: string;
  off?: string;
};

/** Kinds that are on or off (yes / no) rather than a number. */
export const ON_OFF_KINDS = new Set(["switch", "binary_sensor", "motion", "door"]);

/** Clean a value map coming from the database or a request; anything unknown is left out. */
export function cleanValueMap(raw: unknown): ValueMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const out: ValueMap = {};
  if (Array.isArray(r.path)) {
    const path = r.path.filter((p): p is string => typeof p === "string" && p.length > 0).slice(0, 12);
    if (path.length) out.path = path;
  }
  if (typeof r.on === "string" && r.on.trim()) out.on = r.on.trim().slice(0, 60);
  if (typeof r.off === "string" && r.off.trim()) out.off = r.off.trim().slice(0, 60);
  return out;
}

export function hasValueMap(map: ValueMap | null | undefined): map is ValueMap {
  return Boolean(map && (map.path?.length || map.on || map.off));
}

/** The value at `path` in a JSON message, or undefined when the message has no such part. */
export function valueAtPath(payload: string, path: string[]): unknown {
  let node: unknown;
  try {
    node = JSON.parse(payload);
  } catch {
    return undefined;
  }
  for (const key of path) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

/**
 * What a message says for one item, read with its value map. undefined = this message does not carry
 * the item's value (another part of a shared message, or not JSON): the item keeps what it had.
 */
export function readMappedValue(kind: string, payload: string, map: ValueMap): unknown {
  let value: unknown = payload;
  if (map.path?.length) {
    value = valueAtPath(payload, map.path);
    if (value === undefined || value === null || typeof value === "object") return undefined;
  }
  if (ON_OFF_KINDS.has(kind)) {
    const text = asText(value);
    if (map.on !== undefined && text.toLowerCase() === map.on.toLowerCase()) return true;
    if (map.off !== undefined && text.toLowerCase() === map.off.toLowerCase()) return false;
    if (typeof value === "boolean") return value;
    // The usual words still count (a device may say ON on its state and 1 elsewhere).
    return parseMqttPayload(kind, text);
  }
  if (typeof value === "number") return value;
  return parseMqttPayload(kind, asText(value));
}

/** What to send to switch this item on or off: its own word when it has one. */
export function mappedSwitchWord(map: ValueMap | null | undefined, on: boolean): string | null {
  if (!map) return null;
  const word = on ? map.on : map.off;
  return word ?? null;
}

/** One value in a message, for the add window: where it sits and what it is now. */
export type MessagePart = { path: string[]; value: string | number | boolean };

/**
 * Every plain value in a message: a JSON message gives one part per value (nested ones too); any other
 * message is one part, the whole message. At most 40 parts.
 */
export function messageParts(payload: string): MessagePart[] {
  const raw = payload.trim();
  if (raw.startsWith("{") || raw.startsWith("[")) {
    try {
      const out: MessagePart[] = [];
      const walk = (node: unknown, path: string[]) => {
        if (out.length >= 40) return;
        if (node === null || node === undefined) return;
        if (typeof node === "object") {
          for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, [...path, k]);
          return;
        }
        if (typeof node === "string" || typeof node === "number" || typeof node === "boolean") {
          out.push({ path, value: node });
        }
      };
      walk(JSON.parse(raw), []);
      if (out.length) return out;
    } catch {
      /* not JSON after all: the whole message is the value */
    }
  }
  return [{ path: [], value: raw }];
}
