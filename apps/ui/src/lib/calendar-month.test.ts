import assert from "node:assert/strict";
import test from "node:test";
import { calendarLayout, dayKey, daysFrom, daysThatFit, entriesByDay, linesForNames, monthCells, shortDay } from "./calendar-month.ts";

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
});

test("the list never takes the month's room, and a wide low tile puts it beside", () => {
  assert.deepEqual(calendarLayout({ width: 340, height: 180, weeks: 5, problems: 0 }), { side: false, lines: 0 });
  assert.deepEqual(calendarLayout({ width: 340, height: 280, weeks: 5, problems: 0 }), { side: false, lines: 2 });
  assert.equal(calendarLayout({ width: 340, height: 280, weeks: 5, problems: 1 }).lines, 0);
  assert.equal(calendarLayout({ width: 700, height: 250, weeks: 5, problems: 0 }).side, true);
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
});
