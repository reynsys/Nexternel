/** Energy in a backup: the meters, prices and devices, and what was used per hour of each day. */
import { ENERGY_KINDS, STANDING_EVERY, type EnergyPrice } from "@nexternel/domain";
import type pg from "pg";
import { dayOf, midnightBefore, parseDay } from "./period.js";
import { listDeviceItems, listSources, readCosts, readCurrency, readLooks, readUse, saveMeta, type EnergyLook, type EnergyLooks, type EnergySource } from "./store.js";
import { SENT_KEY } from "./sums.js";

export type ExportedEnergy = {
  currency: string | null;
  /** Costs are shown; null or absent: not chosen. */
  costs?: boolean | null;
  looks?: EnergyLooks;
  sources: EnergySource[];
  devices: string[];
  /** key → day → use in each hour since its midnight. */
  use: Record<string, Record<string, number[]>>;
};

const HOUR = 3_600_000;

export async function exportEnergy(): Promise<ExportedEnergy> {
  const [currency, costs, looks, sources, devices] = await Promise.all([readCurrency(), readCosts(), readLooks(), listSources(), listDeviceItems()]);
  const use: ExportedEnergy["use"] = {};
  for (const r of await readUse([...sources.map((s) => s.id), SENT_KEY, ...devices], 0, Date.now() + HOUR, "slot")) {
    const day = dayOf(r.at);
    const hours = ((use[r.key] ??= {})[day] ??= []);
    const h = Math.floor((r.at - midnightBefore(r.at)) / HOUR);
    while (hours.length <= h) hours.push(0);
    hours[h] = Math.round((hours[h]! + r.used) * 1000) / 1000;
  }
  return { currency, costs, looks, sources, devices, use };
}

export function readPrices(raw: unknown): EnergyPrice[] {
  const out = new Map<string, EnergyPrice>();
  for (const p of Array.isArray(raw) ? raw : []) {
    const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1_000_000 ? v : null);
    const unitPrice = amount(p?.unitPrice);
    const standing = amount(p?.standing);
    if (typeof p?.from !== "string" || parseDay(p.from) === null || unitPrice === null || standing === null || !STANDING_EVERY.includes(p.every)) continue;
    out.set(p.from, { from: p.from, unitPrice, standing, every: p.every });
  }
  return [...out.values()].sort((a, b) => b.from.localeCompare(a.from)).slice(0, 200);
}

/** A name, an icon id and a colour, as far as each is right; null when nothing is left. */
export function readLook(raw: unknown): EnergyLook | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.replace(/\s+/g, " ").trim().slice(0, 40) : "";
  const icon = typeof o.icon === "string" && /^[a-z0-9-]{1,60}$/.test(o.icon) && o.icon !== "auto" ? o.icon : "";
  const colour = typeof o.colour === "string" && /^#[0-9a-f]{6}$/i.test(o.colour) ? o.colour.toLowerCase() : "";
  return name || icon || colour ? { ...(name ? { name } : {}), ...(icon ? { icon } : {}), ...(colour ? { colour } : {}) } : null;
}

/** A backup without energy (made before it existed) changes nothing here. */
export async function restoreEnergy(client: pg.PoolClient, e: ExportedEnergy | undefined): Promise<void> {
  if (!e || !Array.isArray(e.sources)) return;
  await client.query(`DELETE FROM energy_sources; DELETE FROM energy_devices; DELETE FROM energy_use; DELETE FROM energy_meters;`);
  for (const s of e.sources) {
    if (!ENERGY_KINDS.includes(s?.kind)) continue;
    await client.query(
      `INSERT INTO energy_sources (id, kind, name, item_id, sent_item_id, unit, kwh_per_m3, prices, charge_item_id, fills_above_zero, second_item_id) VALUES ($1::uuid,$2,$3,$4::uuid,$5::uuid,$6,$7,$8::jsonb,$9::uuid,$10,$11::uuid)`,
      [s.id, s.kind, s.name, s.itemId, s.sentItemId, s.unit, s.kwhPerM3, JSON.stringify(readPrices(s.prices)), s.chargeItemId ?? null, s.fillsAboveZero ?? true, s.secondItemId ?? null]
    );
  }
  await client.query(`INSERT INTO energy_devices (item_id) SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING`, [Array.isArray(e.devices) ? e.devices : []]);
  const keys: string[] = [];
  const at: number[] = [];
  const used: number[] = [];
  for (const [key, days] of Object.entries(e.use ?? {})) {
    for (const [day, hours] of Object.entries(days)) {
      const start = parseDay(day);
      if (start === null || !Array.isArray(hours)) continue;
      hours.forEach((n, h) => {
        if (!Number.isFinite(n) || !n) return;
        keys.push(key);
        at.push(start + h * HOUR);
        used.push(n);
      });
    }
  }
  await client.query(
    `INSERT INTO energy_use (key, slot, used) SELECT k, to_timestamp(t / 1000.0), u FROM unnest($1::text[], $2::double precision[], $3::double precision[]) AS x(k, t, u) ON CONFLICT DO NOTHING`,
    [keys, at, used]
  );
  if (typeof e.currency === "string") await saveMeta({ currency: e.currency }, client);
  await saveMeta({ looks: Object.fromEntries(Object.entries(e.looks ?? {}).flatMap(([id, l]) => (readLook(l) ? [[id, readLook(l)!]] : []))) }, client);
  if (typeof e.costs === "boolean") await saveMeta({ costs: e.costs }, client);
}
