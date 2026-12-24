import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isOwnClient, RELOAD_COMMAND, takeoverWords } from "./broker-log.js";

const MIN = 60_000;

test("a board that came back once is a moment's break, not two devices", () => {
  assert.match(takeoverWords("garden", "10.0.0.5", 0), /lost touch for a moment/);
  assert.match(takeoverWords("garden", "10.0.0.5", 10 * MIN), /lost touch for a moment/);
});

test("the same board pushing itself out again and again cannot hold its connection", () => {
  let words = "";
  for (let i = 0; i < 5; i++) words = takeoverWords("flaky", "10.0.0.5", i * 10_000);
  assert.match(words, /not getting through reliably/);
  assert.doesNotMatch(words, /same name/);
  // Long after, a single takeover is a break again.
  assert.match(takeoverWords("flaky", "10.0.0.5", 30 * MIN), /lost touch for a moment/);
});

test("the same name at different addresses points at two devices", () => {
  let words = "";
  for (let i = 0; i < 5; i++) words = takeoverWords("twins", i % 2 ? "10.0.0.5" : "10.0.0.6", i * 10_000);
  assert.match(words, /two devices at different addresses are using the same name/);
});

test("an unknown address is never taken for a second device", () => {
  let words = "";
  for (let i = 0; i < 5; i++) words = takeoverWords("unknown", i % 2 ? "10.0.0.5" : null, i * 10_000);
  assert.match(words, /not getting through reliably/);
});

test("Nexternel's own connections never go into Activity as a device", () => {
  assert.equal(isOwnClient("nexternel-api-1798048224641"), true);
  assert.equal(isOwnClient("nexternel-add-1798048224641"), true);
  assert.equal(isOwnClient("garden"), false);
});

test("the message service is reloaded from inside, never with docker kill", () => {
  // `docker kill` (any signal) makes Docker treat the container as stopped by hand: after the
  // computer restarts it is left off (moby/moby#41302). Nothing in the server may use it.
  assert.deepEqual([...RELOAD_COMMAND], ["exec", "nexternel-mosquitto", "kill", "-HUP", "1"]);
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
        const text = fs
          .readFileSync(full, "utf8")
          .split("\n")
          .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
          .join("\n");
        if (/\[\s*["']kill["']/.test(text) || /docker\s+kill/.test(text)) offenders.push(path.relative(src, full));
      }
    }
  };
  walk(src);
  assert.deepEqual(offenders, []);
});
