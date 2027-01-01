import assert from "node:assert/strict";
import test from "node:test";
import { calculatedUsing, itemsUsedIn } from "./calculated-using";

const calc = (name: string, ...sources: string[]) => ({ name, calculated: { op: "average" as const, whenMissing: "others" as const, sources, broken: false } });

test("the Remove window names the calculated readings made from what goes", () => {
  const devices = [calc("Indoor temperature", "a", "b"), calc("Upstairs", "b"), { name: "Plug", calculated: null }];
  assert.equal(calculatedUsing(devices, ["a", null]), "Used in the calculated reading Indoor temperature.");
  assert.equal(calculatedUsing(devices, ["b"]), "Used in the calculated readings Indoor temperature and Upstairs.");
  assert.equal(calculatedUsing(devices, ["c"]), null);
  assert.equal(calculatedUsing(devices, [null]), null);
});

test("the Remove window names the calculated readings and the automations", () => {
  const devices = [calc("Plugs", "a")];
  assert.equal(itemsUsedIn(devices, ["a"], ["Porch light", "Night"]), "Used in the calculated reading Plugs. Used in the automations Porch light and Night.");
  assert.equal(itemsUsedIn(devices, ["b"], ["Porch light"]), "Used in the automation Porch light.");
  assert.equal(itemsUsedIn(devices, ["b"], []), null);
  assert.equal(itemsUsedIn(devices, ["b"], ["Porch light"], true), "Used in the automation Porch light. Used in Security.");
});
