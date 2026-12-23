import assert from "node:assert/strict";
import test from "node:test";
import { placeFloorPlanMarks, type ScreenPoint } from "./floor-plan-labels.ts";

const square = (x0: number, y0: number, x1: number, y1: number): ScreenPoint[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const picture = { w: 400, h: 400 };

test("two lights on the same spot: the second moves just aside, neither is hidden", () => {
  const out = placeFloorPlanMarks([{ id: "a", x: 100, y: 100, halfW: 12, halfH: 12 }, { id: "b", x: 104, y: 100, halfW: 12, halfH: 12 }], [], picture);
  assert.equal(out.marks.length, 2);
  assert.deepEqual([out.marks[0]!.x, out.marks[0]!.y], [100, 100]);
  const [a, b] = out.marks;
  assert.ok(Math.abs(a!.x - b!.x) >= 24 || Math.abs(a!.y - b!.y) >= 24);
});

test("a name shows only where it fits inside its Area without covering a light", () => {
  const big = { id: "big", x: 100, y: 100, halfW: 30, halfH: 10, outline: square(20, 20, 180, 180) };
  const small = { id: "small", x: 300, y: 300, halfW: 40, halfH: 10, outline: square(280, 280, 320, 320) };
  const out = placeFloorPlanMarks([{ id: "lamp", x: 100, y: 100, halfW: 12, halfH: 12 }], [big, small], picture);
  assert.deepEqual(out.names.map((n) => n.id), ["big"]);
  assert.notEqual(out.names[0]!.y, 100); // moved off the light, still inside its Area
});

test("names never cover each other", () => {
  const room = square(0, 0, 400, 400);
  const out = placeFloorPlanMarks([], [{ id: "one", x: 200, y: 200, halfW: 40, halfH: 10, outline: room }, { id: "two", x: 210, y: 200, halfW: 40, halfH: 10, outline: room }], picture);
  assert.equal(out.names.length, 2);
  assert.ok(Math.abs(out.names[0]!.y - out.names[1]!.y) >= 20);
});
