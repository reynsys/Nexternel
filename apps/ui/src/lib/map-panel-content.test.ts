import assert from "node:assert/strict";
import { test } from "node:test";
import { mapIsDark, parseMapContent } from "./map-panel-content.ts";

test("bad JSON gives an empty map", () => {
  assert.deepEqual(parseMapContent("not json"), { markers: [], trail: [], note: "", look: "auto" });
  assert.deepEqual(parseMapContent("null"), { markers: [], trail: [], note: "", look: "auto" });
});

test("places outside the world are left out", () => {
  const c = parseMapContent(
    JSON.stringify({
      markers: [
        { id: "a", label: "Car", lat: 51.5, lon: -0.1, at: "2026-11-06T08:00:00Z", detail: "Parked", heading: 90 },
        { id: "b", lat: 95, lon: 0 },
        { id: "c", lat: "51", lon: 0 },
      ],
      trail: [[51.5, -0.1], [51.5], [200, 0], "x"],
      note: "Cannot reach the server",
    })
  );
  assert.equal(c.markers.length, 1);
  assert.equal(c.markers[0].label, "Car");
  assert.equal(c.markers[0].heading, 90);
  assert.deepEqual(c.trail, [[51.5, -0.1]]);
  assert.equal(c.note, "Cannot reach the server");
});

test("a bad time is dropped, the place is kept", () => {
  const c = parseMapContent(JSON.stringify({ markers: [{ lat: 1, lon: 2, at: "soon" }] }));
  assert.equal(c.markers[0].at, null);
});

test("moving and map colours are read safely", () => {
  const c = parseMapContent(JSON.stringify({ look: "light", markers: [{ lat: 1, lon: 2, moving: true }, { lat: 1, lon: 2 }] }));
  assert.equal(c.look, "light");
  assert.equal(c.markers[0].moving, true);
  assert.equal(c.markers[1].moving, false);
  assert.equal(parseMapContent(JSON.stringify({ look: "purple" })).look, "auto");
});

test("the map setting wins over Nexternel's look unless it is automatic", () => {
  assert.equal(mapIsDark("auto", true), true);
  assert.equal(mapIsDark("auto", false), false);
  assert.equal(mapIsDark("light", true), false);
  assert.equal(mapIsDark("dark", false), true);
});

test("facts and the time it was parked are read safely", () => {
  const c = parseMapContent(
    JSON.stringify({
      markers: [
        { lat: 1, lon: 2, parkedSince: "2026-12-30T22:14:00Z", facts: [{ label: "Speed", value: "30 mph" }, { label: "Empty", value: "" }, null, { label: 5, value: 6 }] },
        { lat: 1, lon: 2, parkedSince: "soon", facts: "x" },
      ],
    })
  );
  assert.equal(c.markers[0].parkedSince, "2026-12-30T22:14:00Z");
  assert.deepEqual(c.markers[0].facts, [{ label: "Speed", value: "30 mph" }]);
  assert.equal(c.markers[1].parkedSince, null);
  assert.deepEqual(c.markers[1].facts, []);
  assert.equal(c.markers[1].guard, null);
  assert.equal(parseMapContent(JSON.stringify({ markers: [{ lat: 1, lon: 2, guard: true }] })).markers[0].guard, true);
});
