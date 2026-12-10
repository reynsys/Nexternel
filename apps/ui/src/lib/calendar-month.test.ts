import assert from "node:assert/strict";
import test from "node:test";
import { calendarKinds, calendarPlan, dayKey, daysFrom, daysThatFit, entriesByDay, linesForNames, monthCells, namesUnderDate, numberDay, shortDay } from "./calendar-month.ts";

test("a month starts on its weekday, Monday first", () => {
  const dec = monthCells(2026, 11);
  assert.deepEqual(dec.slice(0, 3), [null, 1, 2]);
  assert.equal(dec.length, 32);
  assert.equal(monthCells(2027, 1).length, 28);
  assert.equal(monthCells(2028, 1).filter(Boolean).length, 29);
  // Going on from December is January of the next year.
  assert.equal(new Date(2026, 12, 1).getFullYear(), 2027);
  assert.equal(dayKey(2027, 0, 5), "2027-01-05");
});

test("several extensions share a day, and the list starts where asked", () => {
  const e = (date: string, label: string) => ({ date, label, colour: null });
  const days = entriesByDay([
    { id: "a", name: "A", problem: null, entries: [e("2026-12-09", "Old"), e("2026-12-16", "Food")] },
    { id: "b", name: "B", problem: null, entries: [e("2026-12-16", "School"), e("2026-12-12", "Trip")] },
  ]);
  assert.deepEqual(daysFrom(days, "2026-12-10", 5).map(([d, l]) => [d, l.length]), [["2026-12-12", 1], ["2026-12-16", 2]]);
  assert.equal(daysFrom(days, "2026-12-10", 1).length, 1);
});

test("the day is written the same way round everywhere", () => {
  assert.equal(shortDay("2026-12-16", "en-GB"), "Wed 16 Dec");
  assert.equal(shortDay("2026-12-16", "en-US"), "Wed 16 Dec");
  assert.equal(numberDay("2027-01-02"), "02/01/2027");
});

const COLOURS = ["#6b7280", "#3b82f6", "#22a55b", "#8b5e3c", "#a855f7", "#dc2626", "#14b8a6"];
const source = (id: string, days: Record<string, string[]>, colourOf = (l: string) => COLOURS[["General", "Recycling", "Garden", "Food", "E", "F", "G"].indexOf(l)] ?? null) => ({
  id, name: id, problem: null, entries: Object.entries(days).flatMap(([date, l]) => l.map((label) => ({ date, label, colour: colourOf(label) }))),
});
const bins = source("bins", { "2026-12-11": ["Recycling", "Food"], "2026-12-18": ["Garden", "Food"], "2026-12-27": ["General", "Recycling", "Food"] });

test("the kinds keep their own order, though no day has them all", () => {
  assert.deepEqual(calendarKinds([bins])!.map((k) => k.label), ["General", "Recycling", "Garden", "Food"]);
  // Another extension's come after, also one with the same name.
  assert.deepEqual(calendarKinds([bins, source("x", { "2026-12-12": ["Food"] }, () => "#ffffff")])!.map((k) => k.key), ["bins General", "bins Recycling", "bins Garden", "bins Food", "x Food"]);
});

test("names instead of dots when dots would not be clear", () => {
  assert.equal(calendarKinds([]), null);
  assert.equal(calendarKinds([source("a", { "2026-12-11": ["Food", "Garden"] }, () => "#3b82f6")]), null);
  assert.equal(calendarKinds([source("a", { "2026-12-11": ["General", "Recycling", "Garden", "Food", "E", "F", "G"] })]), null);
});

test("beside the month the table takes only what it needs; under it, what the month leaves", () => {
  const kinds = calendarKinds([bins]);
  const at = (width: number, height: number, o = {}) => calendarPlan({ width, height, weeks: 5, kinds, problems: [], ...o });
  const wide = at(608, 283);
  assert.equal(wide.side && wide.table, true);
  assert.equal(wide.lines, 6);
  assert.ok(wide.sidePx < 608 * 0.36, String(wide.sidePx));
  assert.ok(at(608, 283, { textScale: 1.25 }).sidePx <= 304);
  // Under the month; a warning takes rows; too low for two days = names, or only the month.
  assert.deepEqual([at(340, 360).table, at(340, 360).lines], [true, 4]);
  assert.ok(at(340, 360, { problems: ["Bin dates not renewed since 7 Dec 2026."] }).lines < 4);
  assert.deepEqual([at(340, 280).table, at(340, 280).lines], [false, 2]);
  assert.deepEqual([at(340, 180).table, at(340, 180).lines], [false, 0]);
  assert.equal(at(608, 283, { kinds: null }).table, false);
});

test("names are never cut: they take more lines, and fewer days show", () => {
  const names = ["General", "Recycling", "Food"];
  assert.equal(linesForNames(names, 300), 1);
  assert.equal(linesForNames(names, 200), 2);
  assert.equal(linesForNames(names, 95), 3);
  assert.equal(linesForNames(names, 230, 1.3), 2);
  const day = (d: string, l: string[]): [string, { date: string; label: string; colour: null }[]] => [d, l.map((label) => ({ date: d, label, colour: null }))];
  const list = [day("a", ["Garden", "Food"]), day("b", names), day("c", ["Food"])];
  assert.deepEqual(daysThatFit(list, 3, 200).map(([d]) => d), ["a", "b"]);
  // A day that does not fit ends the list: a later one must not look like the next.
  assert.deepEqual(daysThatFit(list, 2, 200).map(([d]) => d), ["a"]);
  // Names under their date take a line more for each day.
  assert.equal(namesUnderDate(list, 100), false);
  assert.equal(namesUnderDate(list, 80), true);
  assert.deepEqual(daysThatFit(list, 4, 200, 1, 1).map(([d]) => d), ["a"]);
});
