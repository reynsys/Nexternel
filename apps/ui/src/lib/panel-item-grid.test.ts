import assert from "node:assert/strict";
import test from "node:test";
import { itemTilesFit, itemTilesLayout, itemsOnNarrowScreen } from "./panel-item-grid.ts";

test("one item is always a tile", () => {
  assert.equal(itemTilesFit({ count: 1, width: 40, height: 40 }), true);
});

test("three readings in a wide panel fit as tiles", () => {
  // Hallway Monitor at laptop size: about 620 × 160 inside the panel.
  assert.equal(itemTilesFit({ count: 3, width: 620, height: 160 }), true);
});

test("three readings in a phone-sized panel become a list", () => {
  assert.equal(itemTilesFit({ count: 3, width: 150, height: 120 }), false);
});

test("many readings wrap onto rows while they fit, then list", () => {
  assert.equal(itemTilesFit({ count: 6, width: 400, height: 200 }), true); // 3 × 2
  assert.equal(itemTilesFit({ count: 9, width: 400, height: 200 }), false); // would need 3 rows
});

test("stacked readings need room for every row", () => {
  assert.equal(itemTilesFit({ count: 3, width: 300, height: 290, direction: "down" }), true);
  assert.equal(itemTilesFit({ count: 3, width: 300, height: 200, direction: "down" }), false);
});

test("unmeasured panels keep tiles until a size is known", () => {
  assert.equal(itemTilesFit({ count: 4, width: 0, height: 0 }), true);
});

test("short panels keep their readings side by side as compact tiles before turning into a list", () => {
  // Air Quality on a 1280-wide wall display: 676 × 60 inside the panel.
  assert.equal(itemTilesLayout({ count: 3, width: 676, height: 60 }), "compact");
  assert.equal(itemTilesLayout({ count: 3, width: 1005, height: 115 }), "tiles");
  assert.equal(itemTilesLayout({ count: 3, width: 150, height: 60 }), "list");
});

test("narrow screens: a few items are tiles, more are a list with every row", () => {
  const phone = (count: number, controls = false) => itemsOnNarrowScreen({ count, rowPx: 316, controls });
  assert.deepEqual([1, 2, 3, 6].map((n) => phone(n)), ["tiles", "tiles", "list", "list"]);
  assert.deepEqual([1, 3, 4].map((n) => phone(n, true)), ["tiles", "tiles", "list"]);
  assert.equal(itemsOnNarrowScreen({ count: 6, rowPx: 726, controls: false }), "tiles");
  assert.equal(itemsOnNarrowScreen({ count: 7, rowPx: 726, controls: false }), "list");
});
