import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { nodesFrom } from "./client.js";
import { planZigbeeItems, saysWhatWasSent, type Expose } from "./items.js";
import { stickOf } from "./sticks.js";

/** Real products as Zigbee2MQTT 2.14.4 describes them (its device library), without the long texts. */
const products = JSON.parse(fs.readFileSync(new URL("./products.test-data.json", import.meta.url), "utf8")) as Record<string, { exposes: Expose[] }>;
const plan = (model: string, name = "Thing") => planZigbeeItems(products[model]!.exposes, name);
const item = (model: string, slug: string) => { const i = plan(model).find((x) => x.slug === slug); assert.ok(i, `${model} has ${slug}`); return i; };
const list = (model: string) => plan(model).map((i) => `${i.slug} ${i.kind === "sensor" ? `${i.sensorType} ${i.unit}`.trim() : i.kind === "control" ? i.controlType : "switch"} "${i.name}"`);

test("a device's readings and switches, without its own settings and technical details", () => {
  assert.deepEqual(list("SP 240"), ['state switch "Thing"', 'power power W "Power"', 'voltage voltage V "Voltage"', 'current current A "Current"', 'energy energy kWh "Energy"']);
  assert.deepEqual(list("SNZB-02D"), ['battery battery % "Battery"', 'temperature temperature °C "Temperature"', 'humidity humidity % "Humidity"']);
  assert.deepEqual(list("SNZB-04"), ['battery battery % "Battery"', 'contact door "Contact"']);
  assert.deepEqual(list("RTCGQ11LM"), ['battery battery % "Battery"', 'occupancy motion "Motion"', 'illuminance illuminance lx "Light level"']);
  assert.deepEqual(list("SJCGQ11LM"), ['battery battery % "Battery"', 'water_leak alarm "Water leak"']);
  assert.deepEqual(list("TS0002"), ['state_l1 switch "Thing 1"', 'state_l2 switch "Thing 2"']);
  assert.deepEqual(list("E1757"), ['cover cover "Thing"', 'battery battery % "Battery"']);
});

test("a thermostat's settings that look like switches stay out", () => {
  assert.ok(list("TS0601_thermostat").every((l) => !l.includes("switch")), list("TS0601_thermostat").join());
});

test("a contact is open when Zigbee says it is not closed; other yes / no readings are as they are", () => {
  assert.equal(item("SNZB-04", "contact").read({ contact: false }), true);
  assert.equal(item("SNZB-04", "contact").read({ contact: true }), false);
  assert.equal(item("SJCGQ11LM", "water_leak").read({ water_leak: true }), true);
  assert.equal(item("SNZB-02D", "temperature").read({}), undefined);
  assert.equal(item("SNZB-02D", "temperature").read({ temperature: null }), "nan");
});

test("switches", () => {
  const two = item("TS0002", "state_l2");
  assert.equal(two.read({ state_l1: "ON", state_l2: "OFF" }), false);
  assert.deepEqual(two.ask!({ on: true }, {}), { state_l2: "ON" });
});

test("a lamp: brightness in percent, colour and white", () => {
  const lamp = item("9290012573A", "light");
  assert.deepEqual(lamp.kind === "control" && lamp.features, { brightness: true, color: true, white: true });
  assert.deepEqual(lamp.read({ state: "ON", brightness: 127, color_mode: "color_temp", color: { x: 0.4, y: 0.4 } }), { on: true, brightness: 50, white: true });
  assert.deepEqual(lamp.ask!({ on: false, brightness: 20 }, {}), { state: "OFF" });
  assert.deepEqual(lamp.ask!({ brightness: 100 }, {}), { brightness: 254 });
  assert.deepEqual(lamp.ask!({ white: true }, { color_temp: 250 }), { color_temp: 250 });
  // A colour comes back as it was sent.
  const red = lamp.ask!({ color: { h: 0, s: 1 } }, {}) as { color: { x: number; y: number } };
  const back = lamp.read({ state: "ON", color_mode: "xy", color: red.color }) as { color: { h: number; s: number }; white: boolean };
  assert.ok(Math.min(back.color.h, 360 - back.color.h) < 1 && back.color.s > 0.98 && back.white === false, JSON.stringify(back));
  for (let p = 1; p <= 100; p++) {
    const sent = lamp.ask!({ brightness: p }, {})!;
    assert.equal((lamp.read({ state: "ON", ...sent }) as { brightness: number }).brightness, p);
  }
});

test("blinds and heating", () => {
  assert.deepEqual(item("E1757", "cover").read({ position: 30 }), { position: 30 });
  assert.deepEqual(item("E1757", "cover").ask!({ position: 0 }, {}), { position: 0 });
  const valve = item("SRTS-A01", "heating");
  assert.deepEqual(valve.kind === "control" && valve.features, { min: 5, max: 30, step: 0.5 });
  assert.deepEqual(valve.read({ occupied_heating_setpoint: 21, local_temperature: 19.4, system_mode: "off" }), { target: 21, current: 19.4, on: false });
  assert.deepEqual(valve.ask!({ on: true, target: 20 }, {}), { system_mode: "heat", occupied_heating_setpoint: 20 });
  // "heat" on this one is full heat all the time: on means "auto".
  assert.deepEqual(item("TS0601_thermostat", "heating").ask!({ on: true }, {}), { system_mode: "auto" });
});

test("the device's answer to what was sent, with its own rounding", () => {
  assert.ok(saysWhatWasSent({ color: { x: 0.701, y: 0.299, hue: 0 }, state: "ON" }, { color: { x: 0.7006, y: 0.2993 } }));
  assert.ok(!saysWhatWasSent({ state: "OFF" }, { state: "ON" }));
  assert.ok(!saysWhatWasSent({}, { position: 50 }));
});

test("sticks are known by what they say; other USB serial devices are never offered", () => {
  const usb = (maker: string, product: string, id = "10c4:ea60") => stickOf({ vendorId: id.split(":")[0]!, productId: id.split(":")[1]!, maker, product, serial: "1" })?.adapter;
  assert.equal(usb("ITead", "Sonoff Zigbee 3.0 USB Dongle Plus"), "zstack");
  assert.equal(usb("Itead", "Sonoff Zigbee 3.0 USB Dongle Plus V2"), "ember");
  assert.equal(usb("SONOFF", "SONOFF Dongle Plus MG24"), "ember");
  assert.equal(usb("Nabu Casa", "ZBT-2", "303a:4001"), "ember");
  assert.equal(usb("SMLIGHT", "SMLIGHT SLZB-07p7"), "zstack");
  assert.equal(usb("Silicon Labs", "CP2102 USB to UART Bridge Controller"), undefined);
  assert.equal(usb("", "USB Serial", "1a86:7523"), undefined);
});

test("the list of devices leaves the stick itself out", () => {
  const nodes = nodesFrom([
    { ieee_address: "0x00124b0000000001", type: "Coordinator", interview_completed: true },
    { ieee_address: "0x00124b0000000002", type: "EndDevice", interview_completed: true, power_source: "Battery", model_id: "x", definition: null },
  ]);
  assert.deepEqual(nodes.map((n) => [n.ieee, n.ready, n.battery, n.exposes.length]), [["0x00124b0000000002", true, true, 0]]);
});

test("a remote: its buttons are one item, with the presses it can send", () => {
  const remote = plan("SNZB-01", "Hall remote").find((i) => i.kind === "sensor" && i.sensorType === "remote");
  assert.ok(remote && remote.kind === "sensor");
  assert.equal(remote.name, "Buttons");
  assert.deepEqual(remote.presses, ["single", "double", "long"]);
  assert.equal(remote.read({ action: "single" }), "single");
  assert.equal(remote.read({ action: "" }), undefined);
  assert.equal(remote.read({ battery: 80 }), undefined);
  const many = planZigbeeItems([
    { type: "enum", name: "action", property: "action", access: 1, category: "diagnostic", values: ["on", "recall_*", "1_single"] },
    { type: "numeric", name: "action_angle", property: "action_angle", access: 1, unit: "°" },
  ], "Knob");
  assert.deepEqual(many.map((i) => i.kind === "sensor" && i.presses), [["on", "1_single"]]);
});
