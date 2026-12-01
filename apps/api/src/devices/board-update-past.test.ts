import assert from "node:assert/strict";
import { test } from "node:test";
import { failurePast, versionAtLeast } from "./board-updates.js";

test("versions compare number by number", () => {
  assert.equal(versionAtLeast("2.7.10", "2.7.9"), true);
  assert.equal(versionAtLeast("2.7.5", "2.7.5"), true);
  assert.equal(versionAtLeast("2.7.4", "2.7.5"), false);
  assert.equal(versionAtLeast("2026.9.1", "2025.12.3"), true);
});

test("a failed update is past once the board runs the aimed-for version or newer, however it got there", () => {
  // Garden 01/12: "Could not install Zherodius 2.7.4 … still runs 2.7.3", then 2.7.5 put on as a file
  assert.equal(failurePast({ outcome: "failed", toVersion: "2.7.4" }, "2.7.5"), true);
  assert.equal(failurePast({ outcome: "failed", toVersion: "2.7.4" }, "2.7.4"), true);
  assert.equal(failurePast({ outcome: "failed", toVersion: "2.7.4" }, "2.7.3"), false);
  // not known what it aimed for, or what the board runs: still shown
  assert.equal(failurePast({ outcome: "failed", toVersion: null }, "2.7.5"), false);
  assert.equal(failurePast({ outcome: "failed", toVersion: "2.7.4" }, null), false);
  assert.equal(failurePast({ outcome: "done", toVersion: "2.7.4" }, "2.7.5"), false);
});
