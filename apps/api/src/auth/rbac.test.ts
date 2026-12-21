import assert from "node:assert/strict";
import test from "node:test";
import { hasPermission } from "./rbac.js";

test("full administrators may manage users", () => {
  assert.equal(hasPermission({ isAdmin: true, role: "custom" }, "manageUsers"), true);
  assert.equal(hasPermission({ role: "admin" }, "manageUsers"), true);
});

test("a viewer may not manage users, but may view dashboards", () => {
  assert.equal(hasPermission({ role: "viewer", permissions: { manageUsers: false } }, "manageUsers"), false);
  assert.equal(hasPermission({ role: "viewer" }, "manageUsers"), false);
  assert.equal(hasPermission({ role: "viewer" }, "viewDashboards"), true);
});

test("a custom role that may manage users counts", () => {
  assert.equal(hasPermission({ role: "house-keeper", permissions: { manageUsers: true } }, "manageUsers"), true);
});
