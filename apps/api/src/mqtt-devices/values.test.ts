import assert from "node:assert/strict";
import test from "node:test";
import { cleanValueMap, mappedSwitchWord, messageParts, readMappedValue } from "./values.js";

const tasmota = '{"Time":"2026-12-14T13:20:00","ENERGY":{"Power":42,"Voltage":236,"Total":12.4}}';

test("a part of a JSON message is read by its path", () => {
  assert.equal(readMappedValue("power", tasmota, { path: ["ENERGY", "Power"] }), 42);
  assert.equal(readMappedValue("energy", tasmota, { path: ["ENERGY", "Total"] }), 12.4);
});

test("a message without the item's part leaves the item as it was (undefined)", () => {
  assert.equal(readMappedValue("power", '{"Wifi":{"RSSI":70}}', { path: ["ENERGY", "Power"] }), undefined);
  assert.equal(readMappedValue("power", "not json", { path: ["ENERGY", "Power"] }), undefined);
  assert.equal(readMappedValue("power", tasmota, { path: ["ENERGY"] }), undefined, "a group is not a value");
});

test("a number sent as text inside JSON is still a number", () => {
  assert.equal(readMappedValue("temperature", '{"t":"21.5"}', { path: ["t"] }), 21.5);
});

test("a switch understands the device's own on and off words", () => {
  const map = { on: "open", off: "shut" };
  assert.equal(readMappedValue("switch", "open", map), true);
  assert.equal(readMappedValue("switch", "SHUT", map), false);
  assert.equal(readMappedValue("switch", '{"state":"open"}', { ...map, path: ["state"] }), true);
});

test("without its own words a switch keeps the usual ones and JSON true/false", () => {
  assert.equal(readMappedValue("switch", "ON", {}), true);
  assert.equal(readMappedValue("switch", '{"on":false}', { path: ["on"] }), false);
  assert.equal(readMappedValue("door", '{"contact":true}', { path: ["contact"] }), true);
});

test("a switch is sent its own words; none means the usual ones", () => {
  assert.equal(mappedSwitchWord({ on: "1", off: "0" }, true), "1");
  assert.equal(mappedSwitchWord({ on: "1", off: "0" }, false), "0");
  assert.equal(mappedSwitchWord({}, true), null);
  assert.equal(mappedSwitchWord(null, true), null);
});

test("every plain value in a message is a part, nested ones too", () => {
  const parts = messageParts(tasmota);
  assert.deepEqual(
    parts.map((p) => p.path.join(".")),
    ["Time", "ENERGY.Power", "ENERGY.Voltage", "ENERGY.Total"]
  );
  assert.deepEqual(messageParts("ON"), [{ path: [], value: "ON" }]);
  assert.deepEqual(messageParts("{broken"), [{ path: [], value: "{broken" }]);
});

test("value maps from outside keep only what they may hold", () => {
  assert.deepEqual(cleanValueMap({ path: ["a", 3, ""], on: " ON ", off: "", x: 1 }), { path: ["a"], on: "ON" });
  assert.deepEqual(cleanValueMap("nope"), {});
});
