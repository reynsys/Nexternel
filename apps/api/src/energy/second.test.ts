import test from "node:test";
import assert from "node:assert/strict";
import { clip, SecondMeter } from "./second.js";

const sum = (u: { amount: number }[]) => u.reduce((a, x) => a + x.amount, 0);

test("while the main meter reports, the second one adds nothing", () => {
  const s = new SecondMeter();
  s.saw({ from: 0, to: 10, amount: 1 });
  s.saw({ from: 10, to: 20, amount: 1 });
  assert.deepEqual(s.mainReported(20, true), []);
  assert.deepEqual(s.takeOver(20), []);
});

test("silent main meter: only the time it did not count is taken, once", () => {
  const s = new SecondMeter();
  s.saw({ from: 0, to: 10, amount: 10 });
  s.saw({ from: 10, to: 20, amount: 10 });
  assert.equal(sum(s.takeOver(5)), 15);
  assert.equal(sum(s.takeOver(5)), 0);
  s.saw({ from: 20, to: 30, amount: 10 });
  // Back in the middle: up to there it is the second meter's, after that the main one's.
  assert.equal(sum(s.mainReported(26, false)), 6);
  assert.equal(sum(s.mainReported(40, true)), 0);
});

test("a part of what was used", () => {
  assert.deepEqual(clip({ from: 0, to: 10, amount: 10 }, 4, 6), { from: 4, to: 6, amount: 2 });
  assert.equal(clip({ from: 0, to: 10, amount: 10 }, 10), null);
});
