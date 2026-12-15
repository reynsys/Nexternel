import assert from "node:assert/strict";
import test from "node:test";
import { canHaveTimer, isTimerMinutes, minutesText, timeLeftText } from "./timer.js";

test("switches, lights and fans that can be switched have timers; doors, blinds and heating have none", () => {
  for (const k of ["switch", "light", "fan"]) assert.equal(canHaveTimer(k, true), true);
  for (const k of ["cover", "climate", "door", "temperature"]) assert.equal(canHaveTimer(k, true), false);
  assert.equal(canHaveTimer("switch", false), false);
});

test("whole minutes, from 1 minute to 24 hours", () => {
  for (const m of [1, 20, 1440]) assert.equal(isTimerMinutes(m), true);
  for (const m of [0, -5, 1.5, 1441, "20", null, Number.NaN]) assert.equal(isTimerMinutes(m), false);
});

test("times in words", () => {
  assert.deepEqual([5, 60, 80, 120].map(minutesText), ["5 min", "1 h", "1 h 20 min", "2 h"]);
  assert.deepEqual([45_000, 60_000, 61_000, 18 * 60_000, 60 * 60_000, 80 * 60_000, -5].map(timeLeftText), ["45 s", "1 min", "2 min", "18 min", "1 h", "1 h 20", "0 s"]);
});
