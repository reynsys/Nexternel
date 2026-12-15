import assert from "node:assert/strict";
import test from "node:test";
import { PAST_STEP_MS, pastValues } from "./past.js";

const T0 = Date.UTC(2026, 11, 14, 10);
const at = (steps: number, v: number, offMs = 0) => ({ t: new Date(T0 + steps * PAST_STEP_MS + offMs).toISOString(), v });
const HALF_HOUR = 30 * 60_000;

test("steps line up, and a value holds until its time is up", () => {
  const a = { unit: "W", holdMs: HALF_HOUR, points: [at(0, 10), at(1, 20), at(2, 30)] };
  const b = { unit: "kW", holdMs: HALF_HOUR, points: [at(0, 0.1), at(2, 0.2)] };
  const got = pastValues("total", "none", "W", [a, b], T0 + 3 * PAST_STEP_MS);
  assert.deepEqual(got.map((p) => p.value), [110, 120, 230]);
  assert.deepEqual(got.map((p) => p.at), [0, 1, 2].map((n) => T0 + n * PAST_STEP_MS));
});

test("a reading that was away: no total, but an average of the others", () => {
  const a = { unit: "°C", holdMs: HALF_HOUR, points: Array.from({ length: 12 }, (_, i) => at(i, 20)) };
  const b = { unit: "°C", holdMs: HALF_HOUR, points: [at(0, 10)] };
  const until = T0 + 12 * PAST_STEP_MS;
  assert.equal(pastValues("total", "none", "°C", [a, b], until).length, 7);
  const avg = pastValues("average", "others", "°C", [a, b], until).map((p) => p.value);
  assert.deepEqual([avg[0], avg[6], avg[7], avg.length], [15, 15, 20, 12]);
});

test("nothing in the past, nothing written; never past now", () => {
  assert.deepEqual(pastValues("average", "others", "°C", [{ unit: "°C", holdMs: HALF_HOUR, points: [] }], T0), []);
  assert.equal(pastValues("average", "others", "°C", [{ unit: "°C", holdMs: HALF_HOUR, points: [at(0, 1), at(1, 1, -1000)] }], T0 + 1).length, 1);
});
