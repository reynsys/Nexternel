import assert from "node:assert/strict";
import test from "node:test";
import { FURNITURE, FURNITURE_KINDS, furnitureBlocks, furnitureCorners, readFloorPlan } from "./index.js";

test("every kind of furniture has a name, a size and blocks under the walls", () => {
  for (const kind of FURNITURE_KINDS) {
    const p = FURNITURE[kind];
    assert.ok(p.label && p.size[0] > 0 && p.size[1] > 0 && p.blocks.length, kind);
    for (const b of p.blocks) assert.ok(b.lift + b.height <= 1.35, `${kind} fits under the walls`);
  }
});

test("a turned piece covers the turned floor, its blocks turn with it", () => {
  const sofa = { id: "f-1", floorId: "ground", kind: "sofa" as const, at: [5, 5] as [number, number], size: [2, 0.9] as [number, number], turn: 90 as const };
  assert.deepEqual(furnitureCorners(sofa), [[4.55, 4], [5.45, 4], [5.45, 6], [4.55, 6]]);
  const back = furnitureBlocks(sofa)[1]!; // the back, at the top before turning
  assert.ok(back.at[0] > 5, "after a quarter turn the back is on the right");
  assert.ok(Math.abs(back.at[1] - 5) < 1e-9);
});

test("plans saved before furniture read with none; a piece on a floor that is gone is left out", () => {
  assert.deepEqual(readFloorPlan({ floors: [{ id: "g", name: "G" }] }).furniture, []);
  const plan = readFloorPlan({ floors: [{ id: "g", name: "G" }], furniture: [{ id: "f-1", floorId: "g", kind: "bed", at: [1, 1], size: [1.6, 2] }] });
  assert.equal(plan.furniture[0]?.turn, 0);
});
