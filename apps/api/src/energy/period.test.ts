import test from "node:test";
import assert from "node:assert/strict";
import { barsOf, dayOf, parseDay, periodOf, sameMomentBefore } from "./period.js";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();

test("the week starts on Monday", () => {
  const w = periodOf("week", at(2026, 12, 16, 9));
  assert.equal(dayOf(w.start), "2026-12-14");
  assert.equal(dayOf(w.end), "2026-12-21");
  assert.equal(dayOf(periodOf("week", at(2026, 12, 20)).start), "2026-12-14");
});
test("bars", () => {
  assert.equal(barsOf("month", periodOf("month", at(2028, 2, 10))).length, 29);
  assert.equal(barsOf("year", periodOf("year", at(2026, 2, 10))).length, 12);
  assert.equal(barsOf("week", periodOf("week", at(2026, 12, 16))).length, 7);
  // The days the clock changes have 23 or 25 hours; others 24.
  assert.equal(barsOf("day", periodOf("day", at(2026, 12, 16))).length, 24);
});
test("the same moment before", () => {
  assert.equal(sameMomentBefore("month", at(2026, 12, 16, 9)), at(2026, 11, 16, 9));
  assert.equal(sameMomentBefore("month", at(2026, 3, 31, 9)), at(2026, 3, 1));
  assert.equal(sameMomentBefore("day", at(2026, 1, 1, 9)), at(2025, 12, 31, 9));
});
test("days as text", () => {
  assert.equal(parseDay("2026-02-30"), null);
  assert.equal(parseDay("2026-12-16"), at(2026, 12, 16));
});
