/** From the use kept per half hour (or per day) to what an Energy panel shows. No database here. */
import { priceOn, standingPerDay, type EnergyKind, type EnergyPrice } from "@nexternel/domain";
import { dayOf } from "./period.js";

/** Electricity sent to the grid is kept under this key. */
export const SENT_KEY = "sent";

export type UseRow = { key: string; at: number; used: number };
export type SumSource = { id: string; kind: EnergyKind; unit: string; kwhPerM3: number | null; prices: EnergyPrice[] };

export type SourceSum = { id: string; unit: string; used: number; cost: number | null; standing: number | null; bars: number[]; costBars: (number | null)[] };
export type DeviceSum = { id: string; used: number; cost: number | null };

const r = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d + 0;

/** The unit a source is shown in. */
export function shownUnit(s: Pick<SumSource, "unit" | "kwhPerM3">): string {
  return s.kwhPerM3 ? "kWh" : s.unit;
}

/**
 * `bars`: the starts of the bars, `end`: the end of the last one. `firstDay` per source: the standing charge
 * counts from the first day there is anything to show; `lastDay`: today, or the period's last day.
 */
export function sumUse(o: { rows: UseRow[]; sources: SumSource[]; deviceIds: string[]; bars: number[]; end: number; perDay: boolean; firstDay: Map<string, string>; days: string[] }): {
  sources: SourceSum[];
  devices: DeviceSum[];
  everythingElse: DeviceSum | null;
  sent: number;
} {
  const byKey = new Map<string, Map<number, number>>();
  for (const row of o.rows) {
    const m = byKey.get(row.key) ?? new Map<number, number>();
    m.set(row.at, (m.get(row.at) ?? 0) + row.used);
    byKey.set(row.key, m);
  }
  const barOf = (at: number) => {
    let i = o.bars.length - 1;
    while (i > 0 && o.bars[i]! > at) i--;
    return i;
  };

  const sources = o.sources.map((s): SourceSum => {
    const times = s.kwhPerM3 ?? 1;
    const bars = o.bars.map(() => 0);
    const costBars = o.bars.map(() => 0);
    let used = 0;
    let cost = 0;
    for (const [at, raw] of byKey.get(s.id) ?? []) {
      const amount = raw * times;
      const i = barOf(at);
      used += amount;
      bars[i]! += amount;
      const price = priceOn(s.prices, dayOf(at));
      if (price) {
        cost += amount * price.unitPrice;
        costBars[i]! += amount * price.unitPrice;
      }
    }
    let standing = 0;
    const first = o.firstDay.get(s.id);
    for (const day of o.days) {
      if (!first || day < first) continue;
      const price = priceOn(s.prices, day);
      if (!price) continue;
      const part = standingPerDay(price, day);
      standing += part;
      // In a day's own hours it has no place; in a bar of whole days it has.
      if (o.perDay) costBars[barOf(new Date(`${day}T12:00:00`).getTime())]! += part;
    }
    const priced = s.kind !== "solar" && s.prices.length > 0;
    return {
      id: s.id,
      unit: shownUnit(s),
      used: r(used),
      cost: priced ? r(cost + standing) : null,
      standing: priced ? r(standing) : null,
      bars: bars.map((b) => r(b)),
      costBars: costBars.map((b) => (priced ? r(b) : null)),
    };
  });

  // Devices: their share of the electricity that had to be bought (solar is free).
  const grid = o.sources.find((s) => s.kind === "electricity");
  const solar = o.sources.find((s) => s.kind === "solar");
  const gridUse = grid ? byKey.get(grid.id) : undefined;
  const solarUse = solar ? byKey.get(solar.id) : undefined;
  const sentUse = byKey.get(SENT_KEY);
  const homeAt = (at: number) => Math.max(0, (gridUse?.get(at) ?? 0) + (solarUse?.get(at) ?? 0) - (sentUse?.get(at) ?? 0));
  const bought = (at: number) => {
    const home = homeAt(at);
    return solarUse && home > 0 ? Math.min(1, (gridUse?.get(at) ?? 0) / home) : 1;
  };
  const priced = Boolean(grid?.prices.length);
  const devices = o.deviceIds.map((id): DeviceSum => {
    let used = 0;
    let cost = 0;
    for (const [at, amount] of byKey.get(id) ?? []) {
      used += amount;
      cost += amount * bought(at) * (grid ? (priceOn(grid.prices, dayOf(at))?.unitPrice ?? 0) : 0);
    }
    return { id, used: r(used), cost: priced ? r(cost) : null };
  });

  let everythingElse: DeviceSum | null = null;
  const sent = [...(sentUse?.values() ?? [])].reduce((a, b) => a + b, 0);
  if (grid && devices.length) {
    const g = sources.find((s) => s.id === grid.id)!;
    const made = solar ? sources.find((s) => s.id === solar.id)!.used : 0;
    const used = Math.max(0, g.used + made - sent - devices.reduce((a, d) => a + d.used, 0));
    const cost = g.cost === null ? null : Math.max(0, g.cost - (g.standing ?? 0) - devices.reduce((a, d) => a + (d.cost ?? 0), 0));
    everythingElse = { id: "else", used: r(used), cost: cost === null ? null : r(cost) };
  }
  return { sources, devices, everythingElse, sent: r(sent) };
}
