import assert from "node:assert/strict";
import test from "node:test";
import { HOST_SILENT_MS, isDay, MAX_ENTRIES, parseCalendarEntries, sourceProblem, STALE_MS } from "./calendar.js";

test("only real days count", () => {
  assert.equal(isDay("2026-12-16"), true);
  assert.equal(isDay("2028-02-29"), true);
  for (const bad of ["2026-02-29", "2026-13-01", "16/12/2026", "2026-12-16T00:00", null, 5]) assert.equal(isDay(bad), false, String(bad));
});

test("dates are sorted, doubles dropped, a wrong colour left out", () => {
  const r = parseCalendarEntries([
    { date: "2026-12-23", label: "Food", colour: "red" },
    { date: "2026-12-16", label: " Garden ", colour: "#22a55b" },
    { date: "2026-12-16", label: "Food" },
    { date: "2026-12-16", label: "Garden" },
  ]);
  assert.deepEqual(r, {
    ok: true,
    entries: [
      { date: "2026-12-16", label: "Garden", colour: "#22a55b" },
      { date: "2026-12-16", label: "Food", colour: null },
      { date: "2026-12-23", label: "Food", colour: null },
    ],
  });
});

test("one wrong date refuses the whole list", () => {
  assert.equal(parseCalendarEntries([{ date: "2026-12-16", label: "Food" }, { date: "soon", label: "Food" }]).ok, false);
  assert.equal(parseCalendarEntries([{ date: "2026-12-16", label: " " }]).ok, false);
  assert.equal(parseCalendarEntries([null]).ok, false);
  assert.equal(parseCalendarEntries("x").ok, false);
  assert.equal(parseCalendarEntries(Array(MAX_ENTRIES + 1).fill({ date: "2026-12-16", label: "Food" })).ok, false);
});

test("old dates never look fine: not running, its own warning, or silent for two days", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const s = { name: "Bin collection", problem: null, status: "running", updatedAt: new Date(now - 3_600_000) };
  assert.equal(sourceProblem(s, now, now), null);
  assert.equal(sourceProblem({ ...s, status: "starting" }, now, now), null);
  assert.match(sourceProblem({ ...s, status: "crashed" }, now, now)!, /not running/);
  assert.match(sourceProblem({ ...s, status: "waiting" }, now, now)!, /not running/);
  assert.equal(sourceProblem({ ...s, problem: "Dates end on 23 Dec 2026." }, now, now), "Dates end on 23 Dec 2026.");
  assert.match(sourceProblem({ ...s, updatedAt: new Date(now - STALE_MS - 1) }, now, now)!, /not renewed/);
  // The part that runs the extensions is gone: the status still says "running".
  assert.equal(sourceProblem(s, now, now - HOST_SILENT_MS), null);
  assert.match(sourceProblem(s, now, now - HOST_SILENT_MS - 1)!, /not running/);
});
