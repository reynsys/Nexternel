import assert from "node:assert/strict";
import test from "node:test";
import { keepSame } from "./keep-same.ts";

test("the list already shown stays when nothing changed", () => {
  const shown = { plugins: [{ id: "a", status: "running" }] };
  assert.equal(keepSame({ plugins: [{ id: "a", status: "running" }] })(shown), shown);
});

test("a changed list, or the first one, is taken", () => {
  const next = { plugins: [{ id: "a", status: "crashed" }] };
  assert.equal(keepSame(next)({ plugins: [{ id: "a", status: "running" }] }), next);
  assert.equal(keepSame(next)(null), next);
});
