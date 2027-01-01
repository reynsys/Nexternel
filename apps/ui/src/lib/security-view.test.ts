import assert from "node:assert/strict";
import test from "node:test";
import type { SecurityNow } from "@nexternel/domain";
import { minuteSecond, secondsLeft, securityLine, securityTitle, securityTone, sensorOrder } from "./security-view.ts";

const base: SecurityNow = { now: "2027-01-01T12:00:00.000Z", phase: "disarmed", mode: null, since: "2027-01-01T11:00:00.000Z", by: "Rey, phone", until: null, length: 30, cause: null, siren: false, silent: null, sensors: [], askCode: false };
const at = (iso: string) => iso.slice(11, 16);

test("a Security panel's words for each state", () => {
  const say = (p: Partial<SecurityNow>, left = 0) => {
    const n = { ...base, ...p };
    return [securityTone(n), securityTitle(n, left), securityLine(n, at)].join(" | ");
  };
  assert.equal(say({}), "off | Disarmed | Since 11:00 · Rey, phone");
  assert.equal(say({ since: null, by: null }), "off | Disarmed | ");
  assert.equal(say({ phase: "leaving", mode: "away" }, 32), "warn | Leaving 0:32 | Arm Away · Rey, phone");
  assert.equal(say({ phase: "armed", mode: "home" }), "on | Armed Home | Since 11:00 · Rey, phone");
  assert.equal(say({ phase: "armed", mode: "away", silent: "Garage door: no signal since 14:20" }), "warn | Armed Away | Garage door: no signal since 14:20");
  const cause = { text: "Back door opened", at: "2027-01-01T02:14:00.000Z" };
  assert.equal(say({ phase: "entering", mode: "away", cause }, 90), "warn | Coming in 1:30 | Back door opened · 02:14");
  assert.equal(say({ phase: "alarm", mode: "away", cause, siren: true }), "alarm | Alarm | Back door opened · 02:14 · siren on");
});

test("the seconds left follow the server's clock and stop at 0", () => {
  assert.equal(secondsLeft("2027-01-01T12:00:30.000Z", Date.parse("2027-01-01T12:00:00.500Z")), 30);
  assert.equal(secondsLeft("2027-01-01T12:00:30.000Z", Date.parse("2027-01-01T12:01:00.000Z")), 0);
  assert.equal(minuteSecond(5), "0:05");
});

test("open doors and silent sensors come first, unused ones last", () => {
  const s = (id: string, kind: string, active: boolean | null, used = true) => ({ id, name: id, kind, active, text: "", used });
  const order = sensorOrder({ ...base, sensors: [s("unused", "motion", true, false), s("closed", "door", false), s("motion", "motion", true), s("open", "door", true), s("silent", "door", null)] });
  assert.deepEqual(order.map((x) => x.id), ["open", "silent", "closed", "motion", "unused"]);
});
