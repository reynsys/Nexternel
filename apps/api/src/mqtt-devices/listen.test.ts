import assert from "node:assert/strict";
import test from "node:test";
import { loginOfNotice } from "./listen.js";

test("the login a device used is read from the message service's notice", () => {
  assert.equal(
    loginOfNotice("New client connected from 192.0.2.50:5123 as DVES_1A2B3C (p2, c1, k30, u'desk-plug')."),
    "desk-plug"
  );
  assert.equal(loginOfNotice("1797253769: New client connected from ::1:50666 as auto-CA7F (p4, c1, k60, u'main')."), "main");
  assert.equal(loginOfNotice("Client DVES_1A2B3C disconnected."), null);
});
