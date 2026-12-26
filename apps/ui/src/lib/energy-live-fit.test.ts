import assert from "node:assert/strict";
import { test } from "node:test";
import { liveIsLow, liveLowShowsDevices, liveNeedsPx } from "./energy-live-fit.ts";

const demo = { big: 2, small: 1, tiles: 2, home: true };

test("a phone or upright tablet panel is as tall as everything in it", () => {
  // Measured on screen: 1009 px at 360 wide, 843 px at 264 wide.
  assert.ok(liveNeedsPx(360, demo) >= 1009 && liveNeedsPx(360, demo) < 1050);
  assert.ok(liveNeedsPx(264, demo) >= 843 && liveNeedsPx(264, demo) < 920);
  assert.ok(liveNeedsPx(360, { ...demo, textScale: 1.25 }) > liveNeedsPx(360, demo));
});

test("a panel too low for everything puts the third source in the row of tiles", () => {
  assert.equal(liveIsLow(432, 292, demo), true); // computer
  assert.equal(liveIsLow(363, 244, demo), true); // tablet held sideways
  assert.equal(liveIsLow(432, 480, demo), false); // room for everything
});

test("a low panel never cuts a row in half: devices only when all of them fit", () => {
  const many = { big: 2, small: 2, tiles: 4, home: true, notice: true };
  assert.equal(liveLowShowsDevices(363, 244, demo), true);
  assert.equal(liveLowShowsDevices(453, 335, many), true);
  assert.equal(liveLowShowsDevices(384, 264, many), false);
  assert.equal(liveIsLow(384, 264, many), true); // the sources still show
});

test("other shapes stay as they are", () => {
  assert.equal(liveIsLow(700, 300, demo), false); // low and wide: tiles beside the triangles
  assert.equal(liveIsLow(340, 700, demo), false); // tall and narrow: under each other
  assert.equal(liveIsLow(250, 200, demo), false); // small: the circles alone
  assert.equal(liveIsLow(432, 200, demo), false); // no room for a row
  assert.equal(liveIsLow(432, 292, { ...demo, small: 0, tiles: 0 }), false); // nothing to put in it
});
