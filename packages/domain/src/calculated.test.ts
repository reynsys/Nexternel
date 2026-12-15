import assert from "node:assert/strict";
import test from "node:test";
import { calcCanWork, calcOpsFor, calculate, convertUnit, isMadeFrom, numberOf, unitFamily } from "./calculated.ts";

const c = (...v: (number | null)[]) => v.map((value) => ({ value, unit: "°C" }));

test("each calculation", () => {
  assert.deepEqual(calculate("average", "others", "°C", c(17.2, 19, 19.4)), { value: 18.533, used: 3 });
  assert.equal(calculate("total", "none", "°C", c(0.1, 0.2)).value, 0.3);
  assert.equal(calculate("highest", "others", "°C", c(-3, -5)).value, -3);
  assert.equal(calculate("lowest", "others", "°C", c(-3, -5)).value, -5);
  assert.equal(calculate("difference", "none", "°C", c(700, 40, 2)).value, 658);
});

test("a missing reading: the others, or no value", () => {
  assert.deepEqual(calculate("average", "others", "°C", c(10, null, 20)), { value: 15, used: 2 });
  assert.deepEqual(calculate("total", "none", "°C", c(10, null, 20)), { value: null, used: 2 });
  assert.equal(calculate("average", "others", "°C", c(null, null)).value, null);
  // A difference needs its first reading and something to take away, whatever was chosen.
  assert.equal(calculate("difference", "others", "°C", c(null, 5, 6)).value, null);
  assert.equal(calculate("difference", "others", "°C", c(50, null)).value, null);
  assert.equal(calculate("difference", "others", "°C", c(50, null, 10)).value, 40);
});

test("units of one family are converted, others are not counted", () => {
  const power = [{ value: 1.5, unit: "kW" }, { value: 250, unit: "W" }];
  assert.equal(calculate("total", "none", "W", power).value, 1750);
  assert.equal(calculate("total", "none", "kW", power).value, 1.75);
  assert.ok(Math.abs(convertUnit(68, "°F", "°C")! - 20) < 1e-9);
  assert.ok(Math.abs(convertUnit(20, "°C", "°F")! - 68) < 1e-9);
  // A difference of temperatures in two units is a difference in degrees, not shifted by 32.
  assert.equal(calculate("difference", "none", "°C", [{ value: 20, unit: "°C" }, { value: 50, unit: "°F" }]).value, 10);
  assert.equal(convertUnit(5, "%", "lx"), null);
  assert.equal(convertUnit(5, "ug/m3", "µg/m³"), 5);
  assert.equal(unitFamily("μg/m³"), unitFamily("µg/m³"));
  assert.notEqual(unitFamily("mW"), "mW");
  assert.equal(convertUnit(1, "MW", "mW"), 1e9);
});

test("what is offered for each kind", () => {
  assert.equal(calcOpsFor("power")[0], "total");
  assert.ok(!calcOpsFor("temperature").includes("total"));
});

test("a removed reading", () => {
  const s = (...gone: boolean[]) => gone.map((g) => ({ gone: g }));
  assert.equal(calcCanWork("average", s(true, false)), true);
  assert.equal(calcCanWork("average", s(true, true)), false);
  assert.equal(calcCanWork("average", []), false);
  assert.equal(calcCanWork("difference", s(true, false, false)), false);
  assert.equal(calcCanWork("difference", s(false, true)), false);
  assert.equal(calcCanWork("difference", s(false, true, false)), true);
});

test("never in a circle", () => {
  const made: Record<string, string[]> = { a: ["b", "x"], b: ["y"], loop: ["loop2"], loop2: ["loop"] };
  const of = (id: string) => made[id];
  assert.equal(isMadeFrom("a", "y", of), true);
  assert.equal(isMadeFrom("b", "a", of), false);
  assert.equal(isMadeFrom("a", "a", of), true);
  assert.equal(isMadeFrom("loop", "z", of), false);
});

test("numbers sent as text count; words do not", () => {
  assert.equal(numberOf(" 21.5 "), 21.5);
  assert.equal(numberOf("nan"), null);
  assert.equal(numberOf(""), null);
  assert.equal(numberOf(true), null);
});
