import assert from "node:assert/strict";
import test from "node:test";
import { AutomationError, automationItemLabel, describeAutomation, parseAutomation, undoOf, type AutomationItem } from "./automation.ts";

const items: AutomationItem[] = [
  { id: "sun", name: "Power", deviceName: "Solar Panels", kind: "power", unit: "W" },
  { id: "house", name: "Power", deviceName: "House Power", kind: "power", unit: "W" },
  { id: "car", name: "Car charger", deviceName: "Garage", kind: "switch", unit: null },
  { id: "k", name: "Ceiling light", deviceName: "Kitchen Lights", kind: "switch", unit: null },
  { id: "l", name: "Ceiling light", deviceName: "Living Room Lights", kind: "light", unit: null },
  { id: "door", name: "Front door", deviceName: "Hallway", kind: "door", unit: null },
  { id: "move", name: "Motion", deviceName: "Hallway", kind: "motion", unit: null },
  { id: "heat", name: "Thermostat", deviceName: "Heating", kind: "thermostat", unit: null },
  { id: "gd", name: "Garage door", deviceName: "Garage", kind: "cover", unit: null },
];
const car = {
  when: { type: "reading", itemId: "sun", is: "above", value: 1500, forMin: 10 },
  onlyIf: [{ type: "time", from: "08:00", until: "18:00" }],
  then: [{ type: "switch", itemId: "car", on: true }],
  after: { type: "back", value: 1000, forMin: 10 },
};

test("the sentence says exactly what will happen", () => {
  const w = describeAutomation(parseAutomation(car), items);
  assert.equal(
    w.sentence,
    "When Solar Panels Power is above 1500 W for 10 min, only if it is between 08:00 and 18:00: turn on Car charger. Turn off Car charger when Solar Panels Power is below 1000 W for 10 min."
  );
  assert.equal(w.onlyIf, "Between 08:00 and 18:00");
});

test("a name used twice is told apart by its device", () => {
  assert.equal(automationItemLabel("k", items), "Kitchen Lights Ceiling light");
  assert.equal(automationItemLabel("car", items), "Car charger");
  assert.equal(automationItemLabel("gone", items), "a removed item");
});

test("days, motion and several items in words", () => {
  const w = describeAutomation(
    parseAutomation({
      when: { type: "time", at: "07:00", days: [1, 2, 3, 4, 5] },
      then: [{ type: "switch", itemId: "k", on: true }, { type: "control", itemId: "heat", change: { target: 21 } }, { type: "notify", text: "Morning" }],
      after: { type: "after", min: 30 },
    }),
    items
  );
  assert.equal(
    w.sentence,
    "At 07:00, Monday to Friday: turn on Kitchen Lights Ceiling light, set Thermostat to 21 °C and send the notification “Morning”. Turn off Kitchen Lights Ceiling light and put back Thermostat after 30 min."
  );
  const m = describeAutomation(
    parseAutomation({ when: { type: "state", itemId: "move", is: true, forMin: 0 }, then: [{ type: "switch", itemId: "k", on: true }], after: { type: "back", forMin: 5 } }),
    items
  );
  assert.equal(m.after, "Turn off Kitchen Lights Ceiling light when Hallway Motion detects no motion for 5 min");
});

test("a door or gate is closed, never opened; blinds are opened only when the owner says they are blinds", () => {
  const open = (cover?: string, position = 100) => () =>
    parseAutomation({ when: { type: "time", at: "07:00", days: [1] }, then: [{ type: "control", itemId: "gd", change: { position }, cover }] });
  assert.throws(open(), AutomationError);
  assert.throws(open("door"), AutomationError);
  assert.throws(open("door", 10), AutomationError);
  assert.doesNotThrow(open("blinds"));
  assert.doesNotThrow(open("door", 0));
  // Afterwards never opens a cover that was closed.
  assert.equal(undoOf({ type: "control", itemId: "gd", change: { position: 0 } }), null);
});

test("what makes no sense is refused in plain words", () => {
  const bad = (over: object, message: RegExp) => assert.throws(() => parseAutomation({ ...car, ...over }), message);
  bad({ then: [] }, /add an item or a notification/);
  bad({ when: { type: "reading", itemId: "", is: "above", value: 1, forMin: 1 } }, /choose an item/);
  bad({ when: { type: "reading", itemId: "sun", is: "above", value: "", forMin: 1 } }, /enter a number/);
  bad({ when: { type: "time", at: "25:00", days: [1] } }, /enter a time/);
  bad({ when: { type: "time", at: "07:00", days: [] } }, /at least one day/);
  bad({ when: { type: "time", at: "07:00", days: [1] } }, /choose a time/);
  bad({ after: { type: "back", value: 1600, forMin: 0 } }, /cannot be above 1500/);
  bad({ then: [{ type: "switch", itemId: "car", on: true }, { type: "switch", itemId: "car", on: false }] }, /twice/);
});

test("with only a notification there is nothing to do afterwards", () => {
  assert.deepEqual(parseAutomation({ ...car, then: [{ type: "notify", text: "Hi" }] }).after, { type: "stay" });
});
