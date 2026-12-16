import test from "node:test";
import assert from "node:assert/strict";
import { sumUse, type SumSource } from "./sums.js";

const h = (hour: number) => new Date(2026, 11, 16, hour).getTime();
const price = (unitPrice: number, standing: number) => [{ from: "2026-10-01", unitPrice, standing, every: "day" as const }];
const grid: SumSource = { id: "e", kind: "electricity", unit: "kWh", kwhPerM3: null, prices: price(0.25, 0.5) };
const gas: SumSource = { id: "g", kind: "gas", unit: "m³", kwhPerM3: 10, prices: price(0.06, 0.3) };
const base = { bars: [h(0), h(1), h(2)], end: h(3), perDay: false, days: ["2026-12-16"], firstDay: new Map([["e", "2026-12-01"], ["g", "2026-12-01"]]) };

test("use, cost and the standing charge; gas in m³ shown in kWh", () => {
  const s = sumUse({ ...base, rows: [{ key: "e", at: h(0), used: 1 }, { key: "e", at: h(1), used: 3 }, { key: "g", at: h(1), used: 2 }], sources: [grid, gas], deviceIds: [] });
  assert.deepEqual(s.sources[0], { id: "e", unit: "kWh", used: 4, cost: 1.5, standing: 0.5, bars: [1, 3, 0], costBars: [0.25, 0.75, 0] });
  assert.equal(s.sources[1]!.used, 20);
  assert.equal(s.sources[1]!.unit, "kWh");
  assert.equal(s.sources[1]!.cost, 1.5);
  assert.equal(s.everythingElse, null);
});

test("devices and everything else", () => {
  const s = sumUse({ ...base, rows: [{ key: "e", at: h(0), used: 4 }, { key: "plug", at: h(0), used: 1 }], sources: [grid], deviceIds: ["plug"] });
  assert.deepEqual(s.devices, [{ id: "plug", used: 1, cost: 0.25 }]);
  assert.deepEqual(s.everythingElse, { id: "else", used: 3, cost: 0.75 });
});

test("with solar, a device pays only for its share of what was bought", () => {
  const solar: SumSource = { id: "s", kind: "solar", unit: "kWh", kwhPerM3: null, prices: [] };
  const s = sumUse({
    ...base,
    rows: [{ key: "e", at: h(0), used: 1 }, { key: "s", at: h(0), used: 4 }, { key: "sent", at: h(0), used: 1 }, { key: "plug", at: h(0), used: 2 }],
    sources: [grid, solar],
    deviceIds: ["plug"],
  });
  assert.equal(s.devices[0]!.cost, 0.125);
  assert.equal(s.everythingElse!.used, 2);
  assert.equal(s.sources[1]!.cost, null);
});

test("no price yet: no cost, not zero", () => {
  const s = sumUse({ ...base, rows: [{ key: "e", at: h(0), used: 1 }], sources: [{ ...grid, prices: [] }], deviceIds: [] });
  assert.equal(s.sources[0]!.cost, null);
});
