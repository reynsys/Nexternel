import test from "node:test";
import assert from "node:assert/strict";
import { readLook } from "./backup.js";

test("a name, icon and colour are kept as far as each is right", () => {
  assert.deepEqual(readLook({ name: "  Big   TV ", icon: "tv", colour: "#FF8800" }), { name: "Big TV", icon: "tv", colour: "#ff8800" });
  assert.deepEqual(readLook({ name: "x".repeat(60), icon: "<b>", colour: "red" }), { name: "x".repeat(40) });
});

test("automatic is nothing kept", () => {
  assert.equal(readLook({ name: " ", icon: "auto", colour: "" }), null);
  assert.equal(readLook(null), null);
});
