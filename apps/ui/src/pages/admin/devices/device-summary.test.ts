import assert from "node:assert/strict";
import test from "node:test";
import type { Capability, DeviceRecord } from "../../../api";
import { deviceStatus, deviceSummary } from "./device-summary.ts";

const dev = (over: Partial<DeviceRecord> = {}): DeviceRecord =>
  ({ id: "d", roomId: null, roomName: null, name: "Board", slug: "b", mqttTopicPrefix: "n/b", esphomeName: null, ipAddress: null, macAddress: null, isEnabled: true, isOnline: true, connectivityState: "online", lastSeenAt: null, sensors: [], relays: [], controls: [], ...over }) as DeviceRecord;
const sensor = (id: string, unit: string) => ({ id, name: id, slug: id, sensorType: "temperature", unit, esphomeEntityId: null, mqttStateTopic: "", isEnabled: true, capabilityId: id });
const relay = (id: string, lastState: string) => ({ id, name: id, slug: id, esphomeEntityId: null, mqttCommandTopic: "", mqttStateTopic: "", lastState, isEnabled: true });

test("the list summary: live values, switches, or how many readings when there are no values", () => {
  const values = new Map<string, Capability>([["t", { id: "t", unit: "°C", state: { value: 21.43, quality: "good", updatedAt: "" } } as Capability]]);
  assert.equal(deviceSummary(dev({ sensors: [sensor("t", "°C")] }), values), "21.4 °C");
  assert.equal(deviceSummary(dev({ sensors: [sensor("x", "%"), sensor("y", "%")] }), values), "2 readings");
  const lamp = { id: "c", name: "Lamp", slug: "c", controlType: "light", isEnabled: true, capabilityId: "c", systemId: null, customName: null, icon: null };
  assert.equal(deviceSummary(dev({ controls: [lamp] }), values), "Lamp");
  assert.equal(deviceSummary(dev({ controls: [lamp] }), new Map([["c", { id: "c", state: { value: { on: true, brightness: 60 }, quality: "good", updatedAt: "" } } as Capability]])), "60%");
  assert.equal(deviceSummary(dev({ relays: [relay("a", "OFF"), relay("b", "ON")] as DeviceRecord["relays"] }), values), "2 switches · 1 on");
});

test("one status word: switched off, offline, update ready, online", () => {
  assert.equal(deviceStatus(dev({ isEnabled: false })).word, "Switched off");
  assert.equal(deviceStatus(dev({ connectivityState: "offline" })).word, "Offline");
  assert.equal(deviceStatus(dev(), { updateState: "update" } as never).word, "Update ready");
  assert.equal(deviceStatus(dev()).word, "Online");
});

test("an online board whose sensor does not answer needs attention, and its summary says so", () => {
  const values = new Map<string, Capability>([["t", { id: "t", unit: "°C", state: { value: null, quality: "error", updatedAt: "" } } as Capability]]);
  const board = dev({ sensors: [sensor("t", "°C")] });
  assert.deepEqual(deviceStatus(board, null, values), { word: "Sensor not answering", tone: "warn" });
  assert.equal(deviceSummary(board, values), "Sensor not answering");
  assert.equal(deviceStatus(dev({ connectivityState: "offline", sensors: [sensor("t", "°C")] }), null, values).word, "Offline");
});

test("a Nexternel switch is always working, and says on or off", () => {
  const sw = dev({ connection: "nexternel", connectivityState: "no_recent_data", relays: [{ ...relay("a", "OFF"), capabilityId: "c" }] as DeviceRecord["relays"] });
  assert.equal(deviceStatus(sw).word, "Working");
  assert.equal(deviceSummary(sw, new Map()), "Switch · off");
  assert.equal(deviceSummary(sw, new Map([["c", { id: "c", state: { value: true, quality: "good", updatedAt: "" } } as Capability]])), "Switch · on");
});
