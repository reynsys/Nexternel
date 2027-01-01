import assert from "node:assert/strict";
import test from "node:test";
import { SENSOR_NOT_ANSWERING, parseCapabilityReading, yesNoWord } from "./parse-capability-reading.ts";

const cap = (value: unknown, quality: string) => ({ unit: "°C", kind: "temperature", state: { value, quality, updatedAt: "2026-11-01T16:00:00Z" } });

test("a reading whose board cannot read the sensor says so (panels and the Devices page)", () => {
  assert.deepEqual(parseCapabilityReading(cap(null, "error")), { value: SENSOR_NOT_ANSWERING, unit: "" });
});

test("a normal reading shows its value and unit; no reading yet shows a dash", () => {
  assert.deepEqual(parseCapabilityReading(cap(23.8, "good")), { value: "23.8", unit: "°C" });
  assert.deepEqual(parseCapabilityReading(cap(21, "stale")), { value: "—", unit: "" });
});

test("a dose rate shows two digits", () => {
  assert.deepEqual(parseCapabilityReading({ ...cap(0.2, "good"), unit: "µSv/h", kind: "number" }), { value: "0.20", unit: "µSv/h" });
});

test("a yes/no reading says what it is, in words", () => {
  const words = (kind: string) => [true, false].map((value) => parseCapabilityReading({ ...cap(value, "good"), kind }).value);
  assert.deepEqual(words("door"), ["Open", "Closed"]);
  assert.deepEqual(words("motion"), ["Motion", "No motion"]);
  assert.deepEqual(words("binary_sensor"), ["Person", "No person"]);
  assert.deepEqual(words("alarm"), ["Detected", "Not detected"]);
  assert.deepEqual(words("switch"), ["On", "Off"]);
  assert.deepEqual(words("number"), ["Yes", "No"]);
  assert.equal(yesNoWord(undefined, true), "Yes");
});

test("heating, blinds and fans read in words, never [object Object] (Rey 14/12/2026)", () => {
  const read = (kind: string, value: unknown) =>
    parseCapabilityReading({ kind, unit: null, state: { value, quality: "good", updatedAt: "2026-12-14T12:00:00Z" } } as never).value;
  assert.equal(read("thermostat", { on: true, target: 21 }), "21°");
  assert.equal(read("cover", { position: 60 }), "60%");
  assert.equal(read("cover", { position: 0 }), "Closed");
  assert.equal(read("fan", { on: true, speed: 55 }), "Medium");
  assert.equal(read("light", { on: false, brightness: 70 }), "Off");
});
