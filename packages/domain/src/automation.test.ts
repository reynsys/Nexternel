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
  assert.equal(automationItemLabel("gone", items), "a removed device");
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
    "At 07:00, Monday to Friday: turn on Kitchen Lights Ceiling light, set Thermostat to 21 °C and send “Morning” to everyone. Turn off Kitchen Lights Ceiling light and put back Thermostat after 30 min."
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
  bad({ then: [] }, /Actions: add a device or a message/);
  bad({ when: { type: "reading", itemId: "", is: "above", value: 1, forMin: 1 } }, /Trigger: choose a reading/);
  bad({ when: { type: "reading", itemId: "sun", is: "above", value: "", forMin: 1 } }, /enter a number/);
  bad({ when: { type: "time", at: "25:00", days: [1] } }, /enter a time/);
  bad({ when: { type: "time", at: "07:00", days: [] } }, /at least one day/);
  bad({ when: { type: "time", at: "07:00", days: [1] } }, /choose a time/);
  bad({ after: { type: "back", value: 1600, forMin: 0 } }, /cannot be above the one in the Trigger/);
  bad({ then: [{ type: "switch", itemId: "car", on: true }, { type: "switch", itemId: "car", on: false }] }, /twice/);
});

test("with only a notification there is nothing to do afterwards", () => {
  assert.deepEqual(parseAutomation({ ...car, then: [{ type: "notify", text: "Hi" }] }).after, { type: "stay" });
});

test("a message: to whom, with a picture and a button", () => {
  const msg = {
    when: { type: "state", itemId: "door", is: true, forMin: 0 },
    then: [{ type: "notify", text: " Front  door open ", to: ["u1", "u1", "u2", ""], picture: "cam1", button: { type: "control", itemId: "gd", change: { position: 0 }, cover: "door" } }],
  };
  const d = parseAutomation(msg);
  assert.deepEqual(d.then[0], { type: "notify", text: "Front door open", to: ["u1", "u2"], picture: "cam1", button: { type: "control", itemId: "gd", change: { position: 0 }, cover: "door" } });
  // A message alone has nothing to undo afterwards.
  assert.deepEqual(d.after, { type: "stay" });
  const names = { people: [{ id: "u1", name: "Rey" }, { id: "u2", name: "Sam" }], cameras: [{ id: "cam1", name: "Driveway" }] };
  assert.equal(
    describeAutomation(d, items, names).then,
    "Send “Front door open” to Rey and Sam with a picture from Driveway and a button to close Garage door"
  );
  // Left out: everyone. Older automations (text only) still read the same way.
  assert.equal(describeAutomation(parseAutomation({ ...msg, then: [{ type: "notify", text: "Hi" }] }), items).then, "Send “Hi” to everyone");
  // A button may not open a door either.
  assert.throws(
    () => parseAutomation({ ...msg, then: [{ type: "notify", text: "x", button: { type: "control", itemId: "gd", change: { position: 100 }, cover: "door" } }] }),
    (e: unknown) => e instanceof AutomationError && /^Message button|door or gate/.test(e.message)
  );
});

test("a mistake names the box it is in, with the words for under it", () => {
  const where = (over: object) => {
    try {
      parseAutomation({ ...car, ...over });
    } catch (err) {
      assert.ok(err instanceof AutomationError);
      return [err.field, err.note, err.message];
    }
    return null;
  };
  assert.deepEqual(where({ then: [{ type: "notify", text: "Hi" }, { type: "switch", itemId: "", on: true }] }), ["then.1.item", "Choose a device.", "Actions: choose a device."]);
  assert.deepEqual(where({ then: [] }), ["then", "Add a device or a message.", "Actions: add a device or a message."]);
  assert.deepEqual(where({ onlyIf: [{ type: "time", from: "08:00", until: "08:00" }] }), ["onlyIf.0.until", "The two times are the same.", "Conditions: the two times are the same."]);
  assert.deepEqual(where({ then: [{ type: "notify", text: "Hi", button: { type: "switch", itemId: "" } }] }), ["then.0.button.item", "Choose a device.", "Message button: choose a device."]);
  assert.deepEqual(where({ after: { type: "after", min: 0 } }), ["after.min", "1 to 1440 minutes.", "Reset: 1 to 1440 minutes."]);
  assert.deepEqual(where({ then: [{ type: "switch", itemId: "car", on: true }, { type: "switch", itemId: "car", on: false }] })?.[0], "then.1.item");
});

test("Press to Start: several devices at once, in words; Reset only at a time", () => {
  const scene = { when: { type: "press" }, onlyIf: [], then: [{ type: "switch", itemId: "car", on: true }, { type: "control", itemId: "l", change: { on: true, brightness: 30 } }], after: { type: "after", min: 20 } };
  const w = describeAutomation(parseAutomation(scene), items);
  assert.equal(w.when, "Press to Start");
  assert.equal(w.sentence, "When its Button is pressed: turn on Car charger and turn on Living Room Lights Ceiling light at 30%. Turn off Car charger and Living Room Lights Ceiling light after 20 min.");
  assert.throws(() => parseAutomation({ ...scene, after: { type: "back", forMin: 5 } }), /choose a time/);
});

test("a remote's button, in words; Reset can be pressing it again", () => {
  const remote: AutomationItem[] = [...items, { id: "r", name: "Buttons", deviceName: "Hall remote", kind: "remote", unit: null }];
  const d = { when: { type: "remote", itemId: "r", press: "button_1_double" }, then: [{ type: "switch", itemId: "car", on: true }], after: { type: "back" } };
  const made = parseAutomation(d);
  assert.deepEqual(made.after, { type: "back", forMin: 0 });
  assert.equal(describeAutomation(made, remote).sentence, "When “Button 1 double” is pressed on Hall remote: turn on Car charger. Turn off Car charger when “Button 1 double” is pressed again.");
  assert.throws(() => parseAutomation({ ...d, when: { type: "remote", itemId: "r" } }), (e: unknown) => e instanceof AutomationError && e.field === "when.press");
});
