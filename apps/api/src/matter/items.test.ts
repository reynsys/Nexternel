import assert from "node:assert/strict";
import { test } from "node:test";
import { reportConfirms } from "../devices/controls.js";
import { askControl, askSwitch, cleanSetupCode, hsToXy, planMatterItems, readMatterItem, slugsOfAttribute, xyToHs, type Attributes } from "./items.js";

/** As heard from the toolkit's pretend devices (matter/pretend-device.mjs). */
const PLUG: Attributes = {
  "0/40/1": "Pretend maker", "0/40/3": "Smart plug",
  "1/29/0": [{ "0": 266, "1": 5 }], "1/6/0": true, "1/6/65532": 1,
  "2/29/0": [{ "0": 1296, "1": 1 }], "2/144/4": 236053, "2/144/5": 178, "2/144/8": 42015, "2/145/1": { "0": 12400000 },
};
const LAMP: Attributes = { "1/29/0": [{ "0": 269, "1": 4 }], "1/6/0": true, "1/8/0": 127, "1/768/8": 0, "1/768/0": 85, "1/768/1": 254, "1/768/7": 300, "1/768/65532": 25 };

test("a plug that measures: one switch with the device's name, and its readings in Nexternel's units", () => {
  const plan = planMatterItems(PLUG, "Desk plug");
  assert.deepEqual(plan.map((i) => [i.slug, i.kind, i.name]), [
    ["e1_switch", "relay", "Desk plug"], ["e2_power", "sensor", "Power"], ["e2_voltage", "sensor", "Voltage"], ["e2_current", "sensor", "Current"], ["e2_energy", "sensor", "Energy"],
  ]);
  const now = (slug: string) => readMatterItem(PLUG, slug)?.value;
  assert.deepEqual([now("e1_switch"), now("e2_power"), now("e2_voltage"), now("e2_current"), now("e2_energy")], [true, 42, 236.1, 0.178, 12.4]);
  assert.deepEqual(askSwitch("e1_switch", false), [{ do: "command", endpoint: 1, cluster: 6, command: "off", payload: {} }]);
  assert.deepEqual(askSwitch("e2_power", true), []);
});

test("readings: units, yes / no, and a value the device cannot measure", () => {
  const a: Attributes = {
    "1/1026/0": 2140, "2/1029/0": 4812, "3/1027/0": 1013, "4/1024/0": 20001, "5/1030/0": 1, "6/29/0": [{ "0": 21 }], "6/69/0": true, "7/29/0": [{ "0": 67 }], "7/69/0": true,
    "0/47/12": 181, "8/1026/0": null, "9/1030/0": { occupied: false }, "10/92/1": 2, "10/92/2": 0, "1/1026/65533": 4,
  };
  const now = (slug: string) => readMatterItem(a, slug)?.value;
  assert.deepEqual([now("e1_temperature"), now("e2_humidity"), now("e3_pressure"), now("e4_light_level"), now("e5_motion"), now("e9_motion")], [21.4, 48.12, 1013, 100, true, false]);
  assert.equal(now("e6_contact"), false, "Matter's closed contact is Nexternel's 'not open'");
  assert.equal(now("e7_detected"), true);
  assert.equal(now("e0_battery"), 91);
  assert.equal(now("e8_temperature"), "nan");
  assert.deepEqual([now("e10_smoke"), now("e10_carbon_monoxide")], [true, false]);
  const names = planMatterItems(a, "Sensor").map((i) => i.name);
  assert.equal(new Set(names).size, names.length, "every name is used once");
  assert.ok(names.includes("Water leak"));
});

test("a colour lamp: what it shows is what was asked, also after Matter's rounding", () => {
  const item = planMatterItems(LAMP, "Lamp");
  assert.equal(item.length, 1);
  assert.deepEqual(item[0], { kind: "control", name: "Lamp", slug: "e1_light", controlType: "light", features: { brightness: true, color: true, white: true }, endpoint: 1 });
  assert.deepEqual(readMatterItem(LAMP, "e1_light")?.value, { on: true, brightness: 50, white: false, color: { h: 120.5, s: 1 } });
  for (let h = 0; h < 360; h += 7) {
    for (const brightness of [1, 33, 50, 100]) {
      const want = { brightness, color: { h, s: 0.63 }, white: false };
      const [level, colour] = askControl("e1_light", want, LAMP) as { payload: Record<string, number> }[];
      const after = { ...LAMP, "1/8/0": level!.payload.level, "1/768/0": colour!.payload.hue, "1/768/1": colour!.payload.saturation };
      assert.ok(reportConfirms(readMatterItem(after, "e1_light")!.value as never, want), `hue ${h} brightness ${brightness}`);
    }
  }
  assert.deepEqual(readMatterItem({ ...LAMP, "1/768/8": 2 }, "e1_light")?.value, { on: true, brightness: 50, white: true });
  assert.deepEqual(askControl("e1_light", { on: false }, LAMP), [{ do: "command", endpoint: 1, cluster: 6, command: "off", payload: {} }]);
});

test("a lamp that only knows colour points: asked and read back the same colour", () => {
  const xyLamp: Attributes = { ...LAMP, "1/768/65532": 8, "1/768/8": 1 };
  for (const h of [0, 30, 60, 120, 180, 240, 300]) {
    const want = { color: { h, s: 0.8 }, white: false };
    const [ask] = askControl("e1_light", want, xyLamp) as { command: string; payload: Record<string, number> }[];
    assert.equal(ask!.command, "moveToColor");
    const back = readMatterItem({ ...xyLamp, "1/768/3": ask!.payload.colorX, "1/768/4": ask!.payload.colorY }, "e1_light")!.value;
    assert.ok(reportConfirms(back as never, want), `hue ${h}: ${JSON.stringify(back)}`);
  }
  const xy = hsToXy({ h: 0, s: 1 });
  assert.equal(xyToHs(xy.x, xy.y)?.h, 0);
});

test("blinds count the other way round, and say where they are going while they move", () => {
  const b: Attributes = { "1/29/0": [{ "0": 514 }], "1/258/14": 10000, "1/258/11": 2500, "1/258/10": 0 };
  assert.equal(planMatterItems(b, "Blind")[0]?.slug, "e1_cover");
  assert.deepEqual(readMatterItem(b, "e1_cover")?.value, { position: 0 });
  assert.deepEqual(readMatterItem({ ...b, "1/258/10": 5 }, "e1_cover")?.value, { position: 75 });
  assert.deepEqual(askControl("e1_cover", { position: 75 }, b), [{ do: "command", endpoint: 1, cluster: 258, command: "goToLiftPercentage", payload: { liftPercent100thsValue: 2500 } }]);
});

test("heating and fan", () => {
  const t: Attributes = { "1/29/0": [{ "0": 769 }], "1/513/0": 1950, "1/513/18": 2000, "1/513/21": 700, "1/513/22": 3000, "1/513/28": 4, "1/513/41": 1 };
  const [heat] = planMatterItems(t, "Hall heating");
  assert.deepEqual(heat, { kind: "control", name: "Hall heating", slug: "e1_heating", controlType: "thermostat", features: { min: 7, max: 30, step: 0.5 }, endpoint: 1 });
  assert.deepEqual(readMatterItem(t, "e1_heating")?.value, { current: 19.5, target: 20, on: true, heating: true });
  assert.deepEqual(askControl("e1_heating", { target: 21.5 }, t), [{ do: "write", path: "1/513/18", value: 2150 }]);
  const f: Attributes = { "1/29/0": [{ "0": 43 }], "1/514/2": 0, "1/514/3": 0 };
  assert.deepEqual(readMatterItem(f, "e1_fan")?.value, { on: false });
  assert.deepEqual(askControl("e1_fan", { speed: 70 }, f), [{ do: "write", path: "1/514/2", value: 70 }]);
});

test("a bridge names its devices itself; two sockets on one device are told apart", () => {
  const bridge: Attributes = { "3/29/0": [{ "0": 256 }], "3/6/0": false, "3/57/5": "Hall lamp", "4/29/0": [{ "0": 770 }], "4/1026/0": 2000, "4/57/5": "Shed" };
  assert.deepEqual(planMatterItems(bridge, "Bridge").map((i) => i.name), ["Hall lamp", "Shed temperature"]);
  const twin: Attributes = { "1/29/0": [{ "0": 266 }], "1/6/0": false, "2/29/0": [{ "0": 266 }], "2/6/0": false };
  assert.deepEqual(planMatterItems(twin, "Plug").map((i) => i.name), ["Plug 1", "Plug 2"]);
});

test("only the items a change belongs to are read again", () => {
  const slugs = ["e1_switch", "e2_power", "e2_voltage", "e1_light"];
  assert.deepEqual(slugsOfAttribute("1/6/0", slugs), ["e1_switch", "e1_light"]);
  assert.deepEqual(slugsOfAttribute("2/144/8", slugs), ["e2_power"]);
  assert.deepEqual(slugsOfAttribute("2/6/0", slugs), []);
});

test("setup codes as people type them", () => {
  assert.equal(cleanSetupCode(" 3497-011-2332 "), "34970112332");
  assert.equal(cleanSetupCode("mt:y.k90afn00ka0648g00"), "MT:Y.K90AFN00KA0648G00");
  for (const bad of ["1234", "", "3497-011-233x", null, "https://example.com"]) assert.equal(cleanSetupCode(bad), null);
});
