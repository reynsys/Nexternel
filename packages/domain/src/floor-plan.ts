/**
 * The floor plan of the home: drawn once on the Areas page (Floor plan tab), shown by Floor plan panels.
 * One plan per home. Each Area that is drawn has one shape (its corners, in metres, on a floor);
 * doors and windows lie on the walls; lamps are items placed where they hang; furniture stands on a floor.
 * Areas and items are only referred to by id: their names, devices and states live in their own places.
 */
import { z } from "zod";

export const FLOOR_PLAN_LIMITS = {
  floors: 10,
  areas: 200,
  corners: 40,
  openings: 600,
  lamps: 600,
  readings: 600,
  furniture: 600,
  /** How far from the first corner anything may be, in metres (stops a wild drag going to infinity). */
  metres: 200,
  floorName: 40,
} as const;

/** Snapping while drawing: every corner on a 10 cm step (shapes stay tidy and walls line up). */
export const FLOOR_PLAN_STEP = 0.1;

const metre = z.number().finite().min(-FLOOR_PLAN_LIMITS.metres).max(FLOOR_PLAN_LIMITS.metres);
export const FloorPlanPointSchema = z.tuple([metre, metre]);
const floorId = z.string().regex(/^[a-z0-9-]{1,40}$/);

export const FloorPlanFloorSchema = z.object({
  id: floorId,
  name: z.string().trim().min(1).max(FLOOR_PLAN_LIMITS.floorName),
});
export const FloorPlanAreaSchema = z.object({
  areaId: z.string().min(1).max(100),
  floorId,
  corners: z.array(FloorPlanPointSchema).min(3).max(FLOOR_PLAN_LIMITS.corners),
  /** Outside (garden, drive): drawn without walls. */
  outside: z.boolean().default(false),
});
export const FloorPlanOpeningSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  floorId,
  kind: z.enum(["door", "window"]),
  from: FloorPlanPointSchema,
  to: FloorPlanPointSchema,
});
export const FloorPlanLampSchema = z.object({
  itemId: z.string().min(1).max(100),
  at: FloorPlanPointSchema,
  /** true = a light the owner removed from the plan (the device itself stays); false = shown again. */
  hidden: z.boolean().optional(),
});
/** A reading the owner put on the plan (Add → Device): shown as a small tile with its value. */
export const FloorPlanReadingSchema = z.object({
  itemId: z.string().min(1).max(100),
  at: FloorPlanPointSchema,
});
/** Every piece of furniture that can be placed, in the order the Add list shows them. */
export const FURNITURE_KINDS = [
  "bed", "single-bed", "sofa", "armchair", "table", "chair", "desk", "wardrobe", "cupboard",
  "counter", "cooker", "fridge", "bath", "shower", "toilet", "washbasin", "tv", "car", "plant",
] as const;
export type FurnitureKind = (typeof FURNITURE_KINDS)[number];

const side = z.number().finite().min(0.2).max(20);
export const FloorPlanFurnitureSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  floorId,
  kind: z.enum(FURNITURE_KINDS),
  /** The middle of the piece. */
  at: FloorPlanPointSchema,
  /** Width and depth in metres, before turning. */
  size: z.tuple([side, side]),
  /** Turned by a quarter at a time (degrees). */
  turn: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
});

export const FloorPlanSchema = z.object({
  floors: z.array(FloorPlanFloorSchema).min(1).max(FLOOR_PLAN_LIMITS.floors),
  areas: z.array(FloorPlanAreaSchema).max(FLOOR_PLAN_LIMITS.areas).default([]),
  openings: z.array(FloorPlanOpeningSchema).max(FLOOR_PLAN_LIMITS.openings).default([]),
  lamps: z.array(FloorPlanLampSchema).max(FLOOR_PLAN_LIMITS.lamps).default([]),
  readings: z.array(FloorPlanReadingSchema).max(FLOOR_PLAN_LIMITS.readings).default([]),
  furniture: z.array(FloorPlanFurnitureSchema).max(FLOOR_PLAN_LIMITS.furniture).default([]),
});

export type FloorPlanPoint = z.infer<typeof FloorPlanPointSchema>;
export type FloorPlanFloor = z.infer<typeof FloorPlanFloorSchema>;
export type FloorPlanArea = z.infer<typeof FloorPlanAreaSchema>;
export type FloorPlanOpening = z.infer<typeof FloorPlanOpeningSchema>;
export type FloorPlanLamp = z.infer<typeof FloorPlanLampSchema>;
export type FloorPlanReading = z.infer<typeof FloorPlanReadingSchema>;
export type FloorPlanFurniture = z.infer<typeof FloorPlanFurnitureSchema>;
export type FloorPlan = z.infer<typeof FloorPlanSchema>;

/** A home that has not drawn anything yet: one floor, nothing on it. */
export function emptyFloorPlan(): FloorPlan {
  return { floors: [{ id: "ground", name: "Ground floor" }], areas: [], openings: [], lamps: [], readings: [], furniture: [] };
}

/** A stored plan, or an empty one when it is missing or cannot be read (never stops a page). */
export function readFloorPlan(raw: unknown): FloorPlan {
  const parsed = FloorPlanSchema.safeParse(raw);
  return parsed.success ? parsed.data : emptyFloorPlan();
}

/**
 * The plan as it fits the home today: Areas and lamps that were removed are left out, each Area has
 * one shape, shapes on a floor that is gone move to the first floor; its openings and furniture are left out.
 */
export function tidyFloorPlan(plan: FloorPlan, known: { areaIds: ReadonlySet<string>; itemIds: ReadonlySet<string> }): FloorPlan {
  const floors = plan.floors.filter((f, i) => plan.floors.findIndex((g) => g.id === f.id) === i);
  const first = floors[0]?.id ?? "ground";
  const floorIds = new Set(floors.map((f) => f.id));
  const seen = new Set<string>();
  const areas = plan.areas.filter((a) => {
    if (!known.areaIds.has(a.areaId) || seen.has(a.areaId)) return false;
    seen.add(a.areaId);
    return true;
  }).map((a) => (floorIds.has(a.floorId) ? a : { ...a, floorId: first }));
  const lampSeen = new Set<string>();
  const lamps = plan.lamps.filter((l) => {
    if (!known.itemIds.has(l.itemId) || lampSeen.has(l.itemId)) return false;
    lampSeen.add(l.itemId);
    return true;
  });
  const readingSeen = new Set<string>();
  const readings = (plan.readings ?? []).filter((r) => {
    if (!known.itemIds.has(r.itemId) || readingSeen.has(r.itemId)) return false;
    readingSeen.add(r.itemId);
    return true;
  });
  return {
    floors: floors.length ? floors : emptyFloorPlan().floors,
    areas,
    openings: plan.openings.filter((o) => floorIds.has(o.floorId)),
    lamps,
    readings,
    furniture: plan.furniture.filter((f) => floorIds.has(f.floorId)),
  };
}

/**
 * A lamp, for the floor plan: an item of the kind "light", or a switch / brightness / colour the owner
 * shows with a bulb icon. Sockets and other switches are never drawn as lamps.
 */
export function isLampItem(item: { kind: string; icon?: string | null }): boolean {
  if (item.kind === "light") return true;
  return ["switch", "brightness", "colour"].includes(item.kind) && /^lightbulb/.test(item.icon ?? "");
}

/** Readings that can be put on the plan (Add → Device): measured numbers, never switches or sockets. */
export const FLOOR_PLAN_READING_KINDS = [
  "temperature", "humidity", "pressure", "co2", "pm1", "pm25", "pm10", "illuminance",
  "power", "energy", "voltage", "current", "battery", "number",
] as const;
export function isReadingItem(item: { kind: string }): boolean {
  return (FLOOR_PLAN_READING_KINDS as readonly string[]).includes(item.kind);
}

/** Rounded to the drawing step (10 cm), without the tiny leftovers of decimal sums. */
export function snapMetre(v: number, step = FLOOR_PLAN_STEP): number {
  return Math.round(Math.round(v / step) * step * 1000) / 1000;
}

export function shapeBounds(corners: readonly FloorPlanPoint[]): { x0: number; y0: number; x1: number; y1: number } {
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Whether a point is inside a shape (corners in order, any shape). */
export function insideShape(p: FloorPlanPoint, corners: readonly FloorPlanPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [xi, yi] = corners[i]!;
    const [xj, yj] = corners[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function crosses(a: FloorPlanPoint, b: FloorPlanPoint, c: FloorPlanPoint, d: FloorPlanPoint): boolean {
  const side = (p: FloorPlanPoint, q: FloorPlanPoint, r: FloorPlanPoint) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
}

/** A shape whose sides never cross each other (a figure 8 is not a room). */
export function isSimpleShape(corners: readonly FloorPlanPoint[]): boolean {
  const n = corners.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      if (crosses(corners[i]!, corners[(i + 1) % n]!, corners[j]!, corners[(j + 1) % n]!)) return false;
    }
  }
  return Math.abs(shapeArea(corners)) > 0.01;
}

/** Signed area in square metres (positive or negative by the order of the corners). */
export function shapeArea(corners: readonly FloorPlanPoint[]): number {
  let s = 0;
  for (let i = 0; i < corners.length; i++) {
    const [x0, y0] = corners[i]!;
    const [x1, y1] = corners[(i + 1) % corners.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
}

function distToSide(p: FloorPlanPoint, a: FloorPlanPoint, b: FloorPlanPoint): number {
  const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * (b[0] - a[0])), p[1] - (a[1] + t * (b[1] - a[1])));
}

/** How far a point is from the nearest side of a shape, in metres. */
export function distanceToSides(p: FloorPlanPoint, corners: readonly FloorPlanPoint[]): number {
  return Math.min(...corners.map((c, i) => distToSide(p, c, corners[(i + 1) % corners.length]!)));
}

const middles = new WeakMap<readonly FloorPlanPoint[], FloorPlanPoint>();

/**
 * The middle of a shape, where its name goes: well inside it (away from its sides), as near to the
 * middle of its outline as that allows. For a rectangle this is its centre; for an L shape, inside its
 * wide part rather than on the inner corner.
 */
export function shapeMiddle(corners: readonly FloorPlanPoint[]): FloorPlanPoint {
  let m = middles.get(corners);
  if (!m) middles.set(corners, (m = findMiddle(corners)));
  return m;
}
function findMiddle(corners: readonly FloorPlanPoint[]): FloorPlanPoint {
  const b = shapeBounds(corners);
  const centre: FloorPlanPoint = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const step = Math.max(0.1, Math.max(b.x1 - b.x0, b.y1 - b.y0) / 40);
  const spots: [FloorPlanPoint, number][] = insideShape(centre, corners) ? [[centre, distanceToSides(centre, corners)]] : [];
  for (let x = b.x0 + step / 2; x < b.x1; x += step) {
    for (let y = b.y0 + step / 2; y < b.y1; y += step) {
      if (insideShape([x, y], corners)) spots.push([[x, y], distanceToSides([x, y], corners)]);
    }
  }
  if (!spots.length) return centre;
  const want = Math.min(1.2, Math.max(...spots.map((s) => s[1]))) - 0.01;
  let best = spots[0]![0], near = Infinity;
  for (const [p, d] of spots) {
    if (d < want) continue;
    const n = Math.hypot(p[0] - centre[0], p[1] - centre[1]);
    if (n < near) {
      near = n;
      best = p;
    }
  }
  return [Math.round(best[0] * 100) / 100, Math.round(best[1] * 100) / 100];
}

/** Whether two shapes cover some of the same floor (sharing a wall is fine). */
export function shapesOverlap(a: readonly FloorPlanPoint[], b: readonly FloorPlanPoint[]): boolean {
  const ba = shapeBounds(a), bb = shapeBounds(b);
  const x0 = Math.max(ba.x0, bb.x0), x1 = Math.min(ba.x1, bb.x1), y0 = Math.max(ba.y0, bb.y0), y1 = Math.min(ba.y1, bb.y1);
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return false;
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (crosses(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!)) return true;
    }
  }
  // one inside the other, or the same outline: look at small squares where both could be
  const step = Math.max(0.05, Math.max(x1 - x0, y1 - y0) / 50);
  for (let x = x0 + step / 2; x < x1; x += step) {
    for (let y = y0 + step / 2; y < y1; y += step) {
      if (insideShape([x, y], a) && insideShape([x, y], b)) return true;
    }
  }
  return false;
}

export function rectangleCorners(x: number, y: number, w: number, d: number): FloorPlanPoint[] {
  return [[x, y], [x + w, y], [x + w, y + d], [x, y + d]];
}

/** An L shape filling a w × d box: the top-right quarter cut away. */
export function lShapeCorners(x: number, y: number, w: number, d: number): FloorPlanPoint[] {
  const hw = snapMetre(w / 2), hd = snapMetre(d / 2);
  return [[x, y], [x + hw, y], [x + hw, y + hd], [x + w, y + hd], [x + w, y + d], [x, y + d]];
}

/**
 * Where Areas not yet on a floor go when the owner starts: 4 m squares in a block (3 × 3 for 8) below what is drawn,
 * so nothing ever lands on top of something already there.
 */
export function startingPlaces(count: number, drawn: readonly FloorPlanPoint[][], size = 4, gap = 1, perRow = Math.max(1, Math.ceil(Math.sqrt(count)))): FloorPlanPoint[][] {
  const below = drawn.length ? Math.max(...drawn.map((c) => shapeBounds(c).y1)) + 2 : 0;
  return Array.from({ length: count }, (_, i) => rectangleCorners((i % perRow) * (size + gap), below + Math.floor(i / perRow) * (size + gap), size, size));
}

export type FloorPlanWall = { from: FloorPlanPoint; to: FloorPlanPoint };

/** Every wall once: edges of the inside Areas, with shared walls merged so two Areas side by side give one wall. */
export function wallsOf(floor: { areas: readonly { corners: readonly FloorPlanPoint[]; outside?: boolean }[] }): FloorPlanWall[] {
  const lines = new Map<string, { dir: FloorPlanPoint; origin: FloorPlanPoint; spans: [number, number][] }>();
  for (const area of floor.areas) {
    if (area.outside) continue;
    const n = area.corners.length;
    for (let i = 0; i < n; i++) {
      const a = area.corners[i]!, b = area.corners[(i + 1) % n]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.01) continue;
      let dir: FloorPlanPoint = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      if (dir[0] < -1e-9 || (Math.abs(dir[0]) < 1e-9 && dir[1] < 0)) dir = [-dir[0], -dir[1]];
      const offset = a[0] * -dir[1] + a[1] * dir[0];
      const key = `${dir[0].toFixed(3)},${dir[1].toFixed(3)},${offset.toFixed(3)}`;
      const origin: FloorPlanPoint = [-dir[1] * offset, dir[0] * offset];
      const line = lines.get(key) ?? { dir, origin, spans: [] };
      const t = (p: FloorPlanPoint) => (p[0] - line.origin[0]) * line.dir[0] + (p[1] - line.origin[1]) * line.dir[1];
      const ta = t(a), tb = t(b);
      line.spans.push([Math.min(ta, tb), Math.max(ta, tb)]);
      lines.set(key, line);
    }
  }
  const walls: FloorPlanWall[] = [];
  for (const line of lines.values()) {
    line.spans.sort((p, q) => p[0] - q[0]);
    const merged: [number, number][] = [];
    for (const s of line.spans) {
      const last = merged[merged.length - 1];
      if (last && s[0] <= last[1] + 0.01) last[1] = Math.max(last[1], s[1]);
      else merged.push([s[0], s[1]]);
    }
    for (const [t0, t1] of merged) {
      walls.push({
        from: [line.origin[0] + line.dir[0] * t0, line.origin[1] + line.dir[1] * t0],
        to: [line.origin[0] + line.dir[0] * t1, line.origin[1] + line.dir[1] * t1],
      });
    }
  }
  return walls;
}
