import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { RELEASE_KEY, releaseKey, signedBy } from "./release-key.js";

const file = Buffer.from("nexternel release key check");
/** Made once with Nexternel's real key. */
const REAL = "jmcTc+ak1vpnQxb4xW7hKJizqaeY+WkCt/BXjF6y3jcy113qrQcvJ5GOQyDBvPTkbqoPyDaqXp9l/KqSio+TAA==";

test("what Nexternel's own key signed is accepted, and nothing else", () => {
  assert.equal(releaseKey(), RELEASE_KEY);
  assert.equal(signedBy(RELEASE_KEY, file, `${REAL}\n`), true);
  assert.equal(signedBy(RELEASE_KEY, Buffer.from("nexternel release key check."), REAL), false);
  const other = sign(null, file, generateKeyPairSync("ed25519").privateKey).toString("base64");
  assert.equal(signedBy(RELEASE_KEY, file, other), false);
});

test("a missing or damaged signature is refused, not an error", () => {
  for (const bad of ["", "not base64 !!", REAL.slice(0, 40), "<html>Not found</html>"]) assert.equal(signedBy(RELEASE_KEY, file, bad), false);
  assert.equal(signedBy("not a key", file, REAL), false);
});
