import assert from "node:assert/strict";
import test from "node:test";
import { hashKey, normalizePhoneChoices, phoneKindOfBell } from "./service.js";

test("every kind of message reaches the phone until the person switches it off", () => {
  assert.deepEqual(normalizePhoneChoices(undefined), { automations: true, problems: true, extensions: true });
  assert.deepEqual(normalizePhoneChoices({ extensions: false, other: false }), { automations: true, problems: true, extensions: false });
});

test("from the bell: extensions' messages and Nexternel's warnings and alarms, never plain information", () => {
  assert.equal(phoneKindOfBell("plugin:bin-collection", "info"), "extensions");
  assert.equal(phoneKindOfBell("system", "alert"), "problems");
  assert.equal(phoneKindOfBell("automations", "warning"), "problems");
  assert.equal(phoneKindOfBell("system", "info"), null);
});

test("a phone's key is kept only as a fingerprint", () => {
  assert.match(hashKey("nxp_abc"), /^[0-9a-f]{64}$/);
  assert.notEqual(hashKey("nxp_abc"), hashKey("nxp_abd"));
});
