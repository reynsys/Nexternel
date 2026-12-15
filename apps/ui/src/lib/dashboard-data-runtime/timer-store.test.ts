import assert from "node:assert/strict";
import test from "node:test";
import { TimerStore } from "./timer-store.ts";

test("time left follows the server's clock, not the screen's", () => {
  const s = new TimerStore();
  const server = Date.parse("2026-12-15T12:00:00Z");
  const screen = server - 7 * 60_000; // this screen is 7 minutes slow
  s.setAll([{ itemId: "a", endAt: "2026-12-15T12:20:00Z", problem: null }], "2026-12-15T12:00:00Z", screen);
  assert.equal(s.msLeft(s.get("a")!, screen + 60_000), 19 * 60_000);
  assert.equal(s.msLeft(s.get("a")!, screen + 60 * 60_000), 0);
});

test("a timer that did not change stays the same; one that is gone is gone", () => {
  const s = new TimerStore();
  let told = 0;
  const stop = s.subscribe(() => told++);
  s.setAll([{ itemId: "a", endAt: "2026-12-15T12:20:00Z", problem: null }], undefined);
  const a = s.get("a");
  s.setAll([{ itemId: "a", endAt: "2026-12-15T12:20:00Z", problem: null }, { itemId: "b", endAt: "2026-12-15T13:00:00Z", problem: null }], undefined);
  assert.equal(s.get("a"), a);
  s.setAll([], undefined);
  assert.equal(s.get("a"), null);
  assert.equal(told, 3);
  stop();
});
