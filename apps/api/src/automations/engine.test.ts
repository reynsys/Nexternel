import assert from "node:assert/strict";
import test from "node:test";
import { parseAutomation, type AutomationAction, type SecurityState } from "@nexternel/domain";
import { AutomationEngine, emptyState, LOOP_RUNS, LOST_READING_MS, type AutomationState, type EngineDeps, type Known } from "./engine.js";
import { sunTimes } from "./sun.js";

const MIN = 60_000;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const at = (h: number, m = 0, day = 10) => new Date(2026, 11, day, h, m).getTime();

/** A pretend home: values, devices that answer (or do not), and a clock the test moves. */
function home(start = at(12)) {
  const h = {
    now: start,
    values: new Map<string, { value: unknown; at: number; fresh: boolean }>(),
    dead: new Set<string>(),
    offline: new Set<string>(),
    sent: [] as string[],
    log: [] as string[],
    bell: [] as string[],
    saved: new Map<string, AutomationState>(),
    disabled: [] as string[],
    who: null as string | null,
    timers: new Map<string, number>(),
    place: true,
    security: "disarmed" as SecurityState,
  };
  const key = (a: AutomationAction) => (a.type === "switch" ? `${a.itemId} ${a.on ? "on" : "off"}` : a.type === "control" ? `${a.itemId} ${JSON.stringify(a.change)}` : "");
  const deps: EngineDeps = {
    now: () => h.now,
    wait: async () => {},
    known(id): Known {
      const v = h.values.get(id);
      return v && !h.offline.has(id) ? { live: v, why: null } : { live: null, why: `${id} is offline` };
    },
    exists: (id) => id !== "gone",
    label: (id) => id,
    stateText: (_id, is) => (is ? "is on" : "is off"),
    switchedBy: () => h.who,
    timerUntil: (id) => h.timers.get(id) ?? null,
    async act(a) {
      h.sent.push(key(a));
      if (h.dead.has(a.itemId)) throw new Error("no answer");
      h.values.set(a.itemId, { value: a.type === "switch" ? a.on : { ...((h.values.get(a.itemId)?.value as object) ?? {}), ...a.change }, at: h.now, fresh: true });
      engine.heard(a.itemId); // the device reports its new position
    },
    notify: (_l, from, title, body) => h.bell.push(`${from}: ${title}${body ? ` (${body})` : ""}`),
    message: (m, from) => h.bell.push(`${from}: ${m.text}`),
    log: (a, r, text, detail) => h.log.push(`${a.name} ${r}: ${text}. ${detail}`),
    save: (id, s) => h.saved.set(id, structuredClone(s)),
    disable: (id) => h.disabled.push(id),
    changed: () => {},
    sun: () => ({ sunrise: at(8), sunset: at(15, 53) }),
    hasPlace: () => h.place,
    security: () => h.security,
  };
  let engine = new AutomationEngine(deps);
  let rows: { id: string; name: string; enabled: boolean; definition: ReturnType<typeof parseAutomation>; changedAt: number }[] = [];
  return {
    h,
    get engine() {
      return engine;
    },
    add(id: string, def: object, over: object = {}) {
      rows = [...rows.filter((r) => r.id !== id), { id, name: id, enabled: true, definition: parseAutomation({ onlyIf: [], after: { type: "stay" }, ...def }), changedAt: h.now, ...over }];
      engine.configure(rows, new Map());
    },
    remove(id: string) {
      rows = rows.filter((r) => r.id !== id);
      engine.configure(rows, new Map());
    },
    async set(id: string, value: unknown) {
      h.values.set(id, { value, at: h.now, fresh: true });
      engine.heard(id);
      await flush();
    },
    async pass(ms: number, step = 1000) {
      for (let t = 0; t < ms; t += step) {
        h.now += step;
        engine.tick();
        await flush();
      }
    },
    /** Nexternel stops, and starts again `ms` later from what the database kept. */
    async restart(ms: number) {
      const alive = h.now;
      h.now += ms;
      engine = new AutomationEngine(deps, alive);
      engine.configure(rows, new Map([...h.saved].map(([k, v]) => [k, structuredClone(v)])));
      engine.tick();
      await flush();
    },
  };
}
const solar = {
  when: { type: "reading", itemId: "solar", is: "above", value: 1500, forMin: 10 },
  then: [{ type: "switch", itemId: "car", on: true }],
  after: { type: "back", value: 1000, forMin: 10 },
};
const lampAt = (after: object = { type: "stay" }) => ({ when: { type: "time", at: "13:00", days: [0, 1, 2, 3, 4, 5, 6] }, then: [{ type: "switch", itemId: "lamp", on: true }], after });

test("a reading above a limit for 10 minutes turns on, and back below the other limit turns off", async () => {
  const t = home();
  await t.set("car", false);
  t.add("a", solar);
  await t.set("solar", 1600);
  await t.pass(9 * MIN);
  assert.deepEqual(t.h.sent, []);
  await t.set("solar", 1400); // a dip starts the 10 minutes again
  await t.set("solar", 1600);
  await t.pass(9 * MIN);
  assert.deepEqual(t.h.sent, []);
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["car on"]);
  assert.equal(t.engine.status("a")!.kind, "running");
  await t.set("solar", 1200); // between the limits: stays on
  await t.pass(30 * MIN);
  assert.deepEqual(t.h.sent, ["car on"]);
  await t.set("solar", 900);
  await t.pass(11 * MIN);
  assert.deepEqual(t.h.sent, ["car on", "car off"]);
  assert.equal(t.engine.status("a")!.kind, "ok");
});

test("only if: waits while the check is not so, and runs the moment it is", async () => {
  const t = home(at(7));
  await t.set("car", false);
  t.add("a", { ...solar, onlyIf: [{ type: "time", from: "08:00", until: "18:00" }] });
  await t.set("solar", 1600);
  await t.pass(50 * MIN);
  assert.deepEqual(t.h.sent, []);
  assert.deepEqual([t.engine.status("a")!.kind, t.engine.status("a")!.text], ["waiting", "Not between 08:00 and 18:00"]);
  await t.pass(11 * MIN);
  assert.deepEqual(t.h.sent, ["car on"]);
});

test("between 22:00 and 07:00 goes over midnight", async () => {
  for (const [h, runs] of [[23, 1], [3, 1], [12, 0]] as const) {
    const t = home(at(h));
    await t.set("move", false);
    t.add("a", { when: { type: "state", itemId: "move", is: true, forMin: 0 }, onlyIf: [{ type: "time", from: "22:00", until: "07:00" }], then: [{ type: "switch", itemId: "hall", on: true }] });
    await t.set("move", true);
    assert.equal(t.h.sent.length, runs, `at ${h}`);
  }
});

test("motion again while the light is on: the 5 minutes without motion start again, nothing is sent twice", async () => {
  const t = home();
  await t.set("move", false);
  await t.set("hall", false);
  t.add("a", { when: { type: "state", itemId: "move", is: true, forMin: 0 }, then: [{ type: "switch", itemId: "hall", on: true }], after: { type: "back", forMin: 5 } });
  await t.set("move", true);
  await t.set("move", false);
  await t.pass(4 * MIN);
  await t.set("move", true);
  await t.pass(MIN);
  await t.set("move", false);
  await t.pass(4 * MIN);
  assert.deepEqual(t.h.sent, ["hall on"]);
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["hall on", "hall off"]);
});

test("'is turned on' needs the turning: a switch already on does not start it", async () => {
  const t = home();
  await t.set("tv", true);
  t.add("a", { when: { type: "switch", itemId: "tv", is: true, forMin: 0 }, then: [{ type: "switch", itemId: "amp", on: true }] });
  await t.pass(MIN);
  assert.deepEqual(t.h.sent, []);
  await t.set("tv", false);
  await t.set("tv", true);
  assert.deepEqual(t.h.sent, ["amp on"]);
});

test("a time: once a day, on the chosen days, also when the clock is put back", async () => {
  const t = home(at(12, 59));
  t.add("a", lampAt());
  t.add("sunday", { ...lampAt(), when: { type: "time", at: "13:00", days: [0] }, then: [{ type: "switch", itemId: "other", on: true }] });
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on"]); // 10/12/2026 is a Thursday
  t.h.now = at(12, 59);
  await t.pass(3 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on"]);
  t.h.now = at(12, 59, 11);
  t.engine.tick();
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on", "lamp on"]);
});

test("sunset until 23:00", async () => {
  const t = home(at(15, 50));
  t.add("a", { when: { type: "sun", event: "sunset", days: [4] }, then: [{ type: "switch", itemId: "path", on: true }], after: { type: "at", at: "23:00" } });
  assert.equal(t.engine.status("a")!.nextAt, new Date(at(15, 53)).toISOString());
  await t.pass(4 * MIN);
  assert.deepEqual(t.h.sent, ["path on"]);
  await t.pass(at(22, 59) - t.h.now, MIN / 2);
  assert.deepEqual(t.h.sent, ["path on"]);
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["path on", "path off"]);
  t.h.place = false;
  assert.equal(t.engine.status("a")!.text, "Cannot run: no place chosen");
});

test("no answer: 3 tries, then the box, the activity and the bell say so; the other item still works", async () => {
  const t = home(at(12, 59));
  t.h.dead.add("patio");
  t.add("a", { ...lampAt({ type: "at", at: "23:00" }), then: [{ type: "switch", itemId: "path", on: true }, { type: "switch", itemId: "patio", on: true }] });
  await t.pass(2 * MIN);
  assert.equal(t.h.sent.filter((s) => s === "patio on").length, 3);
  assert.deepEqual(t.h.log, ["a problem: Ran, with a problem. path: on · patio: no answer. Tried 3 times"]);
  assert.equal(t.h.bell.length, 1);
  await t.pass(at(23, 1) - t.h.now, MIN / 2);
  // Only what it turned on is turned off, and the good ending does not hide the problem.
  assert.deepEqual(t.h.sent.slice(-1), ["path off"]);
  assert.equal(t.h.sent.includes("patio off"), false);
  assert.equal(t.engine.status("a")!.kind, "problem");
});

test("turning off gets no answer: tried every minute until it works, one notification", async () => {
  const t = home(at(12, 59));
  t.add("a", lampAt({ type: "after", min: 5 }));
  await t.pass(2 * MIN);
  t.h.dead.add("lamp");
  await t.pass(10 * MIN);
  assert.equal(t.engine.status("a")!.kind, "problem");
  assert.equal(t.h.bell.length, 1);
  t.h.dead.delete("lamp");
  await t.pass(2 * MIN);
  assert.equal(t.h.values.get("lamp")!.value, false);
  assert.equal(t.engine.status("a")!.kind, "ok");
  const n = t.h.sent.length;
  await t.pass(5 * MIN);
  assert.equal(t.h.sent.length, n);
});

test("someone switches it by hand: theirs until the next run", async () => {
  const t = home(at(12, 59));
  t.add("a", lampAt({ type: "after", min: 30 }));
  await t.pass(2 * MIN);
  t.h.who = "Alex";
  await t.set("lamp", false);
  await t.set("lamp", true);
  await t.pass(60 * MIN, 5000);
  assert.deepEqual(t.h.sent, ["lamp on"]);
  assert.deepEqual(t.h.log.slice(1), ["a stopped: Stopped. lamp: changed by Alex"]);
});

test("a restart: the waiting turn-off still happens, at once when its time has passed", async () => {
  const t = home(at(12, 59));
  t.add("a", lampAt({ type: "after", min: 30 }));
  await t.pass(2 * MIN);
  await t.restart(5 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on"]);
  await t.pass(25 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on", "lamp off"]);

  const u = home(at(12, 59));
  u.add("a", lampAt({ type: "after", min: 30 }));
  await u.pass(2 * MIN);
  await u.restart(120 * MIN);
  assert.deepEqual(u.h.sent, ["lamp on", "lamp off"]);
});

test("after a restart an older kept value does not look like someone's press", async () => {
  const t = home(at(12, 59));
  await t.set("lamp", false);
  t.add("a", lampAt({ type: "after", min: 30 }));
  await t.pass(2 * MIN);
  t.h.values.set("lamp", { value: false, at: at(12, 59), fresh: true }); // kept from before the press
  await t.restart(MIN);
  assert.notEqual(t.h.saved.get("a")!.run, null);
});

test("a start missed while Nexternel was off is written down, not done late; a short restart is on time", async () => {
  const t = home(at(12, 40));
  t.add("a", lampAt());
  await t.restart(45 * MIN);
  assert.deepEqual(t.h.sent, []);
  assert.deepEqual(t.h.log, ["a problem: Did not run. Nexternel was off from 12:40 to 13:25"]);
  await t.pass(5 * MIN);
  assert.equal(t.h.log.length, 1);

  const u = home(at(12, 59));
  u.add("a", lampAt());
  await u.restart(90_000);
  assert.deepEqual(u.h.sent, ["lamp on"]);
});

test("a reading that is not known never starts anything, and the box says why", async () => {
  const t = home();
  t.add("a", solar);
  await t.set("solar", 1600);
  await t.pass(5 * MIN);
  t.h.offline.add("solar");
  await t.pass(20 * MIN);
  assert.deepEqual(t.h.sent, []);
  assert.equal(t.engine.status("a")!.text, "Cannot run: solar is offline");
  t.h.offline.delete("solar"); // away too long: the 10 minutes start again
  await t.pass(9 * MIN);
  assert.deepEqual(t.h.sent, []);
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["car on"]);
});

test("the sensor dies while something is on: turned off after 30 minutes, never turned on blind", async () => {
  const t = home();
  t.add("a", solar);
  await t.set("solar", 1600);
  await t.pass(11 * MIN);
  t.h.offline.add("solar");
  await t.pass(LOST_READING_MS + MIN);
  assert.deepEqual(t.h.sent, ["car on", "car off"]);

  const u = home();
  u.add("b", { when: { type: "reading", itemId: "temp", is: "above", value: 22, forMin: 0 }, then: [{ type: "switch", itemId: "heater", on: false }], after: { type: "back", value: 20, forMin: 0 } });
  await u.set("temp", 23);
  u.h.offline.add("temp");
  await u.pass(LOST_READING_MS * 2);
  assert.deepEqual(u.h.sent, ["heater off"]);
});

test("two automations that keep starting each other are stopped, and the bell says so", async () => {
  const t = home();
  await t.set("x", false);
  t.add("a", { when: { type: "switch", itemId: "x", is: true, forMin: 0 }, then: [{ type: "switch", itemId: "x", on: false }] });
  t.add("b", { when: { type: "switch", itemId: "x", is: false, forMin: 0 }, then: [{ type: "switch", itemId: "x", on: true }] });
  await t.pass(1000);
  await t.set("x", true);
  await t.pass(10 * MIN);
  assert.ok(t.h.sent.length <= LOOP_RUNS * 2 + 2, String(t.h.sent.length));
  assert.equal(t.h.disabled.length, 1);
  assert.match(t.h.bell[0]!, /switched off/);
});

test("heating is put back to the temperature from before; a light dimmed by hand is still turned off", async () => {
  const t = home(at(12, 59));
  await t.set("heat", { target: 18.5, current: 18 });
  await t.set("light", { on: false, brightness: 10 });
  t.add("a", { ...lampAt({ type: "after", min: 10 }), then: [{ type: "control", itemId: "heat", change: { target: 21 } }, { type: "control", itemId: "light", change: { on: true, brightness: 60 } }] });
  await t.pass(2 * MIN);
  await t.set("light", { on: true, brightness: 30 });
  await t.pass(10 * MIN);
  assert.deepEqual(t.h.sent.slice(2), ['heat {"target":18.5}', 'light {"on":false}']);
});

test("switched off, deleted or gone after a restore while running: what it turned on is turned off", async () => {
  for (const how of ["off", "delete", "gone"] as const) {
    const t = home(at(12, 59));
    t.add("a", lampAt({ type: "at", at: "23:00" }));
    await t.pass(2 * MIN);
    if (how === "off") await t.engine.switchedOff("a");
    if (how === "delete") assert.equal(await t.engine.endForDelete("a"), null);
    if (how === "gone") t.remove("a");
    await flush();
    assert.deepEqual(t.h.sent, ["lamp on", "lamp off"], how);
  }
});

test("a new Afterwards counts for what is running now", async () => {
  const t = home(at(12, 59));
  t.add("a", lampAt({ type: "at", at: "23:00" }));
  await t.pass(2 * MIN);
  t.add("a", lampAt({ type: "after", min: 5 }));
  await t.pass(5 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on", "lamp off"]);
});

test("the clock being moved forward is not time a reading has held", async () => {
  const t = home();
  t.add("a", solar);
  await t.set("solar", 1600);
  await t.pass(MIN);
  t.h.now += 3 * 3_600_000;
  t.engine.tick();
  await flush();
  assert.deepEqual(t.h.sent, []);
});

test("a message is sent with its own words", async () => {
  const t = home();
  await t.set("door", false);
  t.add("Door", { when: { type: "state", itemId: "door", is: true, forMin: 10 }, then: [{ type: "notify", text: "Front door is open" }] });
  await t.set("door", true);
  await t.pass(11 * MIN);
  assert.deepEqual(t.h.bell, ["Door: Front door is open"]);
  assert.deepEqual(t.h.log, ["Door ok: Ran. Message sent"]);
  assert.deepEqual(emptyState().run, null);
});

test("sunrise and sunset match the almanac within 3 minutes", () => {
  // UTC, from published tables: London 21/06/2026 03:43 / 20:21 and 21/12/2026 08:04 / 15:53.
  for (const [m, d, rise, set] of [[5, 21, [3, 43], [20, 21]], [11, 21, [8, 4], [15, 53]]] as const) {
    const s = sunTimes(new Date(2026, m, d), 51.5074, -0.1278)!;
    assert.ok(Math.abs(s.sunrise - Date.UTC(2026, m, d, rise[0], rise[1])) < 3 * MIN, new Date(s.sunrise).toISOString());
    assert.ok(Math.abs(s.sunset - Date.UTC(2026, m, d, set[0], set[1])) < 3 * MIN, new Date(s.sunset).toISOString());
  }
  assert.equal(sunTimes(new Date(2026, 11, 21), 78.2, 15.6), null); // polar night
});

const movieNight = (after: object = { type: "stay" }, onlyIf: object[] = []) => ({
  when: { type: "press" },
  onlyIf,
  then: [
    { type: "switch", itemId: "lamp", on: true },
    { type: "switch", itemId: "tv", on: false },
  ],
  after,
});
async function room(t: ReturnType<typeof home>) {
  await t.set("lamp", false);
  await t.set("tv", true);
}

test("Press to Start: one press does every Action; pressing again puts everything back", async () => {
  const t = home();
  await room(t);
  t.add("a", movieNight());
  await t.pass(5 * MIN);
  assert.deepEqual(t.h.sent, []); // nothing starts it but the Button
  assert.deepEqual(await t.engine.press("a", "rey"), { ok: true, text: "", on: true });
  assert.deepEqual(t.h.sent, ["lamp on", "tv off"]);
  assert.match(t.h.log.at(-1)!, /a ok: Ran\. Pressed by rey · lamp: on · tv: off/);
  assert.equal(t.engine.isOn("a"), true);
  await t.pass(60 * MIN);
  assert.equal(t.engine.isOn("a"), true); // Reset "Nothing": on until pressed again
  assert.deepEqual(await t.engine.press("a", "rey"), { ok: true, text: "", on: false });
  assert.deepEqual(t.h.sent, ["lamp on", "tv off", "lamp off", "tv on"]);
  assert.match(t.h.log.at(-1)!, /a ok: Ended\. Turned off by rey/);
});

test("Press to Start: Reset after a time turns it off by itself; then a press turns it on again", async () => {
  const t = home();
  await room(t);
  t.add("a", movieNight({ type: "after", min: 20 }));
  await t.engine.press("a", "rey");
  await t.pass(21 * MIN);
  assert.deepEqual(t.h.sent, ["lamp on", "tv off", "lamp off", "tv on"]);
  assert.equal(t.engine.isOn("a"), false);
  assert.equal((await t.engine.press("a", "rey")).on, true);
});

test("Press to Start: everything changed by hand makes it Off", async () => {
  const t = home();
  await room(t);
  t.add("a", movieNight());
  await t.engine.press("a", "rey");
  t.h.now += 1000;
  await t.set("lamp", false);
  assert.equal(t.engine.isOn("a"), true); // the tv is still as it left it
  await t.set("tv", true);
  assert.equal(t.engine.isOn("a"), false);
});

test("Press to Start: a device with no answer is named on the Button", async () => {
  const t = home();
  await room(t);
  t.h.dead.add("tv");
  t.add("a", movieNight());
  const r = await t.engine.press("a", "rey");
  assert.equal(r.ok, false);
  assert.equal(r.on, true); // the lamp is on
  assert.match(r.text, /^tv: no answer\. Tried 3 times$/);
});

test("Press to Start: a Condition that is not so, or switched off, does nothing and says why; turning off always works", async () => {
  const t = home(at(12));
  await room(t);
  t.add("a", movieNight({ type: "stay" }, [{ type: "time", from: "18:00", until: "23:00" }]));
  assert.deepEqual(await t.engine.press("a", "rey"), { ok: false, text: "Not between 18:00 and 23:00", on: false });
  assert.deepEqual(t.h.sent, []);
  assert.match(t.h.log.at(-1)!, /a stopped: Did not run\. Pressed by rey · Not between/);
  t.add("b", movieNight(), { enabled: false });
  assert.deepEqual(await t.engine.press("b", "rey"), { ok: false, text: "This automation is switched off", on: false });
});

test("Press to Start: many presses by a person do not switch the automation off", async () => {
  const t = home();
  await room(t);
  t.add("a", movieNight());
  for (let n = 0; n < LOOP_RUNS + 5; n++) assert.equal((await t.engine.press("a", "rey")).ok, true);
  assert.deepEqual(t.h.disabled, []);
});

test("Press to Start: only a message: nothing to put back, every press sends it", async () => {
  const t = home();
  t.add("a", { when: { type: "press" }, then: [{ type: "notify", text: "Dinner" }] });
  assert.deepEqual(await t.engine.press("a", "rey"), { ok: true, text: "", on: false });
  assert.deepEqual(await t.engine.press("a", "rey"), { ok: true, text: "", on: false });
  assert.equal(t.h.bell.filter((b) => b.endsWith("Dinner")).length, 2);
});

test("Press to Start: pressing again puts every device back as it was, not just the other way", async () => {
  const t = home();
  await t.set("lamp", { on: true, brightness: 70 });
  await t.set("fan", { on: false, speed: 40 });
  await t.set("blinds", { position: 60 });
  await t.set("gate", { position: 100 });
  await t.set("tv", false);
  t.add("a", {
    when: { type: "press" },
    then: [
      { type: "control", itemId: "lamp", change: { on: true, brightness: 20 } },
      { type: "control", itemId: "fan", change: { on: true, speed: 80 } },
      { type: "control", itemId: "blinds", change: { position: 0 }, cover: "blinds" },
      { type: "control", itemId: "gate", change: { position: 0 }, cover: "door" },
      { type: "switch", itemId: "tv", on: false },
    ],
  });
  await t.engine.press("a", "rey");
  t.h.sent = [];
  assert.equal((await t.engine.press("a", "rey")).on, false);
  assert.deepEqual(t.h.sent.sort(), [
    'blinds {"position":60}',
    'fan {"on":false}',
    'lamp {"on":true,"brightness":70}',
  ]); // the gate is not opened; the tv was off already
});

test("Press to Start: only an automation started by a Button can be pressed", async () => {
  const t = home();
  t.add("a", lampAt());
  assert.equal((await t.engine.press("a", "rey")).ok, false);
  assert.equal((await t.engine.press("gone", "rey")).ok, false);
});

test("Press to Start as a switch: on and off do something only when it changes anything", async () => {
  const t = home();
  await room(t);
  t.add("a", movieNight());
  assert.deepEqual(t.engine.buttons(), [{ id: "a", name: "a", enabled: true, on: false }]);
  assert.equal((await t.engine.setButton("a", false, "rey")).on, false);
  assert.deepEqual(t.h.sent, []);
  assert.equal((await t.engine.setButton("a", true, "rey")).on, true);
  assert.equal((await t.engine.setButton("a", true, "rey")).on, true);
  assert.deepEqual(t.h.sent, ["lamp on", "tv off"]);
  assert.equal((await t.engine.setButton("a", "toggle", "rey")).on, false);
  assert.deepEqual(t.h.sent, ["lamp on", "tv off", "lamp off", "tv on"]);
});

test("an item with a timer is not turned off by Reset; the others are", async () => {
  const t = home(at(12, 59));
  t.add("a", { ...lampAt({ type: "after", min: 5 }), then: [{ type: "switch", itemId: "lamp", on: true }, { type: "switch", itemId: "fan", on: true }] });
  await t.pass(2 * MIN);
  t.h.timers.set("lamp", at(13, 30));
  t.h.sent.length = 0;
  await t.pass(5 * MIN);
  assert.deepEqual(t.h.sent, ["fan off"]);
  assert.match(t.h.log.at(-1)!, /^a ok: Ended\. lamp: timer until 13:30 · fan: off$/);
  assert.equal(t.engine.status("a")!.kind, "ok");
  await t.pass(30 * MIN);
  assert.deepEqual(t.h.sent, ["fan off"]);
});

test("an Action that turns off does so also with a timer, and so does a Press to Start switch set off by a person", async () => {
  const t = home(at(12, 59));
  t.h.timers.set("lamp", at(23));
  t.add("off", { ...lampAt(), then: [{ type: "switch", itemId: "lamp", on: false }] });
  await t.pass(2 * MIN);
  assert.deepEqual(t.h.sent, ["lamp off"]);
  t.add("b", { when: { type: "press" }, then: [{ type: "switch", itemId: "lamp", on: true }], after: { type: "stay" } });
  await t.engine.press("b", "rey");
  await t.engine.press("b", "rey");
  assert.deepEqual(t.h.sent, ["lamp off", "lamp on", "lamp off"]);
});

const onRemote = (press: string, on: boolean, after: unknown = { type: "stay" }, onlyIf: unknown[] = []) => ({
  when: { type: "remote", itemId: "remote", press },
  onlyIf,
  then: [{ type: "switch", itemId: "lamp", on }],
  after,
});

test("a remote button: only its own button starts it, each time it is pressed", async () => {
  const t = home();
  t.add("on", onRemote("single", true));
  t.add("off", onRemote("double", false));
  await t.pass(MIN);
  assert.deepEqual(t.h.sent, []);
  // A remote that said nothing yet is nothing wrong.
  assert.equal(t.engine.status("on")!.kind, "never");
  for (const p of ["single", "single", "long", "double"]) {
    t.engine.pressed("remote", p);
    await flush();
  }
  t.engine.pressed("another", "single");
  await flush();
  assert.deepEqual(t.h.sent, ["lamp on", "lamp on", "lamp off"]);
  assert.match(t.h.log[0]!, /^on ok: Ran\. remote: Single · lamp: on$/);
  // The last press being shown as its value starts nothing.
  t.h.values.set("remote", { value: "single", at: t.h.now, fresh: true });
  t.engine.heard("remote");
  await t.pass(MIN);
  assert.equal(t.h.sent.length, 3);
});

test("a remote button with Reset 'when pressed again': on, off, on; a lamp turned off by hand is turned on", async () => {
  const t = home();
  t.add("a", onRemote("single", true, { type: "back" }));
  const press = async () => {
    t.engine.pressed("remote", "single");
    await flush();
  };
  await press();
  await t.pass(LOST_READING_MS + 5 * MIN); // stays on: nothing is wrong with a remote that is not pressed
  assert.deepEqual(t.h.sent, ["lamp on"]);
  await press();
  await press();
  assert.deepEqual(t.h.sent, ["lamp on", "lamp off", "lamp on"]);
  t.h.now += MIN;
  t.h.values.set("lamp", { value: false, at: t.h.now, fresh: true });
  t.engine.heard("lamp");
  await press();
  assert.deepEqual(t.h.sent.slice(3), ["lamp on"]);
});

test("a remote button with a time: pressed again the time starts again; many presses are not a loop", async () => {
  const t = home();
  t.add("a", onRemote("single", true, { type: "after", min: 10 }));
  t.engine.pressed("remote", "single");
  await t.pass(8 * MIN);
  t.engine.pressed("remote", "single");
  await t.pass(8 * MIN);
  assert.ok(!t.h.sent.includes("lamp off"));
  await t.pass(3 * MIN);
  assert.equal(t.h.sent.at(-1), "lamp off");
  for (let i = 0; i < LOOP_RUNS + 5; i++) {
    t.engine.pressed("remote", "single");
    await flush();
  }
  assert.deepEqual(t.h.disabled, []);
});

test("a remote button: heating goes back to how it was before the first press", async () => {
  const t = home();
  t.h.values.set("heat", { value: { target: 18 }, at: t.h.now, fresh: true });
  t.add("a", { when: { type: "remote", itemId: "remote", press: "on" }, then: [{ type: "control", itemId: "heat", change: { target: 22 } }], after: { type: "after", min: 10 } });
  t.engine.pressed("remote", "on");
  await t.pass(MIN);
  t.engine.pressed("remote", "on");
  await t.pass(11 * MIN);
  assert.equal(t.h.sent.at(-1), 'heat {"target":18}');
});

test("a remote button: a Condition that is not so stops it, and is written down; a removed remote is a problem", async () => {
  const t = home(at(12));
  t.add("a", onRemote("single", true, { type: "stay" }, [{ type: "time", from: "22:00", until: "07:00" }]));
  t.engine.pressed("remote", "single");
  await flush();
  assert.deepEqual(t.h.sent, []);
  assert.match(t.h.log[0]!, /^a stopped: Did not run\. remote: Single · Not between 22:00 and 07:00$/);
  t.add("b", { ...onRemote("single", true), when: { type: "remote", itemId: "gone", press: "single" } });
  assert.equal(t.engine.status("b")!.kind, "problem");
});

test("Security starts an automation when it becomes what is asked, and can be a condition", async () => {
  const t = home();
  t.add("leave", { when: { type: "security", is: "away" }, then: [{ type: "switch", itemId: "light", on: false }] });
  t.add("night", { when: { type: "press" }, onlyIf: [{ type: "security", is: "home" }], then: [{ type: "switch", itemId: "fan", on: true }] });
  const become = async (is: SecurityState) => {
    t.h.security = is;
    t.engine.securityChanged();
    await flush();
  };
  await t.pass(5000);
  assert.deepEqual(t.h.sent, []);
  await become("home");
  assert.deepEqual(t.h.sent, []);
  await become("away");
  assert.deepEqual(t.h.sent, ["light off"]);
  await become("home");
  await t.engine.setButton("night", true, "Rey");
  await flush();
  assert.deepEqual(t.h.sent, ["light off", "fan on"]);
  t.h.sent.length = 0;
  await become("disarmed");
  await t.engine.setButton("night", false, "Rey");
  await t.engine.setButton("night", true, "Rey");
  await flush();
  assert.equal(t.h.sent.includes("fan on"), false);
});
