/**
 * What a Matter device says about itself (its "attributes") as Nexternel items, and Nexternel's presses and
 * changes as Matter commands. Pure rules, no connection and no database: see service.ts.
 *
 * A Matter device is a node with numbered endpoints; each endpoint has clusters (on/off, temperature…) and each
 * cluster attributes. The Matter Server names an attribute "endpoint/cluster/attribute", for example "1/6/0" = the
 * on/off position of endpoint 1. An item's slug says where it lives: "e1_switch", "e2_power".
 *
 * Not items (yet): locks, buttons, air conditioning, cameras, robot vacuums.
 */
import type { ControlFeatures, ControlState, ControlType } from "../devices/controls.js";
import type { ItemPlan } from "../devices/item-plan.js";
import { hsToRgb, rgbToHs } from "../zherodius/items.js";

/** Everything a device has reported, by "endpoint/cluster/attribute". */
export type Attributes = Record<string, unknown>;

/** One thing the device can do: the item Nexternel would keep, and the word for its kind. */
export type MatterItem = ItemPlan & { endpoint: number };

// Clusters and device types, as numbered in the Matter specification.
const C = {
  descriptor: 29, basic: 40, powerSource: 47, bridgedBasic: 57, booleanState: 69, smokeCo: 92, onOff: 6, level: 8,
  power: 144, energy: 145, covering: 258, thermostat: 513, fan: 514, color: 768, light: 1024, temperature: 1026,
  pressure: 1027, humidity: 1029, occupancy: 1030, co2: 1037, pm25: 1066, pm1: 1068, pm10: 1069,
} as const;
const FEATURES = 65532;
const LIGHT_TYPES = new Set([256, 257, 268, 269]);
/** A dimmable plug: something plugged in that can be dimmed, so it is a light with a brightness. */
const DIMMABLE_PLUG = 267;
const CONTACT = 21;
/** Sensors that say yes or no: the name of what they detect, by device type. */
const YES_NO: Record<number, string> = { 65: "Freezing", 67: "Water leak", 68: "Rain" };
const HUNDREDTHS_STEP = 100;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "bigint" ? Number(v) : null);
const round = (v: number, digits: number) => Number(v.toFixed(digits));

/** The device's endpoints, each with its clusters and its device types. */
function endpointsOf(a: Attributes): { id: number; clusters: Set<number>; types: Set<number> }[] {
  const out = new Map<number, { id: number; clusters: Set<number>; types: Set<number> }>();
  for (const key of Object.keys(a)) {
    const [e, c] = key.split("/").map(Number);
    if (!Number.isInteger(e) || !Number.isInteger(c)) continue;
    if (!out.has(e)) out.set(e, { id: e, clusters: new Set(), types: new Set() });
    out.get(e)!.clusters.add(c);
  }
  for (const ep of out.values()) {
    const list = a[`${ep.id}/${C.descriptor}/0`];
    if (Array.isArray(list)) for (const t of list) { const n = num((t as Record<string, unknown>)?.["0"]); if (n !== null) ep.types.add(n); }
  }
  return [...out.values()].sort((x, y) => x.id - y.id);
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** What the device says about itself. */
export function aboutDevice(a: Attributes): { maker: string | null; model: string | null; name: string | null; serial: string | null; version: string | null; hardware: string | null; network: "Wi-Fi" | "Thread" | "Ethernet" | null } {
  const at = (n: number) => text(a[`0/${C.basic}/${n}`]);
  const network = a["0/54/0"] !== undefined ? "Wi-Fi" : a["0/53/0"] !== undefined ? "Thread" : a["0/55/0"] !== undefined || a["0/55/2"] !== undefined ? "Ethernet" : null;
  return { maker: at(1), model: at(3), name: at(5), serial: at(15), version: at(10), hardware: at(8), network };
}

type ReadingRule = { what: string; sensorType: string; unit: string; word: string; cluster: number; attribute: number; read(v: unknown): number | boolean | null };
const scaled = (by: number, digits: number) => (v: unknown) => { const n = num(v); return n === null ? null : round(n / by, digits); };

/** The readings Nexternel keeps, each with where it is and how it is read (units are Nexternel's). */
const READINGS: ReadingRule[] = [
  { what: "temperature", sensorType: "temperature", unit: "°C", word: "Temperature", cluster: C.temperature, attribute: 0, read: scaled(HUNDREDTHS_STEP, 2) },
  { what: "humidity", sensorType: "humidity", unit: "%", word: "Humidity", cluster: C.humidity, attribute: 0, read: scaled(HUNDREDTHS_STEP, 2) },
  // Matter gives pressure in tenths of a kPa, which is the same number in hPa.
  { what: "pressure", sensorType: "pressure", unit: "hPa", word: "Pressure", cluster: C.pressure, attribute: 0, read: scaled(1, 0) },
  // Light level comes as 10000 × log10(lux) + 1; 0 = too dark to measure.
  { what: "light_level", sensorType: "illuminance", unit: "lx", word: "Light level", cluster: C.light, attribute: 0, read: (v) => { const n = num(v); return n === null ? null : n === 0 ? 0 : round(10 ** ((n - 1) / 10000), 1); } },
  { what: "motion", sensorType: "motion", unit: "", word: "Motion", cluster: C.occupancy, attribute: 0, read: (v) => occupied(v) },
  { what: "co2", sensorType: "co2", unit: "ppm", word: "CO2", cluster: C.co2, attribute: 0, read: scaled(1, 0) },
  { what: "pm1", sensorType: "pm1", unit: "µg/m³", word: "PM1", cluster: C.pm1, attribute: 0, read: scaled(1, 1) },
  { what: "pm25", sensorType: "pm25", unit: "µg/m³", word: "PM2.5", cluster: C.pm25, attribute: 0, read: scaled(1, 1) },
  { what: "pm10", sensorType: "pm10", unit: "µg/m³", word: "PM10", cluster: C.pm10, attribute: 0, read: scaled(1, 1) },
  { what: "power", sensorType: "power", unit: "W", word: "Power", cluster: C.power, attribute: 8, read: scaled(1000, 1) },
  { what: "voltage", sensorType: "voltage", unit: "V", word: "Voltage", cluster: C.power, attribute: 4, read: scaled(1000, 1) },
  { what: "current", sensorType: "current", unit: "A", word: "Current", cluster: C.power, attribute: 5, read: scaled(1000, 3) },
  // Energy used so far, counted by the device in thousandths of a Wh.
  { what: "energy", sensorType: "energy", unit: "kWh", word: "Energy", cluster: C.energy, attribute: 1, read: (v) => { const n = num((v as Record<string, unknown> | null)?.["0"]); return n === null ? null : round(n / 1_000_000, 3); } },
  // Battery comes in half percents.
  { what: "battery", sensorType: "battery", unit: "%", word: "Battery", cluster: C.powerSource, attribute: 12, read: scaled(2, 0) },
  { what: "smoke", sensorType: "alarm", unit: "", word: "Smoke", cluster: C.smokeCo, attribute: 1, read: (v) => alarm(v) },
  { what: "carbon_monoxide", sensorType: "alarm", unit: "", word: "Carbon monoxide", cluster: C.smokeCo, attribute: 2, read: (v) => alarm(v) },
];
const alarm = (v: unknown) => { const n = num(v); return n === null ? null : n > 0; };

/** Occupancy is a set of bits (the first = someone is there), sent as a number or as named bits. */
function occupied(v: unknown): boolean | null {
  const n = num(v);
  if (n !== null) return (n & 1) === 1;
  if (v && typeof v === "object") { const o = v as Record<string, unknown>; const b = o.occupied ?? o["0"]; return typeof b === "boolean" ? b : null; }
  return null;
}

const RULE = new Map(READINGS.map((r) => [r.what, r]));
export const slugOf = (endpoint: number, what: string) => `e${endpoint}_${what}`;
function parseSlug(slug: string): { endpoint: number; what: string } | null {
  const m = /^e(\d+)_([a-z0-9_]+)$/.exec(slug);
  return m ? { endpoint: Number(m[1]), what: m[2]! } : null;
}

const features = (a: Attributes, endpoint: number, cluster: number) => num(a[`${endpoint}/${cluster}/${FEATURES}`]) ?? 0;

function thermostatRange(a: Attributes, e: number): ControlFeatures {
  const at = (n: number) => { const v = num(a[`${e}/${C.thermostat}/${n}`]); return v === null ? null : v / 100; };
  return { min: at(21) ?? at(3) ?? 7, max: at(22) ?? at(4) ?? 30, step: 0.5 };
}

/** The items this device can give. `deviceName` names the one main thing it does ("Desk plug"). */
export function planMatterItems(a: Attributes, deviceName: string): MatterItem[] {
  type Found = { endpoint: number; what: string; word: string; main: boolean; make: (name: string, slug: string) => ItemPlan; own: string | null };
  const found: Found[] = [];
  for (const ep of endpointsOf(a)) {
    const e = ep.id;
    // A bridge (one box that brings in several devices) says each one's own name.
    const own = text(a[`${e}/${C.bridgedBasic}/5`]) ?? text(a[`${e}/${C.bridgedBasic}/3`]);
    const has = (c: number) => ep.clusters.has(c);
    const typed = (t: Set<number>) => [...ep.types].some((x) => t.has(x));
    const control = (what: string, word: string, controlType: ControlType, f: ControlFeatures) =>
      found.push({ endpoint: e, what, word, main: true, own, make: (name, slug) => ({ kind: "control", name, slug, controlType, features: f }) });
    const sensor = (what: string, word: string, sensorType: string, unit: string) =>
      found.push({ endpoint: e, what, word, main: false, own, make: (name, slug) => ({ kind: "sensor", name, slug, sensorType, unit }) });

    if (e !== 0) {
      const isLight = typed(LIGHT_TYPES) || ep.types.has(DIMMABLE_PLUG);
      if (has(C.covering) && a[`${e}/${C.covering}/14`] !== undefined) control("cover", "Blinds", "cover", {});
      else if (has(C.fan)) control("fan", "Fan", "fan", {});
      else if (has(C.thermostat) && (a[`${e}/${C.thermostat}/18`] !== undefined)) control("heating", "Heating", "thermostat", thermostatRange(a, e));
      else if (has(C.onOff) && has(C.level) && isLight) {
        const f = features(a, e, C.color);
        const color = has(C.color) && (f & 0b1001) !== 0; // hue and saturation, or a colour point (x, y)
        // Nexternel's white button goes with colour; a lamp with only white light is dimmed, nothing else.
        control("light", "Light", "light", { brightness: true, color, white: color && (f & 0b10000) !== 0 });
      } else if (has(C.onOff) && a[`${e}/${C.onOff}/0`] !== undefined)
        found.push({ endpoint: e, what: "switch", word: "Switch", main: true, own, make: (name, slug) => ({ kind: "relay", name, slug }) });

      if (has(C.booleanState)) {
        if (ep.types.has(CONTACT)) sensor("contact", "Contact", "door", "");
        else {
          const word = Object.entries(YES_NO).find(([t]) => ep.types.has(Number(t)))?.[1];
          if (word) sensor("detected", word, "alarm", "");
        }
      }
    }
    for (const r of READINGS) {
      if (a[`${e}/${r.cluster}/${r.attribute}`] === undefined) continue;
      // The battery is told by the device as a whole; everything else by its own part.
      if (e === 0 && r.what !== "battery") continue;
      sensor(r.what, r.word, r.sensorType, r.unit);
    }
  }
  const used = new Set<string>();
  const mains = found.filter((f) => f.main).length;
  return found.map((f) => {
    // One switch, light…: the device's own name. Several: the part's own name or a number.
    let name = f.main ? (f.own ?? (mains === 1 ? deviceName : `${deviceName} ${f.endpoint}`)) : f.own ? `${f.own} ${f.word.toLowerCase()}` : f.word;
    if (found.length === 1) name = f.own ?? deviceName;
    for (let n = 2, base = name; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    used.add(name.toLowerCase());
    return { ...f.make(name, slugOf(f.endpoint, f.what)), endpoint: f.endpoint };
  });
}

const XY_WHITE_COLOURS = [[3.2406, -1.5372, -0.4986], [-0.9689, 1.8758, 0.0415], [0.0557, -0.204, 1.057]];
/** A colour point (x, y; 0-1) as hue and saturation, and back (standard sRGB conversion). */
export function xyToHs(x: number, y: number): { h: number; s: number } | undefined {
  if (y <= 0) return undefined;
  const X = x / y, Z = (1 - x - y) / y;
  const lin = XY_WHITE_COLOURS.map(([r, g, b]) => Math.max(0, r! * X + g! + b! * Z));
  const max = Math.max(...lin) || 1;
  return rgbToHs(lin.map((v) => { const n = v / max; return 255 * (n <= 0.0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - 0.055); }));
}
export function hsToXy(c: { h: number; s: number }): { x: number; y: number } {
  const [r, g, b] = hsToRgb(c).map((v) => { const n = v / 255; return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  const X = 0.4124 * r + 0.3576 * g + 0.1805 * b, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const sum = X + Y + Z || 1;
  return { x: X / sum, y: Y / sum };
}

/** Brightness: Matter counts 1-254, Nexternel 1-100 %. */
const toPercent = (level: number) => Math.min(100, Math.max(1, Math.round((level / 254) * 100)));
const toLevel = (percent: number) => Math.min(254, Math.max(1, Math.round((percent / 100) * 254)));

function readColour(a: Attributes, e: number): ControlState {
  const at = (n: number) => num(a[`${e}/${C.color}/${n}`]);
  const mode = at(8);
  if (mode === 2) return { white: true };
  if (mode === 0 && at(0) !== null && at(1) !== null) return { white: false, color: { h: round((at(0)! / 254) * 360, 1) % 360, s: round(at(1)! / 254, 3) } };
  if (mode === 1 && at(3) !== null && at(4) !== null) {
    const color = xyToHs(at(3)! / 65536, at(4)! / 65536);
    return color ? { white: false, color: { h: round(color.h, 1) % 360, s: color.s } } : {};
  }
  return {};
}

/** What an item's value is now; undefined = the device has not said, "nan" = it cannot measure it at the moment. */
export function readMatterItem(a: Attributes, slug: string): { value: unknown; control: boolean } | undefined {
  const at = parseSlug(slug);
  if (!at) return undefined;
  const e = at.endpoint;
  const n = (cluster: number, attribute: number) => num(a[`${e}/${cluster}/${attribute}`]);
  switch (at.what) {
    case "switch": {
      const on = a[`${e}/${C.onOff}/0`];
      return typeof on === "boolean" ? { value: on, control: false } : undefined;
    }
    case "contact": {
      // Matter: true = the contact is closed. Nexternel: true = open.
      const closed = a[`${e}/${C.booleanState}/0`];
      return typeof closed === "boolean" ? { value: !closed, control: false } : undefined;
    }
    case "detected": {
      const yes = a[`${e}/${C.booleanState}/0`];
      return typeof yes === "boolean" ? { value: yes, control: false } : undefined;
    }
    case "light": {
      const on = a[`${e}/${C.onOff}/0`];
      if (typeof on !== "boolean") return undefined;
      const state: ControlState = { on };
      const level = n(C.level, 0);
      if (level !== null) state.brightness = toPercent(level);
      return { value: { ...state, ...readColour(a, e) }, control: true };
    }
    case "cover": {
      // Matter counts how far it is closed (10000 = shut); Nexternel how far it is open. While it moves, where it is going.
      const moving = ((n(C.covering, 10) ?? 0) & 0b11) !== 0;
      const closed = (moving ? n(C.covering, 11) : null) ?? n(C.covering, 14);
      return closed === null ? undefined : { value: { position: Math.round(100 - closed / 100) }, control: true };
    }
    case "fan": {
      const speed = n(C.fan, 2) ?? n(C.fan, 3);
      if (speed === null) return undefined;
      return { value: speed > 0 ? { on: true, speed } : { on: false }, control: true };
    }
    case "heating": {
      const state: ControlState = {};
      const current = n(C.thermostat, 0), target = n(C.thermostat, 18), mode = n(C.thermostat, 28), running = n(C.thermostat, 41);
      if (current !== null) state.current = round(current / 100, 2);
      if (target !== null) state.target = round(target / 100, 2);
      if (mode !== null) state.on = mode !== 0;
      if (running !== null) state.heating = (running & 0b1001) !== 0;
      return Object.keys(state).length ? { value: state, control: true } : undefined;
    }
  }
  const rule = RULE.get(at.what);
  if (!rule) return undefined;
  const raw = a[`${e}/${rule.cluster}/${rule.attribute}`];
  if (raw === undefined) return undefined;
  return { value: rule.read(raw) ?? "nan", control: false };
}

/** The item slugs an attribute belongs to (which items to read again when it changes). */
export function slugsOfAttribute(path: string, slugs: Iterable<string>): string[] {
  const [e, c] = path.split("/").map(Number);
  const out: string[] = [];
  for (const slug of slugs) {
    const at = parseSlug(slug);
    if (!at || at.endpoint !== e) continue;
    const clusters: Record<string, number[]> = { switch: [C.onOff], contact: [C.booleanState], detected: [C.booleanState], light: [C.onOff, C.level, C.color], cover: [C.covering], fan: [C.fan], heating: [C.thermostat] };
    const rule = RULE.get(at.what);
    if (rule ? path === `${e}/${rule.cluster}/${rule.attribute}` : clusters[at.what]?.includes(c!)) out.push(slug);
  }
  return out;
}

/** One thing to ask of the device: a command, or a value to write. */
export type MatterAsk =
  | { do: "command"; endpoint: number; cluster: number; command: string; payload: Record<string, unknown> }
  | { do: "write"; path: string; value: unknown };

/** Switch an item on or off. */
export function askSwitch(slug: string, on: boolean): MatterAsk[] {
  const at = parseSlug(slug);
  if (!at || at.what !== "switch") return [];
  return [{ do: "command", endpoint: at.endpoint, cluster: C.onOff, command: on ? "on" : "off", payload: {} }];
}

/** Change a control. `a` is what the device last said (a colour lamp is asked in the way it understands). */
export function askControl(slug: string, change: ControlState, a: Attributes): MatterAsk[] {
  const at = parseSlug(slug);
  if (!at) return [];
  const e = at.endpoint;
  const command = (cluster: number, name: string, payload: Record<string, unknown> = {}): MatterAsk => ({ do: "command", endpoint: e, cluster, command: name, payload });
  const write = (cluster: number, attribute: number, value: unknown): MatterAsk => ({ do: "write", path: `${e}/${cluster}/${attribute}`, value });
  // Apply it now, also while the light is off.
  const whileOff = { optionsMask: { executeIfOff: true }, optionsOverride: { executeIfOff: true }, transitionTime: 0 };
  const out: MatterAsk[] = [];
  switch (at.what) {
    case "light":
      if (change.on === false) return [command(C.onOff, "off")];
      if (change.on === true) out.push(command(C.onOff, "on"));
      if (change.brightness !== undefined) {
        const payload = { level: toLevel(change.brightness), ...whileOff };
        out.push(command(C.level, "moveToLevel", payload));
      }
      if (change.white === true) out.push(command(C.color, "moveToColorTemperature", { colorTemperatureMireds: num(a[`${e}/${C.color}/7`]) ?? 300, ...whileOff }));
      else if (change.color) {
        if (features(a, e, C.color) & 1)
          out.push(command(C.color, "moveToHueAndSaturation", { hue: Math.round((change.color.h / 360) * 254), saturation: Math.round(change.color.s * 254), ...whileOff }));
        else {
          const { x, y } = hsToXy(change.color);
          out.push(command(C.color, "moveToColor", { colorX: Math.round(x * 65536), colorY: Math.round(y * 65536), ...whileOff }));
        }
      }
      return out;
    case "cover":
      return change.position === undefined ? [] : [command(C.covering, "goToLiftPercentage", { liftPercent100thsValue: (100 - change.position) * 100 })];
    case "fan":
      if (change.speed !== undefined) return [write(C.fan, 2, change.speed)];
      return change.on === undefined ? [] : [write(C.fan, 2, change.on ? 50 : 0)];
    case "heating":
      if (change.on !== undefined) out.push(write(C.thermostat, 28, change.on ? 4 : 0));
      if (change.target !== undefined) out.push(write(C.thermostat, 18, Math.round(change.target * 100)));
      return out;
  }
  return [];
}

/** A setup code as typed or pasted (with its dashes and spaces), or null when it cannot be one. */
export function cleanSetupCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (/^MT:[A-Z0-9.\-]{10,}$/i.test(t)) return t.toUpperCase();
  const digits = t.replace(/[\s-]/g, "");
  return /^(\d{11}|\d{21})$/.test(digits) ? digits : null;
}
