import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { forgetProfile, rememberProfile } from "./optional-services.js";

function run(env: string, script: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-profiles-"));
  try {
    fs.writeFileSync(path.join(dir, ".env"), env);
    execFileSync("sh", ["-c", `set -e\n${script}`], { cwd: dir });
    return fs.readFileSync(path.join(dir, ".env"), "utf8");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("starting and stopping one optional part leaves the others and the rest of .env alone", () => {
  assert.equal(run("TZ=UTC\n", rememberProfile("matter")), "TZ=UTC\nCOMPOSE_PROFILES=matter\n");
  assert.equal(run("COMPOSE_PROFILES=gps\nTZ=UTC\n", rememberProfile("matter")), "TZ=UTC\nCOMPOSE_PROFILES=gps,matter\n");
  assert.equal(run("COMPOSE_PROFILES=gps,matter\n", rememberProfile("matter")), "COMPOSE_PROFILES=gps,matter\n");
  assert.equal(run("COMPOSE_PROFILES=gps,matter\nTZ=UTC\n", forgetProfile("matter")), "TZ=UTC\nCOMPOSE_PROFILES=gps\n");
  assert.equal(run("COMPOSE_PROFILES=matter\nTZ=UTC\n", forgetProfile("matter")), "TZ=UTC\n");
  assert.equal(run("TZ=UTC\n", forgetProfile("matter")), "TZ=UTC\n");
});
