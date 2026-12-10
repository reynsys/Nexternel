import assert from "node:assert/strict";
import test from "node:test";
import type { LiveCapabilityState } from "../telemetry/state-cache.js";
import { knownValue } from "./known.js";

const now = Date.UTC(2026, 11, 10, 12);
const live = (value: unknown, ageMin: number, over: Partial<LiveCapabilityState> = {}): LiveCapabilityState => ({
  capabilityId: "x", value, quality: "good", updatedAt: new Date(now - ageMin * 60_000).toISOString(), ...over,
});
const door = { name: "Front door", kind: "door", deviceName: "Hallway", connection: "mqtt" };
const temp = { name: "Temperature", kind: "temperature", deviceName: "Bedroom", connection: "mqtt" };

test("a door that has not moved for hours is still known while its device is online", () => {
  assert.equal(knownValue(door, live(true, 300, { quality: "stale" }), true, now).live?.value, true);
  assert.equal(knownValue(door, live(true, 300, { quality: "stale" }), false, now).why, "Hallway is offline");
});

test("a number must be recent, and one replayed on connecting does not count", () => {
  assert.equal(knownValue(temp, live(21, 5, { quality: "stale" }), true, now).live?.value, 21);
  assert.equal(knownValue(temp, live(21, 40, { quality: "stale" }), true, now).why, "Bedroom Temperature has no recent reading");
  assert.equal(knownValue(temp, live(21, 0, { quality: "stale", retained: true }), true, now).live, null);
});

test("a removed item, a sensor not answering, and no reading yet", () => {
  assert.match(knownValue(null, null, true, now).why!, /no longer in Nexternel/);
  assert.match(knownValue(temp, live(null, 0, { quality: "error" }), true, now).why!, /not answering/);
  assert.match(knownValue(temp, null, true, now).why!, /has no reading/);
});
