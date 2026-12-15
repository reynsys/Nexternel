import assert from "node:assert/strict";
import test from "node:test";
import { itemCanHaveTimer, readPanelTimerButton } from "./panel-timer-button.ts";

test("a panel has Timer buttons only when ticked", () => {
  assert.equal(readPanelTimerButton(undefined), false);
  assert.equal(readPanelTimerButton({ appearance: { switchStyle: "gears" } }), false);
  assert.equal(readPanelTimerButton({ appearance: { timerButton: true } }), true);
});

test("switches, lights and fans have a timer; Press to Start automations and blinds do not", () => {
  assert.equal(itemCanHaveTimer({ kind: "switch", hasCommand: true, sourceType: "relay" }), true);
  assert.equal(itemCanHaveTimer({ kind: "light", hasCommand: true, sourceType: "control" }), true);
  assert.equal(itemCanHaveTimer({ kind: "switch", hasCommand: true, sourceType: "automation" }), false);
  assert.equal(itemCanHaveTimer({ kind: "cover", hasCommand: true, sourceType: "control" }), false);
  assert.equal(itemCanHaveTimer(undefined), false);
});
