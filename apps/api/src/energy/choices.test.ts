import test from "node:test";
import assert from "node:assert/strict";
import type { CapabilityRow } from "../capabilities/store.js";
import { measuredDevices, powerItemFor } from "./choices.js";

const item = (id: string, device: string, name: string, unit: string) =>
  ({ id, device_id: device, device_name: device, room_name: null, name, original_name: name, unit, source_type: "sensor" }) as CapabilityRow;
const items = [
  item("1", "Desk plug", "Power", "W"),
  item("2", "Desk plug", "Energy today", "kWh"),
  item("3", "Desk plug", "Energy total", "kWh"),
  item("4", "Desk plug", "Energy yesterday", "kWh"),
  item("5", "Garage", "Charger power", "W"),
  item("6", "Garage", "Temperature", "°C"),
];

test("a plug's readings are one device, added up from its total so far", () => {
  const d = measuredDevices(items);
  assert.deepEqual(d.map((m) => [m.id, m.name]), [["3", "Desk plug"], ["5", "Garage · Charger"]]);
  assert.equal(d[0]!.powerItem!.id, "1");
});

test("the power beside a meter's total", () => {
  assert.equal(powerItemFor(items[1]!, items)!.id, "1");
  assert.equal(powerItemFor(items[0]!, items)!.id, "1");
  assert.equal(powerItemFor(item("9", "Glow", "Meter", "kWh"), [item("9", "Glow", "Meter", "kWh"), item("8", "Glow", "Import", "W")])!.id, "8");
});
