/** Which readings belong together: a plug's "Power" and "Energy today" are one device in the list. */
import { energyDeviceName, unitFamily } from "@nexternel/domain";
import type { CapabilityRow } from "../capabilities/store.js";

/** What one measured device has: the reading it is added up from, and its power now. */
export type Measured = { id: string; name: string; room: string | null; itemIds: string[]; totalItem: CapabilityRow | null; powerItem: CapabilityRow | null };

/** Readings that are not what a device is using. */
const OTHER_USE = /\b(yesterday|last|previous|export(ed)?|return(ed)?|sent|reactive|apparent|factor|limit|max(imum)?|min(imum)?|peak|average)\b/i;

const isPower = (c: CapabilityRow) => unitFamily(c.unit) === "power";
/** A total so far is better than one that starts again each day, which is better than one per month. */
const totalRank = (c: CapabilityRow) => (/month|week|year/i.test(c.original_name) ? 2 : /today|daily|day/i.test(c.original_name) ? 1 : 0);

export function measuredDevices(items: CapabilityRow[]): Measured[] {
  const groups = new Map<string, Measured>();
  for (const c of items) {
    const family = unitFamily(c.unit);
    if ((family !== "energy" && family !== "power") || c.source_type !== "sensor" || OTHER_USE.test(c.original_name)) continue;
    const name = energyDeviceName(c.device_name, c.name);
    const key = `${c.device_id} ${name}`;
    const g = groups.get(key) ?? { id: c.id, name, room: c.room_name, itemIds: [], totalItem: null, powerItem: null };
    g.itemIds.push(c.id);
    if (isPower(c)) {
      if (!g.powerItem || c.name.length < g.powerItem.name.length) g.powerItem = c;
    } else if (!g.totalItem || totalRank(c) < totalRank(g.totalItem)) g.totalItem = c;
    g.id = (g.totalItem ?? g.powerItem)!.id;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The power now that goes with a meter's reading: itself, or the one beside it on the same device. */
export function powerItemFor(item: CapabilityRow, items: CapabilityRow[]): CapabilityRow | null {
  if (isPower(item)) return item;
  const own = items.filter((c) => c.device_id === item.device_id);
  const beside = measuredDevices(own).find((m) => m.itemIds.includes(item.id))?.powerItem;
  if (beside) return beside;
  const powers = own.filter((c) => isPower(c) && !OTHER_USE.test(c.original_name));
  return powers.length === 1 ? powers[0]! : null;
}
