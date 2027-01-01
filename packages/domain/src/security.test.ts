import assert from "node:assert/strict";
import test from "node:test";
import { emptySecurity, isSecuritySensor, readSecurity, securityItemIds } from "./security.ts";

test("nonsense gets the usual values; what is not said stays", () => {
  assert.deepEqual(readSecurity(null), emptySecurity());
  const c = readSecurity({ sensors: [{ itemId: "a", home: true, wait: true }, { itemId: "a", away: true }, { itemId: "b" }, 3], leaveSec: -1, sirenMin: 500, lights: ["l", "l"], siren: "s" });
  assert.deepEqual(c.sensors, [{ itemId: "a", home: true, away: false, wait: true }]);
  assert.equal(c.leaveSec, 45);
  assert.equal(c.sirenMin, 3);
  assert.deepEqual(c.lights, ["l"]);
  const d = readSecurity({ enterSec: 0, siren: null }, c);
  assert.deepEqual(d, { ...c, enterSec: 0, siren: null });
  assert.deepEqual(securityItemIds(c), ["a", "s", "l"]);
});

test("smoke, gas and leak alarms are no sensors here", () => {
  assert.equal(isSecuritySensor("alarm"), false);
  assert.equal(isSecuritySensor("door"), true);
});
