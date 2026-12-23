import assert from "node:assert/strict";
import test from "node:test";
import { eveningNow, readFloorPlanPanel } from "./floor-plan-panel.ts";

test("Floor plan panel choices: Automatic and Follow the time unless chosen", () => {
  assert.deepEqual(readFloorPlanPanel(undefined), { view: "auto", light: "time", furniture: true });
  assert.deepEqual(readFloorPlanPanel({ floorPlanView: "above", floorPlanLight: "evening", floorPlanFurniture: false }), { view: "above", light: "evening", furniture: false });
  assert.deepEqual(readFloorPlanPanel({ floorPlanView: "sideways", floorPlanLight: 3 }), { view: "auto", light: "time", furniture: true });
});

test("evening follows sunset and sunrise, else 19:00 to 7:00", () => {
  const day = new Date(2026, 11, 22, 12).getTime();
  const sun = { sunrise: day - 4 * 3600_000, sunset: day + 4 * 3600_000 };
  assert.equal(eveningNow("time", sun, new Date(day)), false);
  assert.equal(eveningNow("time", sun, new Date(day + 5 * 3600_000)), true);
  assert.equal(eveningNow("time", null, new Date(2026, 11, 22, 20)), true);
  assert.equal(eveningNow("time", null, new Date(2026, 11, 22, 8)), false);
  assert.equal(eveningNow("day", sun, new Date(day + 5 * 3600_000)), false);
  assert.equal(eveningNow("evening", sun, new Date(day)), true);
});
