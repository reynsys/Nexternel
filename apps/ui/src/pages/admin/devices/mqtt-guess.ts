/**
 * First guesses for the MQTT device add window (MqttDeviceWizard.tsx): what each value in a message
 * probably is, its unit, a name, and for a switch where to send and its on / off words. Every guess is
 * shown in a field the owner can change; nothing is decided here.
 */

export type ItemKind =
  | "temperature"
  | "humidity"
  | "pressure"
  | "illuminance"
  | "co2"
  | "pm1"
  | "pm25"
  | "pm10"
  | "power"
  | "energy"
  | "voltage"
  | "current"
  | "battery"
  | "motion"
  | "door"
  | "binary_sensor"
  | "number"
  | "switch";

/** The kinds in the Kind list, in the order shown (labels from capabilityKindLabel). */
export const ITEM_KINDS: ItemKind[] = [
  "switch",
  "temperature",
  "humidity",
  "pressure",
  "illuminance",
  "co2",
  "pm1",
  "pm25",
  "pm10",
  "power",
  "energy",
  "voltage",
  "current",
  "battery",
  "motion",
  "door",
  "binary_sensor",
  "number",
];

export const UNIT_OF: Partial<Record<ItemKind, string>> = {
  temperature: "°C",
  humidity: "%",
  pressure: "hPa",
  illuminance: "lx",
  co2: "ppm",
  pm1: "µg/m³",
  pm25: "µg/m³",
  pm10: "µg/m³",
  power: "W",
  energy: "kWh",
  voltage: "V",
  current: "A",
  battery: "%",
};

/** Kinds that are on or off rather than a number. */
export const ON_OFF: Set<ItemKind> = new Set(["switch", "motion", "door", "binary_sensor"]);

type Value = string | number | boolean;

const ON_WORDS = ["on", "off", "true", "false", "open", "closed", "1", "0"];

function isOnOffWord(v: Value): boolean {
  return typeof v === "boolean" || (typeof v === "string" && ON_WORDS.includes(v.trim().toLowerCase()) && !/^[01]$/.test(v.trim()));
}

/** What a value probably is, from its name in the message and the value itself; null = probably not wanted. */
export function guessKind(path: string[], topic: string, value: Value): ItemKind | null {
  const key = (path.length ? path[path.length - 1]! : topic.split("/").pop() ?? "").toLowerCase();
  const has = (...words: string[]) => words.some((w) => key.includes(w));
  if (typeof value === "string" && !isOnOffWord(value) && !Number.isFinite(Number(value))) return null;
  if (isOnOffWord(value)) {
    if (has("occupancy", "motion", "pir", "presence")) return has("presence") ? "binary_sensor" : "motion";
    if (has("contact", "door", "window")) return "door";
    if (typeof value === "string" || has("state", "power", "relay", "switch", "light")) return "switch";
    return "binary_sensor";
  }
  if (has("temp")) return "temperature";
  if (has("humid")) return "humidity";
  if (has("press")) return "pressure";
  if (has("illum", "lux")) return "illuminance";
  if (has("co2")) return "co2";
  if (has("pm2", "pm25")) return "pm25";
  if (has("pm10")) return "pm10";
  if (has("pm1")) return "pm1";
  if (has("batt")) return "battery";
  if (has("volt")) return "voltage";
  if (has("current", "amp")) return "current";
  if (has("energy", "total", "kwh", "today", "yesterday")) return "energy";
  if (has("power", "watt", "load")) return "power";
  return "number";
}

/** Whether a value starts ticked: a known kind or a switch; plain numbers (uptime, signal) and text start unticked. */
export function startsTicked(kind: ItemKind | null): boolean {
  return kind !== null && kind !== "number";
}

/** "ENERGY.Power" → "Power"; "stat/desk-plug/POWER" → "Power"; "linkquality" → "Linkquality". */
export function guessName(path: string[], topic: string): string {
  const raw = path.length ? path[path.length - 1]! : topic.split("/").filter(Boolean).pop() ?? "Value";
  const words = raw.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Value";
}

/** The device's on and off words, from what it sent: same writing ("ON" → "ON"/"OFF", "open" → "open"/"closed"). */
export function guessOnOff(value: Value): { on: string; off: string } {
  if (typeof value === "boolean") return { on: "true", off: "false" };
  const v = String(value).trim();
  const pairs: [string, string][] = [
    ["on", "off"],
    ["true", "false"],
    ["open", "closed"],
  ];
  for (const [on, off] of pairs) {
    const low = v.toLowerCase();
    if (low !== on && low !== off) continue;
    const upper = v === v.toUpperCase();
    const title = v.charAt(0) === v.charAt(0).toUpperCase() && !upper;
    const write = (w: string) => (upper ? w.toUpperCase() : title ? w.charAt(0).toUpperCase() + w.slice(1) : w);
    return { on: write(on), off: write(off) };
  }
  return { on: "ON", off: "OFF" };
}

/** Where a switch is probably told to change (the owner checks it): Tasmota, Zigbee2MQTT, …/state, else …/set. */
export function guessSendTo(topic: string, path: string[]): string {
  const parts = topic.split("/");
  if (parts[0] === "stat" && parts.length >= 3) return ["cmnd", ...parts.slice(1)].join("/");
  if (parts[0] === "zigbee2mqtt" && path.length) return `${topic}/set/${path.join("/")}`;
  if (topic.endsWith("/state")) return `${topic.slice(0, -"/state".length)}/set`;
  return `${topic}/set`;
}

/** A message that says online / offline (a device's "last will"): its words and where they sit. */
export function guessPresence(topic: string, payload: string): { path: string[]; online: string; offline: string } | null {
  const word = (v: string) => {
    const low = v.trim().toLowerCase();
    if (low !== "online" && low !== "offline") return null;
    const t = v.trim();
    const upper = t === t.toUpperCase();
    const title = !upper && t.charAt(0) === t.charAt(0).toUpperCase();
    const write = (w: string) => (upper ? w.toUpperCase() : title ? w.charAt(0).toUpperCase() + w.slice(1) : w);
    return { online: write("online"), offline: write("offline") };
  };
  const plain = word(payload);
  if (plain) return { path: [], ...plain };
  try {
    const obj = JSON.parse(payload) as Record<string, unknown>;
    if (obj && typeof obj === "object" && typeof obj.state === "string") {
      const w = word(obj.state);
      if (w) return { path: ["state"], ...w };
    }
  } catch {
    /* not JSON */
  }
  void topic;
  return null;
}
