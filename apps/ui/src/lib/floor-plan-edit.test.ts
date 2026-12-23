import assert from "node:assert/strict";
import test from "node:test";
import { furnitureCorners, lShapeCorners, rectangleCorners, type FloorPlan } from "@nexternel/domain";
import { newFurniture, stretchFurniture, turnFurniture, autoLampSpot, magnetLines, moveArea, moveCorner, moveSideSnapped, nearestWall, newId, openingAt, sizeText, slideOpening, snapTo, stretchOpening, floorWalls } from "./floor-plan-edit.ts";

test("pulling a corner of a rectangle keeps it a rectangle", () => {
  const r = rectangleCorners(0, 0, 4, 3);
  assert.deepEqual(moveCorner(r, 2, [5, 4]), [[0, 0], [5, 0], [5, 4], [0, 4]]);
});

test("a corner that would make sides cross, or a side too short, is refused", () => {
  const r = rectangleCorners(0, 0, 4, 3);
  assert.deepEqual(moveCorner(r, 2, [0.1, 3]), r);
});

test("an L shape stays an L shape when its inner corner is pulled", () => {
  const l = lShapeCorners(0, 0, 4, 4); // [0,0] [2,0] [2,2] [4,2] [4,4] [0,4]
  assert.deepEqual(moveCorner(l, 2, [3, 1]), [[0, 0], [3, 0], [3, 1], [4, 1], [4, 4], [0, 4]]);
});

test("pulling a side out makes the room bigger and lines it up with a nearby wall", () => {
  const r = rectangleCorners(0, 0, 4, 3);
  assert.deepEqual(moveSideSnapped(r, 1, [1.04, 0], { xs: [5.2], ys: [] }), [[0, 0], [5.2, 0], [5.2, 3], [0, 3]]);
  assert.deepEqual(moveSideSnapped(r, 1, [1.04, 0], { xs: [], ys: [] }), [[0, 0], [5, 0], [5, 3], [0, 3]]);
});

test("snapping: 10 cm, or onto a line within 25 cm", () => {
  assert.equal(snapTo(3.37, []), 3.4);
  assert.equal(snapTo(3.37, [3.2]), 3.2);
  assert.equal(snapTo(3.37, [3.7]), 3.4);
});

const plan = (): FloorPlan => ({
  floors: [{ id: "g", name: "Ground floor" }],
  areas: [
    { areaId: "a", floorId: "g", corners: rectangleCorners(0, 0, 4, 3), outside: false },
    { areaId: "b", floorId: "g", corners: rectangleCorners(6, 0, 3, 3), outside: false },
  ],
  openings: [{ id: "door-1", floorId: "g", kind: "door", from: [1, 0], to: [2, 0] }],
  lamps: [{ itemId: "l1", at: [2, 1.5] }],
  readings: [{ itemId: "t1", at: [1, 1] }],
  furniture: [{ id: "piece-1", floorId: "g", kind: "sofa", at: [2, 2], size: [2, 0.9], turn: 0 }],
});

test("moving an Area takes its door, lamp, reading and furniture along and snaps against its neighbour", () => {
  const p = plan();
  const out = moveArea(p, "a", p.areas[0]!, [1.85, 0], magnetLines(p.areas, "a"), { openings: ["door-1"], lamps: ["l1"], readings: ["t1"], furniture: ["piece-1"] }, p);
  assert.deepEqual(out.furniture[0]!.at, [4, 2]);
  assert.deepEqual(out.areas[0]!.corners[1], [6, 0]); // right side jumped onto b's left wall
  assert.deepEqual(out.openings[0]!.from, [3, 0]);
  assert.deepEqual(out.lamps[0]!.at, [4, 1.5]);
  assert.deepEqual(out.readings[0]!.at, [3, 1]);
});

test("doors: placed on the nearest wall, slid along it, stretched", () => {
  const p = plan();
  const walls = floorWalls(p, "g");
  const hit = nearestWall(walls, [2, 3.2]);
  assert.ok(hit);
  const at = openingAt(hit!.wall, hit!.t, hit!.len, 0.9)!;
  assert.ok(Math.abs(Math.hypot(at.to[0] - at.from[0], at.to[1] - at.from[1]) - 0.9) < 1e-9);
  assert.equal(nearestWall(walls, [2, 1.5]), null); // middle of the room: no wall near
  const slid = slideOpening(p.openings[0]!, walls, [3.4, 0]);
  assert.deepEqual([slid.from, slid.to], [[2.9, 0], [3.9, 0]]);
  const wide = stretchOpening(p.openings[0]!, "to", [3.03, 0], walls);
  assert.deepEqual(wide.to, [3, 0]);
});

test("a lamp not placed yet sits inside its Area, also in an L shape", () => {
  const l = lShapeCorners(0, 0, 4, 4);
  const [x, y] = autoLampSpot(l, 0, 1);
  assert.ok(!(x > 2 && y < 2), "not in the cut-away part");
});

test("small words", () => {
  assert.equal(sizeText(rectangleCorners(0, 0, 6.2, 4.8)), "6.2 × 4.8 m");
  assert.equal(newId("door", ["door-1", "door-2"]), "door-3");
});

test("furniture: placed at its usual size, turned a quarter at a time, stretched from its corner", () => {
  const sofa = newFurniture("sofa", "g", [3.04, 2.96], [{ id: "piece-1", floorId: "x", kind: "bed", at: [3, 3], size: [1.6, 2], turn: 0 }]);
  assert.deepEqual([sofa.id, sofa.at, sofa.size, sofa.turn], ["piece-2", [3, 3], [2, 0.9], 0]);
  // a second sofa in the same 4 × 3 m Area goes on free floor next to the first, inside the walls
  const room = rectangleCorners(0, 0, 4, 3);
  const second = newFurniture("sofa", "g", [2, 1.5], [{ ...sofa, at: [2, 1.5] }], room);
  assert.ok(Math.abs(second.at[1] - 1.5) >= 0.9 || Math.abs(second.at[0] - 2) >= 2);
  assert.ok(furnitureCorners(second).every((p) => p[0] >= 0 && p[0] <= 4 && p[1] >= 0 && p[1] <= 3));
  const turned = turnFurniture(sofa);
  assert.equal(turned.turn, 90);
  assert.equal(turnFurniture(turnFurniture(turnFurniture(turned))).turn, 0);
  // turned, the sofa covers 0.9 across and 2 down; pulling its corner 0.5 m further across makes it deeper
  const bigger = stretchFurniture(turned, [3.45 + 0.5, 4]);
  assert.deepEqual(bigger.size, [2, 1.4]);
  assert.deepEqual(stretchFurniture(sofa, [-50, -50]).size, [0.2, 0.2]);
});
