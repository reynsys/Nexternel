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

test("a yes/no reading says what it is, in words", () => {
  const words = (kind: string) => [true, false].map((value) => parseCapabilityReading({ ...cap(value, "good"), kind }).value);
  assert.deepEqual(words("door"), ["Open", "Closed"]);
  assert.deepEqual(words("motion"), ["Motion", "No motion"]);
  assert.deepEqual(words("binary_sensor"), ["Person", "No person"]);
  assert.deepEqual(words("switch"), ["On", "Off"]);
  assert.deepEqual(words("number"), ["Yes", "No"]);
  assert.equal(yesNoWord(undefined, true), "Yes");
});
