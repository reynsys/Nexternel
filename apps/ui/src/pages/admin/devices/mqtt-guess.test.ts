import assert from "node:assert/strict";
import test from "node:test";
import { guessKind, guessName, guessOnOff, guessPresence, guessSendTo, startsTicked } from "./mqtt-guess";

test("kinds come from the value's name in the message", () => {
  assert.equal(guessKind(["ENERGY", "Power"], "tele/desk-plug/SENSOR", 42), "power");
  assert.equal(guessKind(["ENERGY", "Total"], "tele/desk-plug/SENSOR", 12.4), "energy");
  assert.equal(guessKind(["ENERGY", "Voltage"], "tele/desk-plug/SENSOR", 236), "voltage");
  assert.equal(guessKind(["temperature"], "zigbee2mqtt/hall", 21.5), "temperature");
  assert.equal(guessKind([], "home/garden/humidity", "81"), "humidity");
  assert.equal(guessKind(["occupancy"], "zigbee2mqtt/hall", true), "motion");
  assert.equal(guessKind(["contact"], "zigbee2mqtt/door", false), "door");
  assert.equal(guessKind([], "stat/desk-plug/POWER", "ON"), "switch");
  assert.equal(guessKind(["state"], "zigbee2mqtt/lamp", "OFF"), "switch");
});

test("plain numbers and text start unticked", () => {
  assert.equal(guessKind(["Uptime"], "tele/x/STATE", "0T02:14:07"), null);
  assert.equal(guessKind(["Wifi", "RSSI"], "tele/x/STATE", 72), "number");
  assert.equal(startsTicked(guessKind(["Wifi", "RSSI"], "tele/x/STATE", 72)), false);
  assert.equal(startsTicked(guessKind(["ENERGY", "Power"], "tele/x/SENSOR", 42)), true);
});

test("names are short and readable", () => {
  assert.equal(guessName(["ENERGY", "Power"], "tele/x/SENSOR"), "Power");
  assert.equal(guessName([], "stat/desk-plug/POWER"), "Power");
  assert.equal(guessName(["linkquality"], "zigbee2mqtt/x"), "Linkquality");
  assert.equal(guessName(["batteryLevel"], "x"), "Battery level");
});

test("on and off words keep the device's own writing", () => {
  assert.deepEqual(guessOnOff("ON"), { on: "ON", off: "OFF" });
  assert.deepEqual(guessOnOff("off"), { on: "on", off: "off" });
  assert.deepEqual(guessOnOff("Open"), { on: "Open", off: "Closed" });
  assert.deepEqual(guessOnOff(true), { on: "true", off: "false" });
});

test("where to send a switch is guessed from common devices", () => {
  assert.equal(guessSendTo("stat/desk-plug/POWER", []), "cmnd/desk-plug/POWER");
  assert.equal(guessSendTo("zigbee2mqtt/lamp", ["state"]), "zigbee2mqtt/lamp/set/state");
  assert.equal(guessSendTo("home/pump/state", []), "home/pump/set");
  assert.equal(guessSendTo("home/pump", []), "home/pump/set");
});

test("online / offline messages are recognised, plain or in JSON", () => {
  assert.deepEqual(guessPresence("tele/x/LWT", "Online"), { path: [], online: "Online", offline: "Offline" });
  assert.deepEqual(guessPresence("zigbee2mqtt/x/availability", '{"state":"offline"}'), { path: ["state"], online: "online", offline: "offline" });
  assert.equal(guessPresence("tele/x/STATE", '{"Uptime":1}'), null);
});
