import assert from "node:assert/strict";
import test from "node:test";
import type { Known } from "../automations/engine.js";
import { START_WAIT_MS, TimerEngine, type SwitchTimer, type TimerDeps } from "./engine.js";

const MIN = 60_000;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** A pretend home: devices that answer (or do not), and a clock the test moves. */
function home() {
  const h = {
    now: new Date(2026, 11, 15, 12, 0).getTime(),
    values: new Map<string, { value: unknown; at: number; fresh: boolean }>(),
    dead: new Set<string>(),
    offline: new Set<string>(),
    gone: new Set<string>(),
    /** Set: switching waits until the test lets it go on. */
    hold: null as Promise<void> | null,
    sent: [] as string[],
    log: [] as string[],
    bell: [] as string[],
    saved: new Map<string, SwitchTimer>(),
  };
  const deps: TimerDeps = {
    now: () => h.now,
    wait: async () => {},
    known(id): Known {
      const v = h.values.get(id);
      return v && !h.offline.has(id) ? { live: v, why: null } : { live: null, why: `${id} is offline` };
    },
    exists: (id) => !h.gone.has(id),
    async turn(id, on, who) {
      h.sent.push(`${id} ${on ? "on" : "off"} by ${who}`);
      if (h.hold) await h.hold;
      if (h.dead.has(id) || h.offline.has(id)) throw new Error(`No answer from ${id}`);
      h.now += 1;
      h.values.set(id, { value: on, at: h.now, fresh: true });
      engine.heard(id);
    },
    save: (t) => h.saved.set(t.itemId, structuredClone(t)),
    forget: (id) => h.saved.delete(id),
    changed: () => {},
    log: (id, text, who) => h.log.push(`${id}: ${text} (${who})`),
    warn: (id, title, body) => h.bell.push(`${id} ${title}: ${body}`),
  };
  let engine = new TimerEngine(deps);
  return {
    h,
    get engine() {
      return engine;
    },
    async report(id: string, value: unknown) {
      h.now += 1;
      h.values.set(id, { value, at: h.now, fresh: true });
      engine.heard(id);
      await flush();
    },
    async pass(ms: number) {
      for (let t = 0; t < ms; t += 1000) {
        h.now += 1000;
        engine.tick();
        await flush();
      }
    },
    /** Nexternel stops, and starts again `ms` later from what the database kept. */
    async restart(ms: number) {
      h.now += ms;
      engine = new TimerEngine(deps, [...h.saved.values()].map((t) => structuredClone(t)));
      engine.tick();
      await flush();
    },
  };
}

test("turns on, and off after its time", async () => {
  const t = home();
  await t.report("lamp", false);
  await t.engine.set("lamp", 20, "rey");
  assert.deepEqual(t.h.sent, ["lamp on by rey"]);
  assert.deepEqual(t.h.log, ["lamp: timer 20 min, until 12:20 (rey)"]);
  await t.pass(19 * MIN);
  assert.equal(t.engine.list().length, 1);
  await t.pass(MIN + 1000);
  assert.deepEqual(t.h.sent, ["lamp on by rey", "lamp off by Timer"]);
  assert.deepEqual(t.engine.list(), []);
  assert.equal(t.h.saved.size, 0);
});

test("already on: nothing is switched on; a new time replaces the one before", async () => {
  const t = home();
  await t.report("lamp", { on: true, brightness: 40 });
  await t.engine.set("lamp", 5, "rey");
  await t.pass(4 * MIN);
  await t.engine.set("lamp", 30, "rey");
  await t.pass(29 * MIN);
  assert.deepEqual(t.h.sent, []);
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["lamp off by Timer"]);
});

test("stay on: the timer goes, the item stays as it is", async () => {
  const t = home();
  await t.report("lamp", true);
  await t.engine.set("lamp", 5, "rey");
  assert.equal(t.engine.cancel("lamp", "rey"), true);
  assert.equal(t.engine.cancel("lamp", "rey"), false);
  await t.pass(10 * MIN);
  assert.deepEqual(t.h.sent, []);
});

test("turned off by someone: the timer ends, and turning on again has no timer", async () => {
  const t = home();
  await t.engine.set("lamp", 5, "rey");
  await t.report("lamp", false);
  assert.deepEqual(t.engine.list(), []);
  await t.report("lamp", true);
  await t.pass(10 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on by rey"]);
});

test("does not come on: no timer, and the person is told; a timer that was running goes on", async () => {
  const t = home();
  t.h.dead.add("lamp");
  await t.report("lamp", false);
  await assert.rejects(t.engine.set("lamp", 5, "rey"), /No answer from lamp/);
  assert.deepEqual(t.engine.list(), []);
  assert.equal(t.h.saved.size, 0);

  await t.report("fan", true);
  await t.engine.set("fan", 60, "rey");
  const until = t.engine.until("fan");
  t.h.offline.add("fan");
  await assert.rejects(t.engine.set("fan", 5, "rey"));
  assert.equal(t.engine.until("fan"), until);
});

test("two times chosen while it is still turning on: the last one counts", async () => {
  const t = home();
  await t.report("lamp", false);
  let go = () => {};
  t.h.hold = new Promise((r) => (go = r));
  const a = t.engine.set("lamp", 5, "rey");
  const b = t.engine.set("lamp", 60, "rey");
  go();
  await Promise.all([a, b]);
  t.h.hold = null;
  await t.pass(6 * MIN);
  assert.equal(t.engine.list().length, 1);
  assert.equal(t.h.sent.some((s) => s.includes("off")), false);
});

test("does not go off: says so once, tries every minute, and goes off when the device is back", async () => {
  const t = home();
  await t.engine.set("pump", 5, "rey");
  t.h.offline.add("pump");
  await t.pass(5 * MIN + 1000);
  assert.deepEqual(t.h.bell, ["pump still on after its timer: No answer from pump. Tried 3 times. Trying again every minute."]);
  assert.equal(t.engine.list()[0]!.problem, "No answer from pump");
  await t.pass(10 * MIN);
  assert.equal(t.h.bell.length, 1);
  t.h.offline.delete("pump");
  await t.pass(MIN);
  assert.equal(t.h.values.get("pump")!.value, false);
  assert.deepEqual(t.engine.list(), []);
});

test("gives up after a day, and says so", async () => {
  const t = home();
  await t.engine.set("pump", 1, "rey");
  t.h.offline.add("pump");
  await t.pass(24 * 60 * MIN + 5 * MIN);
  assert.equal(t.h.bell.length, 2);
  assert.match(t.h.bell[1]!, /not turned off by its timer/);
  assert.deepEqual(t.engine.list(), []);
});

test("a restart does not forget it; its time passed meanwhile: off at the start", async () => {
  const t = home();
  await t.engine.set("lamp", 20, "rey");
  await t.restart(5 * MIN);
  await t.pass(14 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on by rey"]);
  await t.restart(10 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on by rey", "lamp off by Timer"]);
});

test("after a start a device gets time to connect before it counts as not answering", async () => {
  const t = home();
  await t.engine.set("lamp", 5, "rey");
  t.h.offline.add("lamp");
  await t.restart(10 * MIN);
  await t.pass(MIN);
  assert.deepEqual(t.h.bell, []);
  t.h.offline.delete("lamp");
  await t.pass(2000);
  assert.equal(t.h.sent.at(-1), "lamp off by Timer");

  await t.engine.set("lamp", 5, "rey");
  t.h.offline.add("lamp");
  await t.restart(10 * MIN);
  await t.pass(START_WAIT_MS + 1000);
  assert.equal(t.h.bell.length, 1);
});

test("stopped while it was turning on: the time still counts", async () => {
  const t = home();
  await t.report("lamp", false);
  t.h.hold = new Promise(() => {});
  void t.engine.set("lamp", 5, "rey");
  await flush();
  t.h.hold = null;
  await t.restart(1000);
  await t.report("lamp", true);
  await t.pass(6 * MIN);
  assert.equal(t.h.sent.at(-1), "lamp off by Timer");
});

test("a new time chosen while it is being turned off", async () => {
  const t = home();
  await t.engine.set("lamp", 1, "rey");
  let go = () => {};
  t.h.hold = new Promise((r) => (go = r));
  await t.pass(MIN + 1000);
  await t.engine.set("lamp", 30, "rey");
  go();
  t.h.hold = null;
  await flush();
  // It went off after the new time was chosen: no timer is left on an item that is off.
  assert.equal(t.h.values.get("lamp")!.value, false);
  assert.deepEqual(t.engine.list(), []);
});

test("an item removed from Nexternel loses its timer", async () => {
  const t = home();
  await t.engine.set("lamp", 5, "rey");
  t.h.gone.add("lamp");
  await t.pass(1000);
  assert.deepEqual(t.engine.list(), []);
});

test("a clock put right moves a timer set with the wrong clock", async () => {
  const t = home();
  await t.engine.set("lamp", 20, "rey");
  t.engine.tick();
  t.h.now += 3 * 3_600_000;
  t.engine.tick();
  await flush();
  assert.deepEqual(t.h.sent, ["lamp on by rey"]);
  await t.pass(21 * MIN);
  assert.equal(t.h.sent.at(-1), "lamp off by Timer");
});
