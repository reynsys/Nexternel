import test from "node:test";
import assert from "node:assert/strict";
import { clockText, dateWords, daysIntoWeek, homeFormatOfZone, numberDate, readHomeFormat, setHomeFormat, timeText, windText } from "./home-format.js";

const uk = homeFormatOfZone("Europe/London");

test("what is usual where the home is", () => {
  assert.deepEqual(uk, { clock: "24", date: "dmy", weekStart: 1, wind: "mph", temperature: "°C" });
  assert.deepEqual(homeFormatOfZone("America/New_York"), { clock: "12", date: "mdy", weekStart: 0, wind: "mph", temperature: "°F" });
  assert.deepEqual(homeFormatOfZone("Europe/Paris"), { clock: "24", date: "dmy", weekStart: 1, wind: "km/h", temperature: "°C" });
  assert.equal(homeFormatOfZone("America/Sao_Paulo").clock, "24");
});

test("the clock", () => {
  setHomeFormat({ ...uk, clock: "12" });
  assert.deepEqual(["00:05", "12:00", "17:30"].map(clockText), ["12:05 am", "12:00 pm", "5:30 pm"]);
  assert.equal(timeText(new Date(2026, 11, 16, 9, 4, 7), true), "9:04:07 am");
  setHomeFormat(uk);
  assert.equal(clockText("07:00"), "07:00");
});

test("dates, weeks and wind", () => {
  const p = { weekday: "Wednesday", day: "16", month: "December", year: "2026" };
  assert.equal(dateWords(p), "Wednesday 16 December 2026");
  assert.equal(numberDate("2026-12-16"), "16/12/2026");
  assert.equal(daysIntoWeek(0), 6);
  setHomeFormat({ ...uk, date: "mdy", weekStart: 0, wind: "km/h" });
  assert.equal(dateWords(p), "Wednesday December 16, 2026");
  assert.equal(numberDate("2026-12-16"), "12/16/2026");
  assert.equal(daysIntoWeek(0), 0);
  assert.equal(windText(10), "16 km/h");
  setHomeFormat(uk);
});

test("only real choices are taken", () => {
  assert.deepEqual(readHomeFormat({ clock: "13", weekStart: 6 }, uk), { ...uk, weekStart: 6 });
});
