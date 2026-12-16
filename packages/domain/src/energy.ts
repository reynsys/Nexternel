/**
 * Energy: what a home uses and what it costs (Settings → Energy, Energy panels). The words, units and
 * price rules, shared by the server that adds it up and the screens that show it.
 */
import { convertUnit, unitFamily } from "./calculated.js";

/**
 * What a home can measure. One of each, except "other", which has its own name. A battery only holds what
 * was bought or made: it is in the Live power picture, never added up as use.
 */
export const ENERGY_KINDS = ["electricity", "gas", "solar", "battery", "water", "heating", "other"] as const;
export type EnergyKind = (typeof ENERGY_KINDS)[number];

export const ENERGY_KIND_WORDS: Record<EnergyKind, string> = {
  electricity: "Electricity",
  gas: "Gas",
  solar: "Solar",
  battery: "Battery",
  water: "Water",
  heating: "District heating",
  other: "Other",
};

export const ENERGY_PERIODS = ["day", "week", "month", "year"] as const;
export type EnergyPeriod = (typeof ENERGY_PERIODS)[number];

/** How often the standing charge is paid. */
export const STANDING_EVERY = ["day", "month", "year"] as const;
export type StandingEvery = (typeof STANDING_EVERY)[number];

/** Gas measured in m³, shown in kWh: what one m³ gives (the figure is on the bill). */
export const GAS_KWH_PER_M3 = 11.2;

/** Whether a reading with this unit can measure this. */
export function measuresEnergy(kind: EnergyKind, unit: string | null | undefined): boolean {
  const family = unitFamily(unit);
  switch (kind) {
    case "electricity":
    case "solar":
      return family === "energy" || family === "power";
    case "battery":
      return family === "power";
    case "gas":
      return family === "volume" || family === "energy";
    case "water":
      return family === "volume";
    case "heating":
      return family === "energy" || family === "power" || family === "volume";
    case "other":
      return family === "energy" || family === "power" || family === "volume" || family === "kg";
  }
}

/** The unit its use is kept in: kWh for energy and power, else the meter's own (litres as m³). */
export function energyUnitFor(unit: string | null | undefined): string {
  const family = unitFamily(unit);
  if (family === "energy" || family === "power") return "kWh";
  if (family === "volume") return convertUnit(1, unit, "ft³") === 1 ? "ft³" : convertUnit(1, unit, "gal") === 1 ? "gal" : "m³";
  return (unit ?? "").trim();
}

// --- money ---

/** `minor`: how prices per unit are written on bills there (26.3 p), or null (2.15 kr). */
export type Currency = { code: string; name: string; symbol: string; minor: string | null };

export const CURRENCIES: readonly Currency[] = [
  { code: "GBP", name: "Pound", symbol: "£", minor: "p" },
  { code: "EUR", name: "Euro", symbol: "€", minor: "c" },
  { code: "USD", name: "US dollar", symbol: "$", minor: "¢" },
  { code: "AUD", name: "Australian dollar", symbol: "A$", minor: "c" },
  { code: "BRL", name: "Brazilian real", symbol: "R$", minor: null },
  { code: "CAD", name: "Canadian dollar", symbol: "C$", minor: "¢" },
  { code: "CHF", name: "Swiss franc", symbol: "CHF", minor: "Rp." },
  { code: "CZK", name: "Czech koruna", symbol: "Kč", minor: null },
  { code: "DKK", name: "Danish krone", symbol: "kr", minor: null },
  { code: "HUF", name: "Hungarian forint", symbol: "Ft", minor: null },
  { code: "INR", name: "Indian rupee", symbol: "₹", minor: null },
  { code: "JPY", name: "Japanese yen", symbol: "¥", minor: null },
  { code: "NOK", name: "Norwegian krone", symbol: "kr", minor: null },
  { code: "NZD", name: "New Zealand dollar", symbol: "NZ$", minor: "c" },
  { code: "PLN", name: "Polish zloty", symbol: "zł", minor: null },
  { code: "RON", name: "Romanian leu", symbol: "lei", minor: null },
  { code: "SEK", name: "Swedish krona", symbol: "kr", minor: null },
  { code: "TRY", name: "Turkish lira", symbol: "₺", minor: null },
  { code: "ZAR", name: "South African rand", symbol: "R", minor: "c" },
];

export function currencyOf(code: string | null | undefined): Currency {
  return CURRENCIES.find((c) => c.code === code) ?? CURRENCIES[0]!;
}

/** An amount as it is written: £3.75, 3.75 kr. */
export function moneyText(amount: number, currency: Currency): string {
  const n = Math.abs(amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = amount < 0 && Number(Math.abs(amount).toFixed(2)) > 0 ? "−" : "";
  return /^[£€$₹¥₺]$|\$$|^R$/.test(currency.symbol) ? `${sign}${currency.symbol}${n}` : `${sign}${n} ${currency.symbol}`;
}

/** A price: from this day (YYYY-MM-DD) until the next one. Amounts in whole pounds, euros … */
export type EnergyPrice = { from: string; unitPrice: number; standing: number; every: StandingEvery };

/** The price on a day, or null when none had started yet. `prices` in any order. */
export function priceOn(prices: readonly EnergyPrice[], day: string): EnergyPrice | null {
  let best: EnergyPrice | null = null;
  for (const p of prices) if (p.from <= day && (!best || p.from > best.from)) best = p;
  return best;
}

/** One day's part of the standing charge. */
export function standingPerDay(price: EnergyPrice, day: string): number {
  if (price.every === "day") return price.standing;
  const [y, m] = day.split("-").map(Number) as [number, number];
  if (price.every === "month") return price.standing / new Date(Date.UTC(y, m, 0)).getUTCDate();
  return price.standing / ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365);
}

// --- a device's name in the list ---

const PLAIN_WORDS = /^(active |live |current |total |daily |today'?s? ?)*(power|energy|total|consumption|usage|use)( (today|total|consumption|usage|used|now))*$/i;

/** "Desk plug" for its only reading "Power"; "Garage · Charger" for "Charger power" on a board with more. */
export function energyDeviceName(deviceName: string, itemName: string): string {
  const own = itemName.trim();
  if (PLAIN_WORDS.test(own) || own.toLowerCase() === deviceName.trim().toLowerCase()) return deviceName;
  // "House - Daily Energy" and "House - Power Consumption" are both "House".
  const short = own.replace(/([\s\-–—:·]+(daily|today|total|live|current|active|power|energy|consumption|usage|used|now))+$/i, "").trim() || own;
  return short.toLowerCase() === deviceName.trim().toLowerCase() ? deviceName : `${deviceName} · ${short}`;
}
