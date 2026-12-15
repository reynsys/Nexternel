import assert from "node:assert/strict";
import test from "node:test";
import { calculatedUsing } from "./calculated-using";

const calc = (name: string, ...sources: string[]) => ({ name, calculated: { op: "average" as const, whenMissing: "others" as const, sources, broken: false } });

test("the Remove window names the calculated readings made from what goes", () => {
  const devices = [calc("Indoor temperature", "a", "b"), calc("Upstairs", "b"), { name: "Plug", calculated: null }];
  assert.equal(calculatedUsing(devices, ["a", null]), "Used in the calculated reading Indoor temperature.");
  assert.equal(calculatedUsing(devices, ["b"]), "Used in the calculated readings Indoor temperature and Upstairs.");
  assert.equal(calculatedUsing(devices, ["c"]), null);
  assert.equal(calculatedUsing(devices, [null]), null);
});
