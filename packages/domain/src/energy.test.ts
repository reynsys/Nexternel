import test from "node:test";
import assert from "node:assert/strict";
import { currencyOf, energyDeviceName, energyUnitFor, measuresEnergy, moneyText, priceOn, standingPerDay } from "./energy.ts";

test("which readings can be which meter", () => {
  assert.ok(measuresEnergy("electricity", "kWh") && measuresEnergy("electricity", "W"));
  assert.ok(!measuresEnergy("electricity", "m³") && !measuresEnergy("water", "kWh"));
  assert.ok(measuresEnergy("gas", "m3") && measuresEnergy("gas", "kWh") && measuresEnergy("heating", "GJ"));
  assert.ok(!measuresEnergy("other", "°C"));
});

test("use is kept in kWh, or the meter's own kind of unit", () => {
  assert.equal(energyUnitFor("W"), "kWh");
  assert.equal(energyUnitFor("Wh"), "kWh");
  assert.equal(energyUnitFor("L"), "m³");
  assert.equal(energyUnitFor("ft3"), "ft³");
  assert.equal(energyUnitFor("gal"), "gal");
});

test("a past day keeps the price it had", () => {
  const prices = [
    { from: "2026-10-01", unitPrice: 0.263, standing: 0.52, every: "day" as const },
    { from: "2026-07-01", unitPrice: 0.249, standing: 0.51, every: "day" as const },
  ];
  assert.equal(priceOn(prices, "2026-09-30")?.unitPrice, 0.249);
  assert.equal(priceOn(prices, "2026-10-01")?.unitPrice, 0.263);
  assert.equal(priceOn(prices, "2026-06-30"), null);
});

test("a standing charge per day, month or year", () => {
  const p = { from: "2026-01-01", unitPrice: 0, standing: 31 };
  assert.equal(standingPerDay({ ...p, every: "day" }, "2026-12-16"), 31);
  assert.equal(standingPerDay({ ...p, every: "month" }, "2026-12-16"), 1);
  assert.equal(standingPerDay({ ...p, standing: 366, every: "year" }, "2028-02-01"), 1);
});

test("amounts as written", () => {
  assert.equal(moneyText(3.75, currencyOf("GBP")), "£3.75");
  assert.equal(moneyText(-0.5, currencyOf("EUR")), "−€0.50");
  assert.equal(moneyText(3.75, currencyOf("SEK")), "3.75 kr");
});

test("a device's name in the list", () => {
  assert.equal(energyDeviceName("Desk plug", "Power"), "Desk plug");
  assert.equal(energyDeviceName("Desk plug", "Total"), "Desk plug");
  assert.equal(energyDeviceName("House", "Energy today"), "House");
  assert.equal(energyDeviceName("Garage", "Charger power"), "Garage · Charger");
  assert.equal(energyDeviceName("Glow", "House - Daily Energy"), "Glow · House");
  assert.equal(energyDeviceName("Glow", "House - Power Consumption"), "Glow · House");
});

test("a battery is followed by its power", () => {
  assert.ok(measuresEnergy("battery", "W") && measuresEnergy("battery", "kW"));
  assert.ok(!measuresEnergy("battery", "kWh") && !measuresEnergy("battery", "%"));
});
