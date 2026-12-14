import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { LOGINS_MARKER, loginNameFrom, mosquittoPasswordLine, withDeviceLogins } from "./logins.js";

test("the password line is Mosquitto's own form and checks out", () => {
  const line = mosquittoPasswordLine("desk-plug", "secret-1");
  const [name, hashed] = line.split(":");
  assert.equal(name, "desk-plug");
  const [, seven, iterations, salt, hash] = hashed!.split("$");
  assert.equal(seven, "7");
  const again = crypto.pbkdf2Sync("secret-1", Buffer.from(salt!, "base64"), Number(iterations), 64, "sha512");
  assert.equal(again.toString("base64"), hash);
});

test("device logins go below the marker; every other line stays as it was", () => {
  const own = "nexternel:$7$1000$a$b\ndamn_nexternel:$7$1000$c$d\n";
  const once = withDeviceLogins(own, ["desk-plug:x"]);
  assert.equal(once, `${own}${LOGINS_MARKER}\ndesk-plug:x\n`);
  // Written again with other devices: the old device lines are replaced, nothing else moves.
  const twice = withDeviceLogins(once, ["garden:y", "desk-plug:x"]);
  assert.equal(twice, `${own}${LOGINS_MARKER}\ngarden:y\ndesk-plug:x\n`);
  // The last device removed: the marker goes too.
  assert.equal(withDeviceLogins(twice, []), own);
});

test("login names come from the device's name", () => {
  assert.equal(loginNameFrom("Desk plug"), "desk-plug");
  assert.equal(loginNameFrom("  Café Lamp #2 "), "cafe-lamp-2");
  assert.equal(loginNameFrom("!!!"), "device");
});
