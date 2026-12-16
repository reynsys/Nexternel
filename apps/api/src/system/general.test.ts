import test from "node:test";
import assert from "node:assert/strict";
import { isZone, readChoices } from "./general.js";

test("only real time zones and choices are kept", () => {
  assert.ok(isZone("Europe/London") && isZone("America/Argentina/Buenos_Aires"));
  assert.ok(!isZone("Mars/Base") && !isZone("../etc") && !isZone(5));
  assert.deepEqual(readChoices({ clock: "12", date: "x", weekStart: 0, timeZone: "Nope/Nope" }), { clock: "12", weekStart: 0 });
  assert.deepEqual(readChoices(null), {});
});
