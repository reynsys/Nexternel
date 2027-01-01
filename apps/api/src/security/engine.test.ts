import assert from "node:assert/strict";
import test from "node:test";
import { emptySecurity, type SecurityConfig } from "@nexternel/domain";
import type { Known } from "../automations/engine.js";
import { SecurityEngine, SILENT_MS, SIREN_ROUNDS, START_GRACE_MS, type KeptSecurity, type SecurityDeps } from "./engine.js";

const SEC = 1000;
const MIN = 60_000;
const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** A pretend home: front door and hall motion on the way in, back door and window without waiting, a siren and a light. */
function home(over: Partial<SecurityConfig> = {}) {
  const config: SecurityConfig = {
    ...emptySecurity(),
    sensors: [
      { itemId: "front", home: true, away: true, wait: true },
      { itemId: "back", home: true, away: true, wait: false },
      { itemId: "window", home: true, away: true, wait: false },
      { itemId: "hall", home: false, away: true, wait: true },
      { itemId: "radar", home: false, away: true, wait: false },
    ],
    siren: "siren",
    lights: ["light"],
    ...over,
  };
  const h = {
    now: new Date(2027, 0, 1, 12, 0).getTime(),
    values: new Map<string, boolean>([["front", false], ["back", false], ["window", false], ["hall", false], ["radar", false], ["siren", false], ["light", false]]),
    offline: new Set<string>(),
    /** Takes commands but never answers. */
    dead: new Set<string>(),
    sent: [] as string[],
    told: [] as string[],
    log: [] as string[],
    kept: null as KeptSecurity | null,
  };
  const deps: SecurityDeps = {
    now: () => h.now,
    wait: async () => {},
    known: (id): Known => (h.offline.has(id) || !h.values.has(id) ? { live: null, why: "offline" } : { live: { value: h.values.get(id), at: h.now, fresh: true }, why: null }),
    exists: (id) => h.values.has(id),
    label: (id) => id,
    happened: (id) => (["hall", "radar"].includes(id) ? `${id}: motion` : `${id} opened`),
    isOpen: (id) => `${id} is open`,
    kind: (id) => (["hall", "radar"].includes(id) ? "motion" : "door"),
    async turn(id, on) {
      h.sent.push(`${id} ${on ? "on" : "off"}`);
      if (h.dead.has(id) || h.offline.has(id)) throw new Error("No answer");
      h.values.set(id, on);
    },
    tell: (m) => h.told.push(`${m.level} ${m.title}`),
    log: (text, who) => h.log.push(who ? `${text} (${who})` : text),
    save: (s) => (h.kept = s),
    changed: () => {},
    time: (ms) => new Date(ms).toTimeString().slice(0, 5),
  };
  let engine = new SecurityEngine(deps, config);
  return {
    h,
    get e() {
      return engine;
    },
    async set(id: string, v: boolean) {
      h.values.set(id, v);
      engine.heard(id);
      await flush();
    },
    async pass(ms: number, step = SEC) {
      for (let t = 0; t < ms; t += step) {
        h.now += step;
        engine.tick();
        await flush();
      }
    },
    restart() {
      engine = new SecurityEngine(deps, config, h.kept);
    },
  };
}
const armedAway = async (over?: Partial<SecurityConfig>) => {
  const x = home(over);
  assert.deepEqual(x.e.arm("away", "Rey, phone"), []);
  await x.pass(46 * SEC);
  assert.equal(x.e.kept.phase, "armed");
  return x;
};

test("Arm Away: time to leave, then the back door sets off the alarm at once", async () => {
  const x = home();
  x.e.arm("away", "Rey, phone");
  assert.equal(x.e.kept.phase, "leaving");
  assert.equal(x.e.state, "disarmed");
  await x.set("hall", true);
  await x.set("front", true);
  await x.set("front", false);
  await x.set("hall", false);
  await x.pass(46 * SEC);
  assert.equal(x.e.state, "away");
  assert.deepEqual(x.h.sent, []);
  await x.set("back", true);
  assert.equal(x.e.state, "alarm");
  assert.deepEqual([...x.h.sent].sort(), ["light on", "siren on"]);
  assert.deepEqual(x.h.told, ["alert Alarm: back opened"]);
});

test("Arm Home: at once, and movement inside does not count", async () => {
  const x = home();
  x.e.arm("home", "Sam, phone");
  assert.equal(x.e.kept.phase, "armed");
  await x.set("hall", true);
  await x.set("radar", true);
  assert.equal(x.e.state, "home");
  await x.set("window", true);
  assert.equal(x.e.state, "alarm");
});

test("the way in: time to come in, disarmed in time: no alarm", async () => {
  const x = await armedAway();
  await x.set("front", true);
  assert.equal(x.e.kept.phase, "entering");
  await x.set("hall", true);
  await x.pass(20 * SEC);
  x.e.disarm("Rey, wall screen");
  await x.pass(MIN);
  assert.equal(x.e.state, "disarmed");
  assert.deepEqual(x.h.sent, []);
  assert.deepEqual(x.h.told, []);
  assert.equal(x.h.log.at(-1), "Disarmed (Rey, wall screen)");
});

test("the way in: not disarmed in time: alarm; another way in during that time: alarm at once", async () => {
  const x = await armedAway();
  await x.set("front", true);
  await x.pass(31 * SEC);
  assert.equal(x.e.state, "alarm");
  assert.equal(x.e.kept.cause?.text, "front opened");
  const y = await armedAway();
  await y.set("front", true);
  await y.set("back", true);
  assert.equal(y.e.state, "alarm");
});

test("something open: named, and armed without it on request; it does not count until Disarm", async () => {
  const x = home();
  x.h.values.set("window", true);
  x.h.values.set("front", true);
  assert.deepEqual(x.e.arm("away", "Rey"), [{ id: "window", text: "window is open" }], "the way out may be open while there is time to leave");
  assert.equal(x.e.kept.phase, "disarmed");
  assert.equal(x.e.arm("home", "Rey").length, 2, "without time to leave the front door counts too");
  assert.deepEqual(x.e.arm("away", "Rey", ["window"]), []);
  await x.set("front", false);
  await x.pass(46 * SEC);
  await x.set("window", false);
  await x.set("window", true);
  assert.equal(x.e.state, "away");
  assert.equal(x.e.used("window"), false);
  x.e.disarm("Rey");
  assert.equal(x.e.used("window"), true);
});

test("a new problem is not passed over by an older 'Arm without it'", () => {
  const x = home();
  x.h.values.set("window", true);
  x.h.values.set("back", true);
  assert.deepEqual(x.e.arm("home", "Rey", ["window"]), [{ id: "back", text: "back is open" }]);
});

test("the front door left open at 0:00: told, and it counts from when it is closed", async () => {
  const x = home();
  x.e.arm("away", "Rey");
  await x.set("front", true);
  await x.pass(46 * SEC);
  assert.equal(x.e.state, "away");
  assert.deepEqual(x.h.told, ["warning front is open"]);
  await x.set("front", false);
  await x.set("front", true);
  assert.equal(x.e.kept.phase, "entering");
});

test("the siren stops by itself, sounds again for a new sensor, and at most three times", async () => {
  const x = await armedAway();
  await x.set("back", true);
  await x.pass(3 * MIN + SEC);
  assert.equal(x.h.values.get("siren"), false);
  assert.equal(x.e.state, "alarm", "it stays an alarm until someone disarms");
  for (let i = 0; i < 6; i++) {
    await x.set("radar", false);
    await x.set("radar", true);
    await x.pass(3 * MIN + SEC);
  }
  assert.equal(x.h.sent.filter((s) => s === "siren on").length, SIREN_ROUNDS);
  assert.equal(x.h.told.filter((t) => t === "alert Alarm: radar: motion").length, 1, "told once per sensor");
  assert.equal(x.h.values.get("siren"), false);
});

test("Siren off: quiet, still an alarm. Disarm: siren off and the people told", async () => {
  const x = await armedAway();
  await x.set("back", true);
  x.e.sirenOffBy("Rey");
  await flush();
  assert.equal(x.h.values.get("siren"), false);
  assert.equal(x.e.state, "alarm");
  const y = await armedAway();
  await y.set("back", true);
  y.e.disarm("Rey, phone");
  await flush();
  assert.equal(y.h.values.get("siren"), false);
  assert.equal(y.h.told.at(-1), "warning Disarmed");
});

test("the siren does not answer when it should stop: tried every minute until it does", async () => {
  const x = await armedAway();
  await x.set("back", true);
  x.h.dead.add("siren");
  x.e.disarm("Rey");
  await flush();
  assert.ok(x.h.told.includes("warning siren did not go off"));
  await x.pass(2 * MIN);
  x.h.dead.delete("siren");
  await x.pass(MIN + SEC);
  assert.equal(x.h.values.get("siren"), false);
  assert.equal(x.e.kept.sirenOff, null);
  assert.equal(x.h.told.filter((t) => t.includes("did not go off")).length, 1);
});

test("the siren does not come on: people are told", async () => {
  const x = await armedAway();
  x.h.dead.add("siren");
  await x.set("back", true);
  assert.ok(x.h.told.includes("warning siren did not come on"));
});

test("a silent sensor while armed: told once after a while, and when it is back", async () => {
  const x = await armedAway();
  await x.pass(START_GRACE_MS);
  x.h.offline.add("back");
  await x.pass(SILENT_MS - 5 * SEC);
  assert.equal(x.e.silent(), null);
  await x.pass(10 * SEC);
  assert.deepEqual(x.h.told, ["warning back: no signal"]);
  assert.match(x.e.silent() ?? "", /^back: no signal since \d\d:\d\d$/);
  await x.pass(10 * MIN);
  assert.equal(x.h.told.length, 1);
  x.h.offline.delete("back");
  await x.pass(SEC);
  assert.equal(x.h.told.at(-1), "info back: signal back");
  assert.equal(x.e.state, "away");
});

test("several silent at once: one message. Disarmed: none", async () => {
  const x = await armedAway();
  await x.pass(START_GRACE_MS);
  for (const id of ["front", "back", "window"]) x.h.offline.add(id);
  await x.pass(SILENT_MS + 2 * SEC);
  assert.deepEqual(x.h.told, ["warning front, back, window: no signal"]);
  const y = home();
  y.h.offline.add("back");
  await y.pass(SILENT_MS * 3);
  assert.deepEqual(y.h.told, []);
});

test("closed before it went silent and open when it is back: alarm", async () => {
  const x = await armedAway();
  x.h.offline.add("back");
  x.h.values.set("back", true);
  await x.pass(MIN);
  assert.equal(x.e.state, "away");
  x.h.offline.delete("back");
  await x.pass(SEC);
  assert.equal(x.e.state, "alarm");
});

test("arming with a sensor or the siren offline: named", () => {
  const x = home();
  x.h.offline.add("window");
  x.h.offline.add("siren");
  assert.deepEqual(x.e.arm("home", "Rey").map((p) => p.text), ["window: no signal", "siren: no signal"]);
  assert.deepEqual(x.e.arm("home", "Rey", ["window", "siren"]), []);
});

test("a restart: still armed, an opening meanwhile is an alarm, a siren that was on is turned off in time", async () => {
  const x = await armedAway();
  x.restart();
  assert.equal(x.e.state, "away");
  x.h.values.set("back", true);
  await x.pass(SEC);
  assert.equal(x.e.state, "alarm");
  x.restart();
  x.h.now += 10 * MIN;
  await x.pass(2 * SEC);
  assert.equal(x.h.values.get("siren"), false);
  assert.equal(x.e.kept.siren, null);
});

test("Nexternel off while armed is told; not while disarmed", async () => {
  const x = await armedAway();
  x.e.wasAway(x.h.now - 30 * SEC);
  assert.deepEqual(x.h.told, []);
  x.e.wasAway(x.h.now - 20 * MIN);
  assert.deepEqual(x.h.told, ["warning Armed Away: Nexternel was off"]);
  const y = home();
  y.e.wasAway(y.h.now - 20 * MIN);
  assert.deepEqual(y.h.told, []);
});

test("the clock put back does not make the time to come in longer", async () => {
  const x = await armedAway();
  await x.set("front", true);
  x.h.now -= 60 * MIN;
  await x.pass(32 * SEC);
  assert.equal(x.e.state, "alarm");
});

test("no time to leave and to come in: at once", async () => {
  const x = home({ leaveSec: 0, enterSec: 0 });
  x.e.arm("away", "Rey");
  assert.equal(x.e.state, "away");
  await x.set("front", true);
  assert.equal(x.e.state, "alarm");
});

test("a removed device does not stand in the way", () => {
  const x = home();
  x.h.values.delete("window");
  x.h.values.delete("siren");
  assert.deepEqual(x.e.arm("home", "Rey"), []);
});
