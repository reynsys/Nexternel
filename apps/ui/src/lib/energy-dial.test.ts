import test from "node:test";
import assert from "node:assert/strict";
import { chargeBlocks, dialsOf, hourBlocks } from "./energy-dial.ts";
import type { EnergyNow } from "../api";

const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, i) => at[i] ?? 0);
const today = (kind: string, used: number, more = {}) => ({ id: kind, kind, name: kind, unit: "kWh", used, hours: hours({ 7: used }), before: null, device: "Meter", recent: true, why: null, ...more });
const home = (more: object): EnergyNow => ({ hour: 8.5, meter: true, grid: 400, gridWhy: null, hasSolar: false, solar: null, solarWhy: null, sent: 0, home: 400, battery: null, today: [], sentToday: 0, rest: null, devices: [], ...more }) as EnergyNow;

test("each hour against the fullest one; a little use is still seen", () => {
  const b = hourBlocks(hours({ 6: 8, 7: 4, 3: 0.01 }));
  assert.equal(b[6], 1);
  assert.equal(b[7], 0.5);
  assert.equal(b[3], 0.07);
  assert.equal(b[0], 0);
  assert.deepEqual(hourBlocks(hours({})), hours({}));
});

test("a battery fills its blocks by how full it is", () => {
  assert.equal(chargeBlocks(50).reduce((a, n) => a + n, 0), 12);
  assert.equal(chargeBlocks(null).reduce((a, n) => a + n, 0), 0);
});

test("electricity and gas each have their own circle, electricity first", () => {
  const d = dialsOf(home({ today: [today("water", 142, { unit: "L" }), today("gas", 12, { before: 15 }), today("electricity", 2)] }));
  assert.deepEqual(d.map((x) => x.kind), ["electricity", "gas", "water"]);
  assert.deepEqual([d[0]!.value, d[0]!.under], ["400 W", ["2.0 kWh", "today"]]);
  assert.deepEqual([d[1]!.value, d[1]!.under], ["12.0 kWh", ["today"]]);
  assert.deepEqual(d[1]!.compare, { today: 12, before: 15, unit: "kWh" });
  assert.equal(d[0]!.compare, null);
});

test("a home without an electricity meter, and one without any", () => {
  assert.deepEqual(dialsOf(home({ meter: false, grid: null, home: null, today: [today("gas", 12)] })).map((x) => x.kind), ["gas"]);
  assert.deepEqual(dialsOf(home({ meter: false, grid: null, home: null })), []);
});

test("sent to the grid, and a battery", () => {
  const d = dialsOf(home({ sent: 900, grid: 0, battery: { watts: -640, charge: 41, why: null, device: "Battery" }, today: [today("electricity", 2)] }));
  assert.deepEqual([d[0]!.name, d[0]!.value], ["To the grid", "900 W"]);
  assert.deepEqual([d[1]!.value, d[1]!.under, d[1]!.hours], ["640 W", ["41%", "Filling"], null]);
});
