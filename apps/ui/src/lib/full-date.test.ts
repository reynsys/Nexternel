import assert from "node:assert/strict";
import test from "node:test";
import { fullDate, fullDateTime, shortDateTime, sinceText } from "./full-date.ts";

test("a moment is written in full, never as Today", () => {
  const now = new Date();
  now.setHours(10, 37, 0, 0);
  const text = fullDateTime(now, "en-GB");
  assert.doesNotMatch(text, /Today|Yesterday/);
  assert.match(text, /^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+ \d{4}, 10:37$/);
});

test("the agreed form: weekday, day, month, year, then the time", () => {
  assert.equal(fullDateTime(new Date(2026, 10, 18, 10, 37), "en-GB"), "Wednesday 18 November 2026, 10:37");
  assert.equal(fullDate(new Date(2026, 0, 4, 23, 5), "en-GB"), "Sunday 4 January 2026");
});

test("the order stays the same in another language", () => {
  assert.equal(fullDate(new Date(2026, 10, 18), "en-US"), "Wednesday 18 November 2026");
});

test("when something last happened: minutes, then the moment itself, never hours or days ago", () => {
  const now = new Date(2026, 10, 18, 12, 0).getTime();
  assert.equal(sinceText(new Date(2026, 10, 18, 11, 59, 40), now, "en-GB"), "Just now");
  assert.equal(sinceText(new Date(2026, 10, 18, 11, 55), now, "en-GB"), "5 min ago");
  assert.equal(sinceText(new Date(2026, 10, 18, 11, 1), now, "en-GB"), "59 min ago");
  assert.equal(sinceText(new Date(2026, 10, 18, 9, 0), now, "en-GB"), "18 Nov 2026, 09:00");
  assert.equal(sinceText(new Date(2026, 10, 15, 12, 0), now, "en-GB"), "15 Nov 2026, 12:00");
  assert.equal(shortDateTime(new Date(2026, 0, 4, 23, 5), "en-US").startsWith("4 Jan 2026, "), true);
});
