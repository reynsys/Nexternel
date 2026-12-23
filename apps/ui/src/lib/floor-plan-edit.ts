/**
 * The drawing maths of the Floor plan tab (Areas page): moving a corner or a side of an Area, moving a
 * whole Area with its doors, windows, lamps and furniture, placing a door or window on a wall, lamps that
 * were not placed yet, and furniture (placed, turned, made bigger or smaller). Everything in metres; every result is snapped to 10 cm and lines up with nearby walls.
 */
import {
  FURNITURE,
  furnitureCorners,
  distanceToSides,
  insideShape,
  isSimpleShape,
  shapeBounds,
  shapeMiddle,
  shapesOverlap,
  snapMetre,
  wallsOf,
  type FloorPlan,
  type FloorPlanFurniture,
  type FurnitureKind,
  type FloorPlanArea,
  type FloorPlanOpening,
  type FloorPlanPoint,
  type FloorPlanWall,
} from "@nexternel/domain";

/** A corner or side this close (metres) to another wall's line jumps onto it. */
export const MAGNET = 0.25;
/** No side shorter than this (metres). */
export const MIN_SIDE = 0.3;
export const DOOR_WIDTH = 0.9;
export const WINDOW_WIDTH = 1.2;

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** The x and y lines of the other Areas on a floor: what a moving corner lines up with. */
export function magnetLines(areas: readonly FloorPlanArea[], except: string | null): { xs: number[]; ys: number[] } {
  const xs = new Set<number>(), ys = new Set<number>();
  for (const a of areas) {
    if (a.areaId === except) continue;
    for (const [x, y] of a.corners) {
      xs.add(x);
      ys.add(y);
    }
  }
  return { xs: [...xs], ys: [...ys] };
}

/** A value snapped to 10 cm, or onto a nearby line. */
export function snapTo(v: number, lines: readonly number[], reach = MAGNET): number {
  let best: number | null = null;
  for (const l of lines) if (Math.abs(l - v) <= reach && (best === null || Math.abs(l - v) < Math.abs(best - v))) best = l;
  return best ?? snapMetre(v);
}

export function snapPoint(p: FloorPlanPoint, lines: { xs: number[]; ys: number[] }): FloorPlanPoint {
  return [snapTo(p[0], lines.xs), snapTo(p[1], lines.ys)];
}

function sidesLongEnough(corners: readonly FloorPlanPoint[]): boolean {
  return corners.every((c, i) => {
    const n = corners[(i + 1) % corners.length]!;
    return Math.hypot(n[0] - c[0], n[1] - c[1]) >= MIN_SIDE - 1e-9;
  });
}

/** A changed shape is kept only when it is still a proper room; otherwise the old one stays. */
function keepIfGood(before: FloorPlanPoint[], after: FloorPlanPoint[]): FloorPlanPoint[] {
  return isSimpleShape(after) && sidesLongEnough(after) ? after : before;
}

/**
 * Moves one corner. Square corners stay square: a neighbour that was straight above or beside it
 * moves along, so pulling the corner of a rectangle keeps a rectangle.
 */
export function moveCorner(corners: FloorPlanPoint[], i: number, to: FloorPlanPoint): FloorPlanPoint[] {
  const n = corners.length;
  const old = corners[i]!;
  const next = corners.map((c) => [c[0], c[1]] as FloorPlanPoint);
  next[i] = [to[0], to[1]];
  for (const j of [(i + n - 1) % n, (i + 1) % n]) {
    const c = corners[j]!;
    if (same(c[0], old[0]) && !same(c[1], old[1])) next[j] = [to[0], next[j]![1]];
    else if (same(c[1], old[1]) && !same(c[0], old[0])) next[j] = [next[j]![0], to[1]];
  }
  return keepIfGood(corners, next);
}

/** Moves side i (corner i to corner i+1) straight out or in by `by` metres along its own direction's normal. */
export function moveSide(corners: FloorPlanPoint[], i: number, by: FloorPlanPoint): FloorPlanPoint[] {
  const n = corners.length;
  const a = corners[i]!, b = corners[(i + 1) % n]!;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-9) return corners;
  const normal: FloorPlanPoint = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
  const d = by[0] * normal[0] + by[1] * normal[1];
  const shift = (p: FloorPlanPoint): FloorPlanPoint => [snapMetre(p[0] + normal[0] * d), snapMetre(p[1] + normal[1] * d)];
  const next = corners.map((c, j) => (j === i || j === (i + 1) % n ? shift(c) : ([c[0], c[1]] as FloorPlanPoint)));
  return keepIfGood(corners, next);
}

/** Where a side ends up after a drag, lined up with nearby walls (only for straight up-down or left-right sides). */
export function moveSideSnapped(corners: FloorPlanPoint[], i: number, by: FloorPlanPoint, lines: { xs: number[]; ys: number[] }): FloorPlanPoint[] {
  const n = corners.length;
  const a = corners[i]!, b = corners[(i + 1) % n]!;
  if (same(a[0], b[0])) {
    const x = snapTo(a[0] + by[0], lines.xs);
    return keepIfGood(corners, corners.map((c, j) => (j === i || j === (i + 1) % n ? ([x, c[1]] as FloorPlanPoint) : c)));
  }
  if (same(a[1], b[1])) {
    const y = snapTo(a[1] + by[1], lines.ys);
    return keepIfGood(corners, corners.map((c, j) => (j === i || j === (i + 1) % n ? ([c[0], y] as FloorPlanPoint) : c)));
  }
  return moveSide(corners, i, by);
}

/** Whether an opening lies on one of an Area's sides (it then moves with the Area). */
export function openingOnShape(o: FloorPlanOpening, corners: readonly FloorPlanPoint[]): boolean {
  return corners.some((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    return onSegment(o.from, a, b) && onSegment(o.to, a, b);
  });
}

function onSegment(p: FloorPlanPoint, a: FloorPlanPoint, b: FloorPlanPoint, reach = 0.05): boolean {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 1e-9) return false;
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len);
  if (t < -0.01 || t > 1.01) return false;
  const off = Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len;
  return off <= reach;
}

/**
 * Moves a whole Area by (dx, dy), snapped so its walls line up with nearby ones; its doors, windows and
 * placed lamps go with it. Returns the new plan.
 */
export function moveArea(plan: FloorPlan, areaId: string, start: FloorPlanArea, by: FloorPlanPoint, lines: { xs: number[]; ys: number[] }, carry: { openings: string[]; lamps: string[]; readings?: string[]; furniture?: string[] }, startPlan: FloorPlan): FloorPlan {
  const b = shapeBounds(start.corners);
  // the nearest wall line to any side decides the step, so a dragged room snaps against its neighbour
  const pick = (vals: number[], move: number, lineSet: number[]) => {
    let best: number | null = null;
    for (const v of vals) for (const l of lineSet) {
      const d = l - (v + move);
      if (Math.abs(d) <= MAGNET && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
    return best === null ? snapMetre(move) : move + best;
  };
  const dx = pick([b.x0, b.x1], by[0], lines.xs);
  const dy = pick([b.y0, b.y1], by[1], lines.ys);
  const shift = (p: FloorPlanPoint): FloorPlanPoint => [snapMetre(p[0] + dx), snapMetre(p[1] + dy)];
  return {
    ...plan,
    areas: plan.areas.map((a) => (a.areaId === areaId ? { ...a, corners: start.corners.map(shift) } : a)),
    openings: plan.openings.map((o) => {
      if (!carry.openings.includes(o.id)) return o;
      const was = startPlan.openings.find((s) => s.id === o.id) ?? o;
      return { ...o, from: shift(was.from), to: shift(was.to) };
    }),
    lamps: plan.lamps.map((l) => {
      if (!carry.lamps.includes(l.itemId)) return l;
      const was = startPlan.lamps.find((s) => s.itemId === l.itemId) ?? l;
      return { ...l, at: shift(was.at) };
    }),
    readings: plan.readings.map((r) => {
      if (!carry.readings?.includes(r.itemId)) return r;
      const was = startPlan.readings.find((s) => s.itemId === r.itemId) ?? r;
      return { ...r, at: shift(was.at) };
    }),
    furniture: plan.furniture.map((f) => {
      if (!carry.furniture?.includes(f.id)) return f;
      const was = startPlan.furniture.find((s) => s.id === f.id) ?? f;
      return { ...f, at: shift(was.at) };
    }),
  };
}

/** The wall nearest to a point (within `reach` metres), and where along it the point is. */
export function nearestWall(walls: readonly FloorPlanWall[], p: FloorPlanPoint, reach = 0.6): { wall: FloorPlanWall; t: number; len: number } | null {
  let best: { wall: FloorPlanWall; t: number; len: number; off: number } | null = null;
  for (const wall of walls) {
    const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
    if (len < 1e-9) continue;
    const ux = (wall.to[0] - wall.from[0]) / len, uy = (wall.to[1] - wall.from[1]) / len;
    const t = (p[0] - wall.from[0]) * ux + (p[1] - wall.from[1]) * uy;
    if (t < 0 || t > len) continue;
    const off = Math.abs((p[0] - wall.from[0]) * -uy + (p[1] - wall.from[1]) * ux);
    if (off <= reach && (!best || off < best.off)) best = { wall, t, len, off };
  }
  return best ? { wall: best.wall, t: best.t, len: best.len } : null;
}

/** A door or window of `width` metres centred where the wall was pressed, kept inside the wall. */
export function openingAt(wall: FloorPlanWall, t: number, len: number, width: number): { from: FloorPlanPoint; to: FloorPlanPoint } | null {
  if (len < width + 0.1) return null;
  const ux = (wall.to[0] - wall.from[0]) / len, uy = (wall.to[1] - wall.from[1]) / len;
  const start = snapMetre(Math.min(Math.max(t - width / 2, 0.05), len - width - 0.05));
  const at = (d: number): FloorPlanPoint => [snapMetre(wall.from[0] + ux * d), snapMetre(wall.from[1] + uy * d)];
  return { from: at(start), to: at(start + width) };
}

/** Slides a door or window along its wall to where it is dragged, keeping its width and staying on the wall. */
export function slideOpening(o: FloorPlanOpening, walls: readonly FloorPlanWall[], to: FloorPlanPoint): FloorPlanOpening {
  const mid: FloorPlanPoint = [(o.from[0] + o.to[0]) / 2, (o.from[1] + o.to[1]) / 2];
  const hit = nearestWall(walls, mid, 0.1);
  if (!hit) return o;
  const width = Math.hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]);
  const ux = (hit.wall.to[0] - hit.wall.from[0]) / hit.len, uy = (hit.wall.to[1] - hit.wall.from[1]) / hit.len;
  const t = (to[0] - hit.wall.from[0]) * ux + (to[1] - hit.wall.from[1]) * uy;
  const placed = openingAt(hit.wall, t, hit.len, width);
  return placed ? { ...o, ...placed } : o;
}

/** Makes a door or window wider or narrower by moving one end along its wall. */
export function stretchOpening(o: FloorPlanOpening, end: "from" | "to", to: FloorPlanPoint, walls: readonly FloorPlanWall[]): FloorPlanOpening {
  const mid: FloorPlanPoint = [(o.from[0] + o.to[0]) / 2, (o.from[1] + o.to[1]) / 2];
  const hit = nearestWall(walls, mid, 0.1);
  if (!hit) return o;
  const ux = (hit.wall.to[0] - hit.wall.from[0]) / hit.len, uy = (hit.wall.to[1] - hit.wall.from[1]) / hit.len;
  const along = (p: FloorPlanPoint) => (p[0] - hit.wall.from[0]) * ux + (p[1] - hit.wall.from[1]) * uy;
  const other = end === "from" ? o.to : o.from;
  const fixed = along(other);
  let moved = Math.min(Math.max(snapMetre(along(to)), 0), hit.len);
  if (Math.abs(moved - fixed) < 0.4) moved = fixed + (moved < fixed ? -0.4 : 0.4);
  const at = (d: number): FloorPlanPoint => [snapMetre(hit.wall.from[0] + ux * d), snapMetre(hit.wall.from[1] + uy * d)];
  return { ...o, [end]: at(moved) };
}

/** The walls of one floor. */
export function floorWalls(plan: FloorPlan, floorId: string): FloorPlanWall[] {
  return wallsOf({ areas: plan.areas.filter((a) => a.floorId === floorId) });
}

/**
 * Where a lamp that was never placed is drawn: inside its Area, lamps side by side 1 m apart, above the
 * Area's middle (where its name is), kept clear of the walls.
 */
export function autoLampSpot(corners: readonly FloorPlanPoint[], index: number, count: number): FloorPlanPoint {
  const b = shapeBounds(corners);
  const middle = shapeMiddle(corners);
  const spread = Math.min(1, (b.x1 - b.x0) / (count + 1));
  const x = middle[0] + (index - (count - 1) / 2) * spread;
  const clear = (p: FloorPlanPoint) => insideShape(p, corners) && distanceToSides(p, corners) >= 0.3;
  for (let up = (b.y1 - b.y0) * 0.3; up >= 0.5; up -= 0.1) {
    const p: FloorPlanPoint = [snapMetre(x), snapMetre(middle[1] - up)];
    if (clear(p)) return p;
  }
  return [snapMetre(x), snapMetre(middle[1])];
}

/** Whether an Area's shape would cover another Area on the same floor. */
export function coversOther(plan: FloorPlan, areaId: string, corners: readonly FloorPlanPoint[]): boolean {
  const floorId = plan.areas.find((a) => a.areaId === areaId)?.floorId;
  return plan.areas.some((a) => a.areaId !== areaId && a.floorId === floorId && shapesOverlap(a.corners, corners));
}

/** "6.2 × 4.8 m": the outer size of a shape. */
export function sizeText(corners: readonly FloorPlanPoint[]): string {
  const b = shapeBounds(corners);
  const m = (v: number) => (Math.round(v * 10) / 10).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${m(b.x1 - b.x0)} × ${m(b.y1 - b.y0)} m`;
}

/** A new short id for a door, window or floor, not used yet in the plan. */
export function newId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) if (!used.has(`${prefix}-${i}`)) return `${prefix}-${i}`;
}

/** A piece made bigger or smaller by its corner handle: the opposite corner stays where it is. */
export function stretchFurniture(f: FloorPlanFurniture, to: FloorPlanPoint): FloorPlanFurniture {
  const [x0, y0] = furnitureCorners(f)[0]!;
  const across = Math.min(20, Math.max(0.2, snapMetre(to[0] - x0)));
  const down = Math.min(20, Math.max(0.2, snapMetre(to[1] - y0)));
  const sideways = f.turn === 90 || f.turn === 270;
  return { ...f, at: [snapMetre(x0 + across / 2, 0.05), snapMetre(y0 + down / 2, 0.05)], size: sideways ? [down, across] : [across, down] };
}

/** A piece turned a quarter to the right, about its middle. */
export function turnFurniture(f: FloorPlanFurniture): FloorPlanFurniture {
  return { ...f, turn: ((f.turn + 90) % 360) as FloorPlanFurniture["turn"] };
}

/**
 * A new piece of a kind at its usual size: on free floor nearest to `near` (inside the Area when one is
 * given, clear of its walls and of other furniture), else at `near` itself.
 */
export function newFurniture(kind: FurnitureKind, floorId: string, near: FloorPlanPoint, others: readonly FloorPlanFurniture[], inside?: readonly FloorPlanPoint[]): FloorPlanFurniture {
  const piece: FloorPlanFurniture = { id: newId("piece", others.map((o) => o.id)), floorId, kind, at: [snapMetre(near[0]), snapMetre(near[1])], size: [...FURNITURE[kind].size], turn: 0 };
  const mine = others.filter((o) => o.floorId === floorId);
  const free = (at: FloorPlanPoint) => {
    const c = furnitureCorners({ ...piece, at });
    // against a wall is fine (that is where most furniture stands)
    if (inside && !(insideShape(at, inside) && c.every((p) => insideShape(p, inside) || distanceToSides(p, inside) < 1e-6))) return false;
    const [x0, y0] = c[0]!, [x1, y1] = c[2]!;
    return !mine.some((o) => {
      const [a0, b0] = furnitureCorners(o)[0]!, [a1, b1] = furnitureCorners(o)[2]!;
      return x0 < a1 - 0.01 && a0 < x1 - 0.01 && y0 < b1 - 0.01 && b0 < y1 - 0.01;
    });
  };
  // rings of spots 25 cm apart around `near`, nearest first
  for (let ring = 0; ring <= 40; ring++) {
    const spots: FloorPlanPoint[] = [];
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push([snapMetre(near[0] + i * 0.25), snapMetre(near[1] + j * 0.25)]);
    spots.sort((a, b) => Math.hypot(a[0] - near[0], a[1] - near[1]) - Math.hypot(b[0] - near[0], b[1] - near[1]));
    const at = spots.find(free);
    if (at) return { ...piece, at };
  }
  return piece;
}
