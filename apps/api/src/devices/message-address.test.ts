import assert from "node:assert/strict";
import test from "node:test";
import { messageAddressAfter } from "./message-address.js";

const board = { connection: "mqtt", firmwareType: "esphome", address: "nexternel/garden" };
const byHand = { connection: "mqtt", firmwareType: "mqtt", address: null };

test("a board keeps its address, and can be given another", () => {
  assert.equal(messageAddressAfter(board, undefined), "nexternel/garden");
  assert.equal(messageAddressAfter(board, " nexternel/shed/ "), "nexternel/shed");
});

test("a board cannot lose its address", () => {
  assert.throws(() => messageAddressAfter(board, " "), /required/);
  assert.throws(() => messageAddressAfter({ ...board, address: null }, undefined), /required/);
});

test("a device added by hand has none, and its settings can be saved", () => {
  assert.equal(messageAddressAfter(byHand, undefined), null);
  assert.throws(() => messageAddressAfter(byHand, "nexternel/plug"), /no message address/);
});

test("a device not reached over MQTT has none", () => {
  assert.equal(messageAddressAfter({ connection: "matter", firmwareType: "matter", address: null }, undefined), null);
  assert.throws(() => messageAddressAfter({ connection: "matter", firmwareType: "matter", address: null }, "x"), /no message address/);
});
