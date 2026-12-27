import assert from "node:assert/strict";
import { test } from "node:test";
import { updateFailure } from "./update-log.js";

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
