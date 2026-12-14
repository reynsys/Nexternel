import assert from "node:assert/strict";
import test from "node:test";
import { cleanPresence, presenceWord } from "./presence.js";

test("a device's own online and offline words are understood, in any case", () => {
  const p = { topic: "tele/desk-plug/LWT", online: "Online", offline: "Offline" };
  assert.equal(presenceWord(p, "Online"), "online");
  assert.equal(presenceWord(p, "OFFLINE"), "offline");
  assert.equal(presenceWord(p, "something else"), null);
});

test("an online message in JSON is read by its path", () => {
  const p = { topic: "zigbee2mqtt/hall/availability", path: ["state"], online: "online", offline: "offline" };
  assert.equal(presenceWord(p, '{"state":"offline"}'), "offline");
  assert.equal(presenceWord(p, "offline"), null, "not JSON: the path is not there");
});

test("an incomplete or wildcard setting is not kept", () => {
  assert.equal(cleanPresence({ topic: "a/b", online: "1" }), null);
  assert.equal(cleanPresence({ topic: "a/#", online: "1", offline: "0" }), null);
  assert.deepEqual(cleanPresence({ topic: " a/b ", online: "1", offline: "0", path: [] }), { topic: "a/b", online: "1", offline: "0" });
});
