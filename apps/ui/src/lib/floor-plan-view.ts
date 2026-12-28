/**
 * From the home's floor plan and its lamps as they are now to what the floor plan picture draws:
 * the shapes of one floor, its doors and windows, its furniture, and each lamp's light (how bright, which colour).
 * Shared by the preview on the Areas page and Floor plan panels.
 */
import { furnitureBlocks, insideShape, isLampItem, isReadingItem, shapeMiddle, type FloorPlan, type FloorPlanPoint } from "@nexternel/domain";
import type { PlanFloor } from "../components/floor-plan/floor-plan-scene";
import { autoLampSpot } from "./floor-plan-edit";
import { parseCapabilityReading } from "../panels/parse-capability-reading";

/** What the plan needs to know about an item. */
export type PlanItem = { id: string; name: string; kind: string; icon?: string | null; unit?: string | null; difference?: boolean; areaId?: string | null; roomId?: string | null; state: { value: unknown; quality?: string } | null };

const WARM = "#ffc878";

function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** How a lamp shines now: 0 = off, up to 1 = full; its colour (warm white unless it has a colour of its own). */
export function lampLight(item: PlanItem): { level: number; colour: string } {
  const v = item.state?.value;
  if (typeof v === "boolean") return { level: v ? 1 : 0, colour: WARM };
  if (v && typeof v === "object") {
    const o = v as { on?: unknown; brightness?: unknown; color?: { h?: unknown; s?: unknown } | null; white?: unknown };
    if (o.on !== true) return { level: 0, colour: WARM };
    const b = typeof o.brightness === "number" ? Math.max(0.05, Math.min(1, o.brightness / 100)) : 1;
    const c = o.color;
    const colour = o.white !== true && c && typeof c.h === "number" ? hslToHex(c.h, typeof c.s === "number" ? Math.min(1, c.s) * 0.85 : 0.85, 0.68) : WARM;
    return { level: b, colour };
  }
  return { level: 0, colour: WARM };
}

/** The Area an item belongs to: its own, else its device's. */
export const itemArea = (i: PlanItem) => i.areaId ?? i.roomId ?? null;

const byName = (a: PlanItem, b: PlanItem) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
const removedLamps = (plan: Pick<FloorPlan, "lamps">) => new Set(plan.lamps.filter((l) => l.hidden === true).map((l) => l.itemId));

/** Lights the plan shows in an Area (every light, unless the owner removed it), in a steady order. */
export function lampsOfArea(items: readonly PlanItem[], areaId: string, plan: Pick<FloorPlan, "lamps">): PlanItem[] {
  const removed = removedLamps(plan);
  return items.filter((i) => itemArea(i) === areaId && isLampItem(i) && !removed.has(i.id)).sort(byName);
}

/** Lights of an Area the owner removed from the plan: Add → Device offers them again. */
export function lampsToAdd(items: readonly PlanItem[], areaId: string, plan: Pick<FloorPlan, "lamps">): PlanItem[] {
  const removed = removedLamps(plan);
  return items.filter((i) => itemArea(i) === areaId && isLampItem(i) && removed.has(i.id)).sort(byName);
}

/** Readings of an Area that are not on the plan yet: Add → Device offers them. */
export function readingsToAdd(items: readonly PlanItem[], areaId: string, plan: Pick<FloorPlan, "readings">): PlanItem[] {
  const shown = new Set(plan.readings.map((r) => r.itemId));
  return items.filter((i) => itemArea(i) === areaId && isReadingItem(i) && !shown.has(i.id)).sort(byName);
}

/** A reading's value as its tile shows it ("21.5 °C"; "—" while it has none). */
export function readingText(item: PlanItem): string {
  const { value, unit } = parseCapabilityReading({ kind: item.kind as never, unit: item.unit ?? null, difference: item.difference, state: item.state as never });
  return unit ? `${value} ${unit}` : value;
}

/** Where each reading of a floor is drawn: where the owner put it, else (its Area changed shape) the middle of its Area. */
export function readingSpots(plan: FloorPlan, floorId: string, items: readonly PlanItem[]): Map<string, FloorPlanPoint> {
  const spots = new Map<string, FloorPlanPoint>();
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const r of plan.readings) {
    const item = byId.get(r.itemId);
    const area = item ? plan.areas.find((a) => a.floorId === floorId && a.areaId === itemArea(item)) : undefined;
    if (!area) continue;
    spots.set(r.itemId, insideShape(r.at, area.corners) ? r.at : shapeMiddle(area.corners));
  }
  return spots;
}

/** Where each lamp of a floor is drawn: where the owner put it, else an automatic spot inside its Area. */
export function lampSpots(plan: FloorPlan, floorId: string, items: readonly PlanItem[]): Map<string, FloorPlanPoint> {
  const spots = new Map<string, FloorPlanPoint>();
  const placed = new Map(plan.lamps.map((l) => [l.itemId, l.at]));
  for (const area of plan.areas.filter((a) => a.floorId === floorId)) {
    const lamps = lampsOfArea(items, area.areaId, plan);
    lamps.forEach((lamp, i) => {
      // a lamp put somewhere that is no longer inside its Area (the shape changed) goes back to its own spot
      const at = placed.get(lamp.id);
      spots.set(lamp.id, at && insideShape(at, area.corners) ? at : autoLampSpot(area.corners, i, lamps.length));
    });
  }
  return spots;
}

/** One floor as the picture draws it. */
export function sceneFloor(plan: FloorPlan, floorId: string, areaNames: ReadonlyMap<string, string>, items: readonly PlanItem[]): PlanFloor {
  const areas = plan.areas.filter((a) => a.floorId === floorId);
  const spots = lampSpots(plan, floorId, items);
  const byId = new Map(items.map((i) => [i.id, i]));
  return {
    id: floorId,
    name: plan.floors.find((f) => f.id === floorId)?.name ?? "",
    areas: areas.map((a) => ({ id: a.areaId, name: areaNames.get(a.areaId) ?? "", corners: a.corners, floor: a.outside ? "grass" : "wood", outside: a.outside })),
    openings: plan.openings.filter((o) => o.floorId === floorId).map((o) => ({ kind: o.kind, from: o.from, to: o.to })),
    lamps: [...spots].map(([id, at]) => {
      const item = byId.get(id)!;
      const { level, colour } = lampLight(item);
      return { id, areaId: itemArea(item) ?? "", at, level, colour };
    }),
    readings: [...readingSpots(plan, floorId, items)].map(([id, at]) => {
      const item = byId.get(id)!;
      return { id, areaId: itemArea(item) ?? "", at, text: readingText(item) };
    }),
    furniture: plan.furniture
      .filter((f) => f.floorId === floorId)
      .flatMap((f) => furnitureBlocks(f).map((b) => ({ at: b.at, size: b.size, colour: b.colour, lift: b.lift, turn: b.turn, round: b.round }))),
  };
}
