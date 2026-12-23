/**
 * Where the marks of a floor plan picture go (on the screen, in pixels): lights and readings first, each
 * moved just aside when it would sit on one already placed; then each Area's name, only where it fits
 * inside its own Area without covering anything (on a small picture, a phone, small Areas show no name).
 */
import { insideShape } from "@nexternel/domain";

export type ScreenPoint = [number, number];
/** A light or reading: where it belongs and half its size. */
export type MarkWant = { id: string; x: number; y: number; halfW: number; halfH: number };
/** An Area's name: where it would go, half its size, and the Area's outline on the screen. */
export type NameWant = MarkWant & { outline: ScreenPoint[] };
export type Placed = { id: string; x: number; y: number };

const GAP = 3;

type Box = { x: number; y: number; halfW: number; halfH: number };
const overlaps = (a: Box, b: Box) => Math.abs(a.x - b.x) < a.halfW + b.halfW + GAP && Math.abs(a.y - b.y) < a.halfH + b.halfH + GAP;
const inPicture = (b: Box, w: number, h: number) => b.x - b.halfW >= 1 && b.y - b.halfH >= 1 && b.x + b.halfW <= w - 1 && b.y + b.halfH <= h - 1;

export function placeFloorPlanMarks(
  marks: readonly MarkWant[],
  names: readonly NameWant[],
  picture: { w: number; h: number }
): { marks: Placed[]; names: Placed[] } {
  const taken: Box[] = [];
  const free = (b: Box) => !taken.some((t) => overlaps(b, t));

  const placedMarks = marks.map((m) => {
    const sx = 2 * m.halfW + GAP, sy = 2 * m.halfH + GAP;
    // where it belongs, then one step aside (right, left, down, up, the corners), then two and three steps
    const tries: ScreenPoint[] = [[0, 0]];
    for (let r = 1; r <= 3; r++) {
      tries.push([r * sx, 0], [-r * sx, 0], [0, r * sy], [0, -r * sy], [r * sx, r * sy], [-r * sx, r * sy], [r * sx, -r * sy], [-r * sx, -r * sy]);
    }
    const ok = tries.map(([dx, dy]) => ({ ...m, x: m.x + dx, y: m.y + dy })).find((b) => free(b) && (!picture.w || inPicture(b, picture.w, picture.h)));
    // nowhere free: it stays where it belongs (a light is never hidden)
    const b = ok ?? { ...m };
    taken.push(b);
    return { id: m.id, x: b.x, y: b.y };
  });

  const placedNames: Placed[] = [];
  for (const n of names) {
    const tries = [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2].map((k) => ({ ...n, y: n.y + k * (2 * n.halfH + GAP) }));
    const fits = (b: Box) =>
      free(b) &&
      (!picture.w || inPicture(b, picture.w, picture.h)) &&
      ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).every(([cx, cy]) => insideShape([b.x + cx * b.halfW, b.y + cy * b.halfH], n.outline));
    const ok = tries.find(fits);
    if (!ok) continue; // does not fit inside its Area: no name (pressing the Area still shows it)
    taken.push(ok);
    placedNames.push({ id: n.id, x: ok.x, y: ok.y });
  }
  return { marks: placedMarks, names: placedNames };
}
