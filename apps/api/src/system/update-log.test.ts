import assert from "node:assert/strict";
import { test } from "node:test";
import { readableLog, updateFailure, updateRecord } from "./update-log.js";

const START = "Updating to V5.21.3…\n==> Getting the latest Nexternel…\n==> Updating V5.21.2 → V5.21.3\n";
const BACK = `==> The update failed — putting V5.21.2 back…
#1 [api internal] load build definition from Dockerfile
 Container nexternel-api  Started
 X  Update to V5.21.3 failed; V5.21.2 is running again.
UPDATE-EXIT 1
`;

test("the real failure of 27/12/2026: the errors, not the old version coming back", () => {
  const f = updateFailure(`${START}==> Rebuilding and restarting (this takes a few minutes)…
#27 3.635 npm notice New major version of npm available! 10.9.9 -> 12.2.3
#30 [api builder 11/14] COPY apps/api ./apps/api
#31 3.352 src/capability.ts(59,16): error TS2339: Property 'iso' does not exist on type 'zod'.
#31 3.353 src/group.ts(6,9): error TS2339: Property 'guid' does not exist on type 'zod'.
#31 ERROR: process "/bin/sh -c npm run build" did not complete successfully: exit code: 2
------
3.353 src/group.ts(6,9): error TS2339: Property 'guid' does not exist on type 'zod'.
------
failed to solve: process "/bin/sh -c npm run build" did not complete successfully: exit code: 2
${BACK}`);
  assert.equal(f.step, "Rebuilding and restarting (this takes a few minutes)…");
  assert.equal(f.reason, "The new version could not be built on this server.");
  assert.equal(f.lines[0], "src/capability.ts(59,16): error TS2339: Property 'iso' does not exist on type 'zod'.");
  assert.equal(f.lines.filter((l) => l.startsWith("src/group.ts")).length, 1);
  assert.ok(!f.lines.some((l) => /npm notice|running again|Container/.test(l)));
});

test("a full disk and no internet are said in plain words", () => {
  const rebuild = `${START}==> Rebuilding and restarting (this takes a few minutes)…\n`;
  assert.equal(updateFailure(`${rebuild}#9 ERROR: write /x: no space left on device\n${BACK}`).reason, "The server's disk is full.");
  assert.match(updateFailure(`${rebuild}#9 4.1 npm error code EAI_AGAIN\n${BACK}`).reason, /internet connection/);
  assert.match(updateFailure("==> Getting the latest Nexternel…\ncurl: (6) Could not resolve host: github.com\nUPDATE-EXIT 6\n").reason, /internet connection/);
});

test("a version that starts but does not answer", () => {
  const f = updateFailure(`${START}==> Rebuilding and restarting (this takes a few minutes)…\n Container nexternel-api  Started\n X  Nexternel V5.21.3 started but does not answer yet. Check: docker compose ps\nUPDATE-EXIT 1\n`);
  assert.equal(f.reason, "The new version started but did not answer.");
});

test("without any error line the last lines are shown, and an empty log does not break it", () => {
  assert.deepEqual(updateFailure(`${START}==> Rebuilding…\none\ntwo\n`).lines, ["one", "two"]);
  assert.deepEqual(updateFailure(""), { step: null, reason: "The update stopped before it was finished.", lines: [] });
});

test("the list of updates: from, to and how it went", () => {
  const ok = updateRecord("Updating to V5.21.4…\n==> Updating V5.21.2 → V5.21.4\n==> Update finished.\nUPDATE-EXIT 0\n", "2026-12-27T12:00:00.000Z");
  assert.equal(ok?.from, "V5.21.2");
  assert.equal(ok?.to, "V5.21.4");
  assert.equal(ok?.ok, true);
  assert.equal(ok?.failure, null);
  // Logs from before V5.22.1 have no times: said as unknown, never guessed.
  assert.deepEqual([ok?.startedAt, ok?.seconds, ok?.use, ok?.steps[0]], [null, null, null, { name: "Updating V5.21.2 → V5.21.4", at: null, seconds: null }]);
  assert.equal(updateRecord(`${START}#1 error: x\n${BACK}`, "2026-12-27T12:00:00.000Z")?.ok, false);
  assert.equal(updateRecord(START, "2026-12-27T12:00:00.000Z"), null);
});

test("a version that never answered: its own last messages, and the old one back", () => {
  const f = updateFailure(`${START}==> Rebuilding and restarting (this takes a few minutes)…\nNexternel V5.21.3 started but did not answer. Its last messages:\napi  | Error: relation "x" does not exist\n${BACK}`);
  assert.equal(f.reason, "The new version started but did not answer.");
  assert.ok(f.lines.some((l) => l.includes('relation "x"')));
});

test("times, steps and what the update used", () => {
  const log = `Updating to V5.22.1…
==> Updating V5.21.4 → V5.22.1
2026-12-27T12:00:02Z (step)
==> Rebuilding and restarting (this takes a few minutes)…
2026-12-27T12:00:05Z (step)
2026-12-27T12:00:09Z #31 3.352 src/a.ts(1,1): error TS1: wrong
==> The update failed — putting V5.21.4 back…
2026-12-27T12:01:05Z (step)
2026-12-27T12:01:40Z  X  Update to V5.22.1 failed; V5.21.4 is running again.
UPDATE-SUMMARY {"began":${Date.parse("2026-12-27T12:00:00Z") / 1000},"ended":${Date.parse("2026-12-27T12:01:41Z") / 1000},"cpuAverage":43,"cpuHighest":97,"memoryHighestKb":2900000,"memoryKb":14745600,"diskBeforeKb":100,"diskAfterKb":120}
UPDATE-EXIT 1
`;
  const r = updateRecord(log, "2026-12-27T12:01:41.500Z")!;
  assert.equal(r.startedAt, "2026-12-27T12:00:00.000Z");
  assert.equal(r.seconds, 101);
  assert.deepEqual(r.steps.map((s) => s.seconds), [3, 60, 36]);
  assert.equal(r.use?.cpuHighest, 97);
  assert.deepEqual(r.failure?.lines, ["src/a.ts(1,1): error TS1: wrong"]);
  const text = readableLog(log);
  assert.ok(text.includes("2026-12-27T12:00:05Z ==> Rebuilding") && !text.includes("(step)") && !text.includes("UPDATE-SUMMARY"));
});

test("a download that fails: said as such, in every way it can fail", () => {
  const at = (line: string) => updateFailure(`${START}==> Downloading Nexternel V5.23.1 (this version keeps running)…\n${line}\nerror: nexternel:api-V5.23.1 could not be downloaded\n X  Nexternel V5.23.1 could not be downloaded. Nothing was changed; V5.22.1 is still running.\nUPDATE-EXIT 1\n`).reason;
  assert.match(at("Error response from daemon: Get \"https://ghcr.io/v2/\": dial tcp: lookup ghcr.io: no such host"), /internet connection/);
  assert.match(at("dial tcp 127.0.0.1:5999: connect: connection refused"), /internet connection/);
  assert.equal(at("Error response from daemon: manifest unknown"), "The new version could not be downloaded. Try again later.");
  assert.equal(at("failed to register layer: no space left on device"), "The server's disk is full.");
});
