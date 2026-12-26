/**
 * What a Zigbee device can do (the "exposes" list Zigbee2MQTT knows for its model) as Nexternel items, and
 * Nexternel's presses and changes as Zigbee2MQTT messages. Pure rules, no connection and no database: see service.ts.
 *
 * A device sends one message with named values ("properties"), for example {"state":"ON","power":12.4}. An item's
 * slug is the property it lives in ("power", "state_l2"), or what it controls ("light", "cover_l1").
 *
 * Not items (yet): locks, blinds that do not say their position, fans with named speeds only, air
 * conditioning, and a device's own settings.
 */
import type { ControlFeatures, ControlState } from "../devices/controls.js";
import type { ItemPlan } from "../devices/item-plan.js";
import { hsToXy, xyToHs } from "../matter/items.js";

export type Values = Record<string, unknown>;
export type Expose = {
  type: string;
  name?: string;
  property?: string;
  endpoint?: string;
  /** Bits: 1 = the device says it, 2 = it can be changed, 4 = it can be asked for. */
  access?: number;
  category?: string;
  unit?: string;
  values?: unknown[];
  value_on?: unknown;
  value_off?: unknown;
  value_min?: number;
  value_max?: number;
  value_step?: number;
  features?: Expose[];
};

/** One thing the device can do: the item Nexternel would keep, how its value is read, and what to send to change it. */
export type ZigbeeItem = ItemPlan & {
  /** The properties it is made of. */
  uses: string[];
  /** undefined = the device has not said. */
  read(v: Values): unknown;
  /** What to send for this change; null: it cannot do that. `v` is what the device last said. */
  ask?(change: ControlState, v: Values): Values | null;
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round = (v: number, digits: number) => Number(v.toFixed(digits));
const says = (e: Expose) => ((e.access ?? 0) & 1) === 1;
const takes = (e: Expose) => ((e.access ?? 0) & 2) === 2;
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
const sentence = (s: string) => { const t = s.replace(/_/g, " ").trim(); return t.charAt(0).toUpperCase() + t.slice(1); };

type Word = { sensorType: string; word: string; unit?: string };
/** The number readings with a kind of their own in Nexternel. Any other number with a unit is kept as a plain number. */
const NUMBERS: Record<string, Word> = {
  temperature: { sensorType: "temperature", word: "Temperature" },
  humidity: { sensorType: "humidity", word: "Humidity" },
  pressure: { sensorType: "pressure", word: "Pressure" },
  illuminance: { sensorType: "illuminance", word: "Light level", unit: "lx" },
  co2: { sensorType: "co2", word: "CO2" },
  pm1: { sensorType: "pm1", word: "PM1" },
  pm25: { sensorType: "pm25", word: "PM2.5" },
  pm10: { sensorType: "pm10", word: "PM10" },
  power: { sensorType: "power", word: "Power" },
  voltage: { sensorType: "voltage", word: "Voltage" },
  current: { sensorType: "current", word: "Current" },
  energy: { sensorType: "energy", word: "Energy" },
  battery: { sensorType: "battery", word: "Battery" },
};
/** The yes / no readings Nexternel keeps. */
const YES_NO: Record<string, Word> = {
  contact: { sensorType: "door", word: "Contact" },
  occupancy: { sensorType: "motion", word: "Motion" },
  motion: { sensorType: "motion", word: "Motion" },
  presence: { sensorType: "presence", word: "Presence" },
  water_leak: { sensorType: "alarm", word: "Water leak" },
  smoke: { sensorType: "alarm", word: "Smoke" },
  gas: { sensorType: "alarm", word: "Gas" },
  carbon_monoxide: { sensorType: "alarm", word: "Carbon monoxide" },
  vibration: { sensorType: "alarm", word: "Vibration" },
  rain: { sensorType: "alarm", word: "Rain" },
};

const isOn = (e: Expose, v: unknown): boolean | undefined => (v === undefined || v === null ? undefined : v === e.value_on ? true : v === e.value_off ? false : undefined);

type Found = { word: string; main: boolean; part: string | null; make: (name: string) => ZigbeeItem };

function lightOf(e: Expose, slug: string): ((name: string) => ZigbeeItem) | null {
  const f = (n: string) => e.features?.find((x) => x.name === n);
  const state = f("state"), level = f("brightness"), white = f("color_temp"), xy = f("color_xy"), hs = f("color_hs");
  if (!state?.property) return null;
  const color = xy ?? hs;
  const suffix = e.endpoint ? `_${e.endpoint}` : "";
  const mode = `color_mode${suffix}`;
  const top = level?.value_max ?? 254;
  // Nexternel's white button goes with colour; a lamp with only white light is dimmed, nothing else.
  const features: ControlFeatures = { brightness: !!level, color: !!color, white: !!(color && white) };
  const p = { state: state.property, level: level?.property, white: white?.property, color: color?.property };
  return (name) => ({
    kind: "control", slug, name, controlType: "light", features,
    uses: [p.state, p.level, p.white, p.color, mode].filter((x): x is string => !!x),
    read(v) {
      const on = isOn(state, v[p.state]);
      if (on === undefined) return undefined;
      const out: ControlState = { on };
      const l = p.level ? num(v[p.level]) : null;
      if (l !== null) out.brightness = Math.min(100, Math.max(1, Math.round((l / top) * 100)));
      if (!p.color) return out;
      if (v[mode] === "color_temp") return features.white ? { ...out, white: true } : out;
      const c = v[p.color] as Values | null | undefined;
      const x = num(c?.x), y = num(c?.y), hue = num(c?.hue), sat = num(c?.saturation);
      const seen = v[mode] !== "hs" && x !== null && y !== null ? xyToHs(x, y) : hue !== null && sat !== null ? { h: hue, s: sat / 100 } : undefined;
      if (seen) {
        out.color = { h: round(seen.h, 1) % 360, s: round(seen.s, 3) };
        if (features.white) out.white = false;
      }
      return out;
    },
    ask(change, v) {
      if (change.on === false) return { [p.state]: state.value_off };
      const out: Values = {};
      if (change.on === true) out[p.state] = state.value_on;
      if (change.brightness !== undefined) {
        if (!p.level) return null;
        out[p.level] = Math.max(1, Math.round((change.brightness / 100) * top));
      }
      if (change.white === true) {
        if (!p.white || !white) return null;
        const min = white.value_min ?? 153, max = white.value_max ?? 500;
        out[p.white] = Math.min(max, Math.max(min, num(v[p.white]) ?? 300));
      } else if (change.color) {
        if (!p.color) return null;
        if (xy) {
          const c = hsToXy(change.color);
          out[p.color] = { x: round(c.x, 4), y: round(c.y, 4) };
        } else out[p.color] = { hue: Math.round(change.color.h), saturation: Math.round(change.color.s * 100) };
      }
      return Object.keys(out).length ? out : null;
    },
  });
}

function coverOf(e: Expose, slug: string): ((name: string) => ZigbeeItem) | null {
  const position = e.features?.find((x) => x.name === "position");
  if (!position?.property || !takes(position)) return null;
  const p = position.property;
  return (name) => ({
    kind: "control", slug, name, controlType: "cover", features: {}, uses: [p],
    read(v) { const n = num(v[p]); return n === null ? undefined : { position: Math.min(100, Math.max(0, Math.round(n))) }; },
    ask: (change) => (change.position === undefined ? null : { [p]: change.position }),
  });
}

function fanOf(e: Expose, slug: string): ((name: string) => ZigbeeItem) | null {
  const f = (n: string) => e.features?.find((x) => x.name === n);
  const state = f("state"), speed = f("speed");
  if (!state?.property || !speed?.property || speed.type !== "numeric") return null;
  const ps = state.property, pv = speed.property, top = speed.value_max ?? 254;
  return (name) => ({
    kind: "control", slug, name, controlType: "fan", features: {}, uses: [ps, pv],
    read(v) {
      const on = isOn(state, v[ps]), s = num(v[pv]);
      if (on === undefined && s === null) return undefined;
      const speedNow = s ? Math.min(100, Math.max(1, Math.round((s / top) * 100))) : undefined;
      return { on: on ?? (s ?? 0) > 0, ...(speedNow ? { speed: speedNow } : {}) };
    },
    ask(change) {
      if (change.on === false) return { [ps]: state.value_off };
      const out: Values = {};
      if (change.on === true) out[ps] = state.value_on;
      if (change.speed !== undefined) out[pv] = Math.max(1, Math.round((change.speed / 100) * top));
      return Object.keys(out).length ? out : null;
    },
  });
}

function heatingOf(e: Expose, slug: string): ((name: string) => ZigbeeItem) | null {
  const f = (n: string) => e.features?.find((x) => x.name === n);
  const target = f("occupied_heating_setpoint") ?? f("current_heating_setpoint");
  if (!target?.property || !takes(target)) return null;
  const mode = f("system_mode"), current = f("local_temperature"), running = f("running_state");
  const modes = (mode?.values ?? []).filter((x): x is string => typeof x === "string");
  const canSwitch = !!mode?.property && takes(mode) && modes.includes("off");
  const p = { target: target.property, mode: mode?.property, current: current?.property, running: running?.property };
  return (name) => ({
    kind: "control", slug, name, controlType: "thermostat",
    features: { min: target.value_min ?? 5, max: target.value_max ?? 30, step: target.value_step ?? 0.5 },
    uses: [p.target, p.mode, p.current, p.running].filter((x): x is string => !!x),
    read(v) {
      const out: ControlState = {};
      const t = num(v[p.target]), c = p.current ? num(v[p.current]) : null;
      if (t !== null) out.target = t;
      if (c !== null) out.current = c;
      if (canSwitch && typeof v[p.mode!] === "string") out.on = v[p.mode!] !== "off";
      if (p.running && typeof v[p.running] === "string") out.heating = v[p.running] === "heat";
      return Object.keys(out).length ? out : undefined;
    },
    ask(change) {
      const out: Values = {};
      if (change.on !== undefined) {
        if (!canSwitch) return null;
        // On some valves "heat" means full heat all the time and "auto" keeps the temperature set.
        out[p.mode!] = !change.on ? "off" : modes.includes("auto") ? "auto" : (modes.find((m) => m === "heat") ?? modes.find((m) => m !== "off"));
      }
      if (change.target !== undefined) out[p.target] = change.target;
      return Object.keys(out).length ? out : null;
    },
  });
}

/** The items this device can give. `deviceName` names the one main thing it does ("Desk plug"). */
export function planZigbeeItems(exposes: Expose[], deviceName: string): ZigbeeItem[] {
  const found: Found[] = [];
  for (const e of exposes) {
    const part = e.endpoint ?? null;
    const end = part ? `_${part}` : "";
    const main = (word: string, make: Found["make"] | null) => { if (make) found.push({ word, main: true, part, make }); };
    if (e.type === "light") main("Light", lightOf(e, slugOf(`light${end}`)));
    else if (e.type === "cover") main("Blinds", coverOf(e, slugOf(`cover${end}`)));
    else if (e.type === "fan") main("Fan", fanOf(e, slugOf(`fan${end}`)));
    else if (e.type === "climate") main("Heating", heatingOf(e, slugOf(`heating${end}`)));
    else if (e.type === "switch") {
      const state = e.features?.find((x) => x.name === "state");
      // Some makers' settings ("window detection") come as switches too: the real one is called state.
      if (!state?.property || !/^state(_|$)/.test(state.property) || !takes(state)) continue;
      const p = state.property;
      main("Switch", (name) => ({
        kind: "relay", slug: slugOf(p), name, uses: [p],
        read: (v) => isOn(state, v[p]),
        ask: (change) => (change.on === undefined ? null : { [p]: change.on ? state.value_on : state.value_off }),
      }));
    } else if (e.name === "action" && e.type === "enum" && e.property) {
      // Remote buttons. A word with a star stands for many ("recall_*"): the device never sends it like that.
      const p = e.property;
      const presses = (e.values ?? []).filter((x): x is string => typeof x === "string" && x !== "" && !x.includes("*"));
      if (!presses.length) continue;
      found.push({
        word: "Buttons", main: false, part,
        make: (name) => ({ kind: "sensor", slug: slugOf(p), name, sensorType: "remote", unit: "", presses, uses: [p], read: (v) => (typeof v[p] === "string" && v[p] ? v[p] : undefined) }),
      });
    } else if ((e.type === "numeric" || e.type === "binary") && e.property && e.name && says(e)) {
      const p = e.property;
      const known = (e.type === "numeric" ? NUMBERS : YES_NO)[e.name];
      // The device's own settings and technical details stay out; its battery level is worth knowing.
      if (e.name === "battery" ? false : takes(e) || e.category === "config" || e.category === "diagnostic") continue;
      if (!known && (e.type === "binary" || !e.unit)) continue;
      // How far or how fast a remote was turned: part of the press, not a reading.
      if (e.name.startsWith("action_")) continue;
      // A battery's own voltage, in thousandths.
      if (e.name === "voltage" && e.unit === "mV") continue;
      const say = known ?? { sensorType: "number", word: sentence(e.name) };
      found.push({
        word: say.word, main: false, part,
        make: (name) => ({
          kind: "sensor", slug: slugOf(p), name, sensorType: say.sensorType, unit: e.type === "binary" ? "" : (say.unit ?? e.unit ?? ""), uses: [p],
          // A value the device cannot give at the moment comes as null.
          read: (v) => (v[p] === undefined ? undefined : e.type === "binary" ? isOn(e, v[p]) : (num(v[p]) ?? "nan")),
        }),
      });
    }
  }
  const used = new Set<string>(), slugs = new Set<string>();
  const mains = found.filter((x) => x.main).length;
  const out: ZigbeeItem[] = [];
  for (const [i, x] of found.entries()) {
    const partWord = x.part ? x.part.replace(/^l(\d+)$/, "$1").replace(/_/g, " ") : String(i + 1);
    let name = x.main ? (mains === 1 ? deviceName : `${deviceName} ${partWord}`) : x.part ? `${x.word} ${partWord}` : x.word;
    if (found.length === 1) name = deviceName;
    for (let n = 2, base = name; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
    const item = x.make(name);
    if (slugs.has(item.slug)) continue;
    slugs.add(item.slug);
    used.add(name.toLowerCase());
    out.push(item);
  }
  return out;
}

const near = (a: unknown, b: unknown): boolean =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) <= (Math.abs(b) <= 1 ? 0.01 : 1)
  : a && b && typeof a === "object" && typeof b === "object" ? Object.keys(b).every((k) => near((a as Values)[k], (b as Values)[k]))
  : a === b;
/** Whether the device now says what was sent to it (its own steps can be coarser than Nexternel's percents). */
export const saysWhatWasSent = (v: Values, sent: Values): boolean => Object.entries(sent).every(([k, x]) => near(v[k], x));
