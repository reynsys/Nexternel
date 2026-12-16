import test from "node:test";
import assert from "node:assert/strict";
import { counterStep, powerStep, spread, SLOT_MS, type MeterState } from "./meter.js";

const day = Date.UTC(2026, 11, 16);
const at = (h: number, m = 0) => day + (h * 60 + m) * 60_000;
const rules = { maxPerHour: 70, midnight: (t: number) => Math.floor(t / 86_400_000) * 86_400_000 };
/** Run readings through; gives the total used. */
function run(readings: [number, number][]) {
  let state: MeterState | null = null;
  let total = 0;
  for (const [t, value] of readings) {
    const r = counterStep(state, { value, at: t }, rules);
    state = r.state;
    total += r.used?.amount ?? 0;
  }
  return Math.round(total * 1000) / 1000;
}

test("a total so far", () => {
  assert.equal(run([[at(1), 12000], [at(2), 12000.4], [at(3), 12001]]), 1);
});
test("a new meter: no negative and no giant amount", () => {
  assert.equal(run([[at(1), 12000], [at(2), 12001], [at(2, 10), 0], [at(3), 0.5]]), 1.5);
  assert.equal(run([[at(1), 12000], [at(2), 12001], [at(2, 10), 45210], [at(3), 45211]]), 2);
  assert.equal(run([[at(1), 12000], [at(2), 12001], [at(2, 10), 8200], [at(3), 8201]]), 2);
});
test("a wrong reading and back", () => {
  assert.equal(run([[at(1), 12000], [at(1, 1), 0], [at(1, 2), 12000.1], [at(2), 12001]]), 0.9);
});
test("a total that starts again every midnight, also when it was away at midnight", () => {
  assert.equal(run([[at(-1), 9.5], [at(-0.5), 9.7], [at(0, 5), 0.1], [at(1), 0.4]]), 0.6);
  assert.equal(run([[at(-4), 9.5], [at(8), 2.5], [at(9), 3]]), 3);
});
test("a small total that starts again counts from zero at once", () => {
  assert.equal(run([[at(-0.1), 0.2], [at(0, 5), 0], [at(1), 0.15]]), 0.15);
});
test("a meter that corrects itself by a hair", () => {
  assert.equal(run([[at(1), 100], [at(2), 99.9], [at(3), 100.3]]), 0.3);
});

test("power held until the next reading, not through a silence", () => {
  const hold = 30 * 60_000;
  assert.equal(powerStep({ value: 2, at: at(1) }, { value: 0, at: at(1, 15) }, hold).used?.amount, 0.5);
  assert.equal(powerStep({ value: 2, at: at(1) }, { value: 0, at: at(3) }, hold).used, null);
  assert.equal(powerStep({ value: -2, at: at(1) }, { value: 0, at: at(1, 15) }, hold).used?.amount, -0.5);
});

test("spread over its half hours", () => {
  const s = spread({ from: at(1, 15), to: at(2, 15), amount: 4 });
  assert.deepEqual(s, [[at(1), 1], [at(1, 30), 2], [at(2), 1]]);
  assert.equal(s[1]![0] - s[0]![0], SLOT_MS);
});
