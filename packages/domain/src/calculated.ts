/**
 * Calculated readings: one reading worked out from others (an average, a total, the highest, the lowest,
 * a difference). One set of rules for the server that keeps it up to date and the window that shows the
 * result before it is added.
 */

export const CALC_OPS = ["average", "total", "highest", "lowest", "difference"] as const;
export type CalcOp = (typeof CALC_OPS)[number];

/** What happens while one of its readings cannot be used: carry on with the others, or show no value. */
export type CalcWhenMissing = "others" | "none";

export const CALC_OP_WORDS: Record<CalcOp, string> = {
  average: "Average",
  total: "Total",
  highest: "Highest",
  lowest: "Lowest",
  difference: "Difference",
};

/** The kinds of reading that can be calculated with (numbers only), in the order they are offered. */
export const CALC_KINDS = ["temperature", "humidity", "power", "energy", "battery", "co2", "pm1", "pm25", "pm10", "illuminance", "pressure", "voltage", "current", "number"] as const;
const KINDS: ReadonlySet<string> = new Set(CALC_KINDS);
/** Adding these up means something (a total temperature does not). */
const ADDS_UP = new Set(["power", "energy", "current", "number"]);

export const CALC_MIN_SOURCES = 2;
export const CALC_MAX_SOURCES = 50;

export function canCalculateWith(kind: string): boolean {
  return KINDS.has(kind);
}

/** What can be worked out for this kind, the usual choice first. */
export function calcOpsFor(kind: string): CalcOp[] {
  return ADDS_UP.has(kind) ? ["total", "average", "highest", "lowest", "difference"] : ["average", "highest", "lowest", "difference"];
}

/** A total or a difference with a part missing is wrong; an average or a highest is still of use. */
export function calcWhenMissingDefault(op: CalcOp): CalcWhenMissing {
  return op === "total" || op === "difference" ? "none" : "others";
}

// --- units ---

/** unit → [family, factor, offset]: value in the family's base unit = value × factor + offset. */
const UNITS: Record<string, readonly [string, number, number]> = {
  mW: ["power", 0.001, 0],
  W: ["power", 1, 0],
  kW: ["power", 1000, 0],
  MW: ["power", 1_000_000, 0],
  Wh: ["energy", 1, 0],
  kWh: ["energy", 1000, 0],
  MWh: ["energy", 1_000_000, 0],
  MJ: ["energy", 1_000_000 / 3600, 0],
  GJ: ["energy", 1_000_000_000 / 3600, 0],
  L: ["volume", 0.001, 0],
  "m³": ["volume", 1, 0],
  "ft³": ["volume", 0.028316846592, 0],
  gal: ["volume", 0.003785411784, 0],
  mV: ["voltage", 0.001, 0],
  V: ["voltage", 1, 0],
  kV: ["voltage", 1000, 0],
  mA: ["current", 0.001, 0],
  A: ["current", 1, 0],
  "°C": ["temperature", 1, 0],
  "°F": ["temperature", 5 / 9, -160 / 9],
  K: ["temperature", 1, -273.15],
  Pa: ["pressure", 0.01, 0],
  hPa: ["pressure", 1, 0],
  mbar: ["pressure", 1, 0],
  kPa: ["pressure", 10, 0],
  bar: ["pressure", 1000, 0],
  mmHg: ["pressure", 1.333224, 0],
  inHg: ["pressure", 33.86389, 0],
};

/** The same unit written another way. */
export function plainUnit(unit: string | null | undefined): string {
  const u = (unit ?? "").trim().replace(/μ/g, "µ");
  if (u === "C" || u === "ºC") return "°C";
  if (u === "F" || u === "ºF") return "°F";
  if (u === "l" || /^lit(er|re)s?$/i.test(u)) return "L";
  if (/^gal(lons?)?$/i.test(u)) return "gal";
  return u.replace(/^ug\//, "µg/").replace(/m3$/, "m³").replace(/^ft3$/, "ft³");
}

/** Readings can be put together when their units are of one family (W and kW; % only with %). */
export function unitFamily(unit: string | null | undefined): string {
  const u = plainUnit(unit);
  return UNITS[u]?.[0] ?? u;
}

/** The value in another unit; null when the two cannot be compared. */
export function convertUnit(value: number, from: string | null | undefined, to: string | null | undefined): number | null {
  const a = plainUnit(from);
  const b = plainUnit(to);
  if (a === b) return value;
  const x = UNITS[a];
  const y = UNITS[b];
  if (!x || !y || x[0] !== y[0]) return null;
  return (value * x[1] + x[2] - y[2]) / y[1];
}

// --- working it out ---

/** A live value as a number, or null (some devices send numbers as text). */
export function numberOf(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value.trim()) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

export type CalcInput = { value: number | null; unit: string | null };

/**
 * The result in `unit`, and how many readings it was made from. Difference: the first reading minus all
 * the others. No value when nothing can be used, when the first of a difference cannot, or when one
 * cannot and the owner chose "show no value".
 */
export function calculate(op: CalcOp, whenMissing: CalcWhenMissing, unit: string | null, sources: readonly CalcInput[]): { value: number | null; used: number } {
  const all = sources.map((s) => (s.value === null ? null : convertUnit(s.value, s.unit, unit)));
  const good = all.filter((v): v is number => v !== null);
  const none = { value: null, used: good.length };
  if (!good.length) return none;
  if (whenMissing === "none" && good.length < all.length) return none;
  if (op === "difference" && (all[0] === null || good.length < 2)) return none;
  const sum = good.reduce((a, b) => a + b, 0);
  const result =
    op === "average" ? sum / good.length
    : op === "total" ? sum
    : op === "highest" ? Math.max(...good)
    : op === "lowest" ? Math.min(...good)
    : good[0]! - (sum - good[0]!);
  // Three decimals: enough for kW and kWh, and no 0.30000000000000004.
  return { value: Math.round(result * 1000) / 1000 + 0, used: good.length };
}

/** Whether a calculated reading could ever have a value with these readings (some may have been removed). */
export function calcCanWork(op: CalcOp, sources: readonly { gone: boolean }[]): boolean {
  const left = sources.filter((s) => !s.gone).length;
  return op === "difference" ? left >= 2 && !sources[0]!.gone : left >= 1;
}

/** Whether `start` is made from `target`, directly or through other calculated readings (or is it). */
export function isMadeFrom(start: string, target: string, sourcesOf: (id: string) => readonly string[] | null | undefined): boolean {
  const seen = new Set<string>();
  const look = [start];
  while (look.length) {
    const id = look.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    look.push(...(sourcesOf(id) ?? []));
  }
  return false;
}
