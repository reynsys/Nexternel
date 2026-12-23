import assert from "node:assert/strict";
import test from "node:test";
import {
  isReadingItem,
  distanceToSides,
  emptyFloorPlan,
  shapeMiddle,
  shapesOverlap,
  insideShape,
  isLampItem,
  isSimpleShape,
  lShapeCorners,
  readFloorPlan,
  rectangleCorners,
  snapMetre,
  startingPlaces,
  tidyFloorPlan,
  wallsOf,
  type FloorPlan,
} from "./floor-plan.js";

test("a plan that cannot be read becomes an empty one", () => {
  assert.deepEqual(readFloorPlan(null), emptyFloorPlan());
  assert.deepEqual(readFloorPlan({ floors: [] }), emptyFloorPlan());
  assert.deepEqual(readFloorPlan({ floors: [{ id: "ground", name: "Ground floor" }], areas: [{ areaId: "a", floorId: "ground", corners: [[0, 0], [1, 0]] }] }), emptyFloorPlan());
  assert.deepEqual(readFloorPlan({ floors: [{ id: "g", name: "G" }], areas: [{ areaId: "a", floorId: "g", corners: [[0, 0], [1e9, 0], [1, 1]] }] }), emptyFloorPlan());
});

test("a good plan is read as it is, outside defaults to false", () => {
  const plan = readFloorPlan({ floors: [{ id: "g", name: " Ground " }], areas: [{ areaId: "a", floorId: "g", corners: rectangleCorners(0, 0, 4, 3) }] });
  assert.equal(plan.floors[0]!.name, "Ground");
  assert.equal(plan.areas[0]!.outside, false);
  assert.deepEqual(plan.openings, []);
});

test("tidy: removed Areas and lamps go, one shape per Area, lost floors move to the first", () => {
  const plan: FloorPlan = {
    floors: [{ id: "g", name: "Ground" }, { id: "f", name: "First" }],
    areas: [
      { areaId: "a", floorId: "g", corners: rectangleCorners(0, 0, 4, 3), outside: false },
      { areaId: "a", floorId: "f", corners: rectangleCorners(9, 9, 1, 1), outside: false },
      { areaId: "gone", floorId: "g", corners: rectangleCorners(0, 0, 1, 1), outside: false },
      { areaId: "b", floorId: "x", corners: rectangleCorners(5, 0, 2, 2), outside: true },
    ],
    openings: [{ id: "d1", floorId: "g", kind: "door", from: [1, 0], to: [2, 0] }, { id: "d2", floorId: "x", kind: "window", from: [0, 0], to: [1, 0] }],
    lamps: [{ itemId: "l1", at: [1, 1] }, { itemId: "l1", at: [2, 2] }, { itemId: "old", at: [0, 0] }],
    furniture: [
      { id: "f-1", floorId: "g", kind: "bed", at: [2, 1.5], size: [1.6, 2], turn: 0 },
      { id: "f-2", floorId: "x", kind: "sofa", at: [6, 1], size: [2, 0.9], turn: 0 },
    ],
  };
  const t = tidyFloorPlan(plan, { areaIds: new Set(["a", "b"]), itemIds: new Set(["l1"]) });
  assert.deepEqual(t.areas.map((a) => [a.areaId, a.floorId]), [["a", "g"], ["b", "g"]]);
  assert.deepEqual(t.openings.map((o) => o.id), ["d1"]);
  assert.deepEqual(t.lamps, [{ itemId: "l1", at: [1, 1] }]);
  assert.deepEqual(t.furniture.map((f) => f.id), ["f-1"]);
});

test("lamps: lights, and switches with a bulb icon; never sockets", () => {
  assert.equal(isLampItem({ kind: "light" }), true);
  assert.equal(isLampItem({ kind: "switch", icon: "lightbulb" }), true);
  assert.equal(isLampItem({ kind: "switch", icon: "lightbulb-outlined" }), true);
  assert.equal(isLampItem({ kind: "switch", icon: "auto" }), false);
  assert.equal(isLampItem({ kind: "switch", icon: null }), false);
  assert.equal(isLampItem({ kind: "temperature", icon: "lightbulb" }), false);
});

test("shapes: inside, L shape, crossing sides refused", () => {
  const l = lShapeCorners(0, 0, 4, 4);
  assert.equal(l.length, 6);
  assert.equal(insideShape([1, 1], l), true);
  assert.equal(insideShape([3, 1], l), false); // the cut-away quarter
  assert.equal(insideShape([3, 3], l), true);
  assert.equal(isSimpleShape(l), true);
  assert.equal(isSimpleShape([[0, 0], [2, 2], [2, 0], [0, 2]]), false); // a figure 8
  assert.equal(isSimpleShape([[0, 0], [1, 0], [2, 0]]), false); // no area
});

test("snapping to 10 cm without leftovers", () => {
  assert.equal(snapMetre(1.234), 1.2);
  assert.equal(snapMetre(0.1 + 0.2), 0.3);
  assert.equal(snapMetre(-0.06), -0.1);
});

test("starting places sit below what is drawn and never overlap", () => {
  const p = startingPlaces(8, [rectangleCorners(0, 0, 5, 6)]);
  assert.equal(p.length, 8);
  assert.ok(p.every((c) => c[0]![1] >= 8));
  const keys = new Set(p.map((c) => c[0]!.join()));
  assert.equal(keys.size, 8);
});

test("walls: two Areas side by side share one wall; outside Areas have none", () => {
  const walls = wallsOf({
    areas: [
      { corners: rectangleCorners(0, 0, 4, 3) },
      { corners: rectangleCorners(4, 0, 3, 3) },
      { corners: rectangleCorners(0, 3, 7, 2), outside: true },
    ],
  });
  // top 0..7, bottom 0..7, left, the shared middle wall, right
  assert.equal(walls.length, 5);
  const len = walls.reduce((s, w) => s + Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]), 0);
  assert.ok(Math.abs(len - (7 + 7 + 3 + 3 + 3)) < 1e-9);
});

test("shapeMiddle: centre of a rectangle, inside the wide part of an L shape", () => {
  assert.deepEqual(shapeMiddle(rectangleCorners(0, 0, 6, 4)), [3, 2]);
  const l = lShapeCorners(0, 0, 6, 4);
  const m = shapeMiddle(l);
  assert.ok(insideShape(m, l));
  assert.ok(distanceToSides(m, l) >= 0.9);
});

test("shapesOverlap: sharing a wall is fine, covering is not", () => {
  const a = rectangleCorners(0, 0, 4, 4);
  assert.equal(shapesOverlap(a, rectangleCorners(4, 0, 4, 4)), false);
  assert.equal(shapesOverlap(a, rectangleCorners(3.9, 0, 4, 4)), true);
  assert.equal(shapesOverlap(a, rectangleCorners(1, 1, 1, 1)), true);
  assert.equal(shapesOverlap(a, a), true);
  assert.equal(shapesOverlap(lShapeCorners(0, 0, 4, 4), rectangleCorners(2, 0, 2, 2)), false);
});

test("removed lights and readings on the plan: kept when stored, readings of gone items left out; never a switch as a reading", () => {
  const plan = readFloorPlan({ ...emptyFloorPlan(), lamps: [{ itemId: "l1", at: [1, 1], hidden: true }], readings: [{ itemId: "t1", at: [2, 2] }, { itemId: "gone", at: [3, 3] }] });
  assert.deepEqual(plan.lamps, [{ itemId: "l1", at: [1, 1], hidden: true }]);
  const t = tidyFloorPlan(plan, { areaIds: new Set(), itemIds: new Set(["l1", "t1"]) });
  assert.deepEqual(t.readings, [{ itemId: "t1", at: [2, 2] }]);
  assert.equal(readFloorPlan({ ...emptyFloorPlan(), readings: undefined }).readings.length, 0);
  assert.equal(isReadingItem({ kind: "temperature" }), true);
  assert.equal(isReadingItem({ kind: "power" }), true);
  assert.equal(isReadingItem({ kind: "switch" }), false);
  assert.equal(isReadingItem({ kind: "light" }), false);
});
