/** Energy panels: what they show, their words and colours. The rules are in packages/domain/src/energy.ts. */
import { dateWords, ENERGY_PERIODS, hourMinute, timeText, type Currency, type EnergyKind, type EnergyPeriod } from "@nexternel/domain";
import type { EnergyLook, EnergyNow, EnergyUse } from "../api";

export const ENERGY_SHOW_WORDS = { use: "Consumption", live: "Live power", devices: "Devices" } as const;
export type EnergyShow = keyof typeof ENERGY_SHOW_WORDS;

export const PERIOD_WORDS: Record<EnergyPeriod, string> = { day: "Day", week: "Week", month: "Month", year: "Year" };
const THIS_PERIOD: Record<EnergyPeriod, string> = { day: "today", week: "this week", month: "this month", year: "this year" };

/** What an Energy panel shows (its Edit menu → Content). */
export type EnergyPanelChoice = { show: EnergyShow; period: EnergyPeriod };

export function readEnergyPanel(config: Record<string, unknown> | undefined): EnergyPanelChoice {
  const show = config?.energyShow;
  const period = config?.energyPeriod;
  return {
    show: typeof show === "string" && show in ENERGY_SHOW_WORDS ? (show as EnergyShow) : "use",
    period: ENERGY_PERIODS.includes(period as EnergyPeriod) ? (period as EnergyPeriod) : "day",
  };
}

export function energyPanelTitle(c: EnergyPanelChoice): string {
  return c.show === "live" ? "Live power" : c.show === "devices" ? `Devices ${THIS_PERIOD[c.period]}` : "Energy";
}

// --- colours (chosen to stay apart for colour-blind eyes, in this order) ---

export const SOURCE_COLOURS: Record<EnergyKind, string> = {
  solar: "#f2a600",
  electricity: "#257de0",
  gas: "#f47230",
  heating: "#8a6cf0",
  water: "#1a9fc0",
  battery: "#22a565",
  other: "#a8467f",
};
/** From the bottom of a bar up. */
const STACK: EnergyKind[] = ["solar", "electricity", "gas", "heating", "water", "other", "battery"];
export const stackOrder = (a: { kind: EnergyKind }, b: { kind: EnergyKind }) => STACK.indexOf(a.kind) - STACK.indexOf(b.kind);

export const DEVICE_COLOURS = ["#257de0", "#00a888", "#8a6cf0", "#b08a00", "#d9559b", "#3f8f2f"] as const;
export const ELSE_COLOUR = "#8a929a";

export const ELSE_ICON = "power";

/** Everything else, as its owner made it look. */
export function restLook(look: EnergyLook | null | undefined): { name: string; icon: string; colour: string } {
  return { name: look?.name ?? "Everything else", icon: look?.icon ?? ELSE_ICON, colour: look?.colour ?? ELSE_COLOUR };
}

/**
 * Today's energy of the home by where it came from, in kWh: what the ring is cut into. What the sun made and
 * was sent away was not used here; water and what is counted in m³ are no kWh.
 */
export function energyToday(now: Pick<EnergyNow, "today" | "sentToday">): { parts: { kind: EnergyKind; id: string; used: number }[]; total: number } {
  const parts = now.today
    .filter((t) => t.unit === "kWh")
    .map((t) => ({ kind: t.kind, id: t.id, used: Math.max(0, t.used - (t.kind === "solar" ? now.sentToday : 0)) }))
    .filter((t) => t.used > 0)
    .sort(stackOrder);
  return { parts, total: parts.reduce((a, t) => a + t.used, 0) };
}

// --- numbers ---

export function usedText(n: number, unit: string): string {
  const digits = Math.abs(n) >= 1000 || unit === "L" ? 0 : Math.abs(n) >= 1 || n === 0 ? 1 : 2;
  return `${n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${unit}`;
}

export function wattsText(w: number): string {
  return w >= 9_995 ? `${(w / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kW` : `${Math.round(w).toLocaleString()} W`;
}

/** Along a chart's side: 40p up to a pound, then £. */
export function axisMoney(max: number, c: Currency): (v: number) => string {
  if (max < 1 && c.minor) return (v) => `${Number((v * 100).toFixed(1)).toLocaleString()}${/^[a-z]$/i.test(c.minor!) || c.minor === "¢" ? "" : " "}${c.minor}`;
  const digits = max < 1 ? 2 : max < 5 ? 1 : 0;
  const before = /^[£€$₹¥₺]$|\$$|^R$/.test(c.symbol);
  return (v) => {
    const n = v.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(v) ? 0 : digits, maximumFractionDigits: 2 });
    return before ? `${c.symbol}${n}` : `${n} ${c.symbol}`;
  };
}

// --- dates ---

/** YYYY-MM-DD as that day here (its noon, so no clock change can move it). */
export function dayDate(day: string, plusDays = 0): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d + plusDays, 12);
}

/** The words of a date in the home's order (Settings → General). */
function said(d: Date, o: Intl.DateTimeFormatOptions): string {
  const parts = new Intl.DateTimeFormat("en-GB", o).formatToParts(d);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const [day, month] = [part("day"), part("month")];
  return day && month ? dateWords({ weekday: part("weekday"), day, month, year: part("year") }) : d.toLocaleDateString("en-GB", o);
}

export function ordinal(n: number): string {
  const end = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${end}`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const yearIfOther = (d: Date, now: Date): Intl.DateTimeFormatOptions => (d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" });

/** "Today", "8 – 14 December", "December", "2026". */
export function periodTitle(period: EnergyPeriod, start: string, now = new Date()): string {
  const d = dayDate(start);
  if (period === "day") {
    if (sameDay(d, now)) return "Today";
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (sameDay(d, yesterday)) return "Yesterday";
    return said(d, { day: "numeric", month: "long", ...yearIfOther(d, now) });
  }
  if (period === "week") {
    const end = dayDate(start, 6);
    if ((d <= now && now < dayDate(start, 6)) || sameDay(d, now) || sameDay(end, now)) return "This week";
    const month = d.getMonth() === end.getMonth() ? {} : ({ month: "long" } as const);
    return `${said(d, { day: "numeric", ...month })} – ${said(end, { day: "numeric", month: "long", ...yearIfOther(end, now) })}`;
  }
  if (period === "month") return said(d, { month: "long", ...yearIfOther(d, now) });
  return String(d.getFullYear());
}

/** What the total is compared with: "Yesterday by 17:00", "November by the 16th", or the whole one before. */
export function previousTitle(use: Pick<EnergyUse, "period" | "start" | "before"> & { previous: { until: string | null } }, now = new Date()): string {
  const start = use.before ?? use.start;
  const name = periodTitle(use.period, start, now);
  if (use.previous.until === null) return name;
  const at = new Date(use.previous.until);
  if (use.period === "day") return `${name} by ${timeText(at)}`;
  if (use.period === "week") return `Last week by ${said(at, { weekday: "long" })}`;
  if (use.period === "month") return `${name} by the ${ordinal(at.getDate())}`;
  return `${name} by ${said(at, { day: "numeric", month: "long" })}`;
}

/** Under a bar, and in its pop-up. */
export function barLabels(use: Pick<EnergyUse, "period" | "start" | "bars">): { short: string[]; long: string[] } {
  const n = use.bars.length;
  // The days the clock changes have 23 or 25 hours: those show the real times.
  const hour = (i: number) => (n === 24 ? i : new Date(use.bars[i]!).getHours());
  const out = use.bars.map((_, i): [string, string] => {
    if (use.period === "day") return [hourMinute(hour(i), 0), `${hourMinute(hour(i), 0)} – ${hourMinute((hour(i) + 1) % 24, 0)}`];
    if (use.period === "year") {
      const d = new Date(dayDate(use.start).getFullYear(), i, 1, 12);
      return [said(d, { month: "short" }), said(d, { month: "long", year: "numeric" })];
    }
    const d = dayDate(use.start, i);
    return [use.period === "week" ? said(d, { weekday: "short" }) : String(d.getDate()), said(d, { weekday: "long", day: "numeric", month: "long" })];
  });
  return { short: out.map((x) => x[0]), long: out.map((x) => x[1]) };
}

/** A picture for a device, from its name, until its owner chooses one. */
export function deviceIconId(name: string): string {
  const has = (re: RegExp) => re.test(name);
  if (has(/\b(car|ev|charger|wallbox)\b/i)) return "electric-car";
  if (has(/wash|laundry|dryer|tumble/i)) return "local-laundry-service";
  if (has(/fridge|freezer|kitchen|dish/i)) return "kitchen";
  if (has(/\btv\b|television/i)) return "tv";
  if (has(/heat pump/i)) return "heat-pump";
  if (has(/heat|boiler|radiator/i)) return "whatshot";
  if (has(/light|lamp/i)) return "lightbulb";
  if (has(/computer|\bpc\b|server|desk/i)) return "computer";
  return "power";
}
