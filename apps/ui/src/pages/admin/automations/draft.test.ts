import assert from "node:assert/strict";
import test from "node:test";
import type { AutomationDefinition } from "@nexternel/domain";
import type { Capability } from "../../../api";
import { actionsFor, fromAutomation, newAction, newDraft, toDefinition, undoWord } from "./draft";

const cap = (id: string, kind: string, features: object | null = null) => ({ id, kind, name: id, deviceName: "D", unit: null, hasCommand: true, features, state: null }) as unknown as Capability;
const caps = new Map([cap("sun", "power"), cap("car", "switch"), cap("door", "door"), cap("lamp", "light", { brightness: true }), cap("heat", "thermostat", { presets: ["Eco"] }), cap("blind", "cover")].map((c) => [c.id, c]));

test("an automation opened for editing and saved unchanged stays exactly the same", () => {
  const all: AutomationDefinition[] = [
    { when: { type: "reading", itemId: "sun", is: "above", value: 1500, forMin: 10 }, onlyIf: [{ type: "time", from: "08:00", until: "18:00" }, { type: "state", itemId: "car", is: false }, { type: "state", itemId: "door", is: true }, { type: "reading", itemId: "sun", is: "below", value: 3 }], then: [{ type: "switch", itemId: "car", on: true }], after: { type: "back", value: 1000, forMin: 10 } },
    { when: { type: "state", itemId: "door", is: true, forMin: 0 }, onlyIf: [], then: [{ type: "notify", text: "Open" }, { type: "control", itemId: "lamp", change: { on: true, brightness: 40 } }], after: { type: "back", forMin: 5 } },
    { when: { type: "switch", itemId: "lamp", is: false, forMin: 2 }, onlyIf: [], then: [{ type: "control", itemId: "heat", change: { target: 18.5 } }], after: { type: "after", min: 30 } },
    { when: { type: "sun", event: "sunrise", days: [1, 2] }, onlyIf: [], then: [{ type: "control", itemId: "blind", change: { position: 100 }, cover: "blinds" }, { type: "control", itemId: "heat", change: { preset: "Eco" } }], after: { type: "at", at: "23:00" } },
    { when: { type: "time", at: "07:00", days: [0] }, onlyIf: [], then: [{ type: "control", itemId: "blind", change: { position: 0 }, cover: "door" }], after: { type: "stay" } },
    // Messages: to people, with a picture, with a button (switch, light at a brightness, a gate closed).
    { when: { type: "state", itemId: "door", is: true, forMin: 0 }, onlyIf: [], then: [{ type: "notify", text: "Door open", to: ["u1", "u2"], picture: "cam", button: { type: "switch", itemId: "car", on: false } }], after: { type: "stay" } },
    { when: { type: "state", itemId: "door", is: true, forMin: 0 }, onlyIf: [], then: [{ type: "notify", text: "Dark", button: { type: "control", itemId: "lamp", change: { on: true, brightness: 30 } } }, { type: "switch", itemId: "car", on: true }], after: { type: "after", min: 5 } },
    { when: { type: "state", itemId: "door", is: true, forMin: 0 }, onlyIf: [], then: [{ type: "notify", text: "Gate", button: { type: "control", itemId: "blind", change: { position: 0 }, cover: "door" } }], after: { type: "stay" } },
  ];
  for (const definition of all) assert.deepEqual(toDefinition(fromAutomation({ id: "1", name: "n", definition }, caps), caps), definition);
});

test("a cover can be opened only once the owner says it is blinds", () => {
  const blind = caps.get("blind");
  assert.deepEqual(actionsFor(blind, "").map((a) => a.id), ["close"]);
  assert.deepEqual(actionsFor(blind, "door").map((a) => a.id), ["close"]);
  assert.deepEqual(actionsFor(blind, "blinds").map((a) => a.id), ["open", "position", "close"]);
});

test("Afterwards is offered only when there is something to undo, in the right word", () => {
  const d = newDraft();
  assert.equal(undoWord(d, caps), null);
  d.then = [{ ...newAction(), itemId: "car", do: "on" }];
  assert.equal(undoWord(d, caps), "Turn off");
  d.then = [{ ...newAction(), itemId: "blind", do: "close", cover: "door" }];
  assert.equal(undoWord(d, caps), null);
  d.then = [{ ...newAction(), itemId: "heat", do: "target", value: "20" }];
  assert.equal(undoWord(d, caps), "Put back");
});

test("an empty box is named, never taken as 0", () => {
  const d = newDraft();
  d.when.itemId = "sun";
  d.then = [{ ...newAction(), itemId: "car", do: "on" }];
  assert.throws(() => toDefinition(d, caps), /When, value: enter a number/);
});
