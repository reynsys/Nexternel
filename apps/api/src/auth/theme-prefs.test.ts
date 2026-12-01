import assert from "node:assert/strict";
import test from "node:test";
import { defaultThemePrefs, parseThemePrefsInput, themePrefsFromDb } from "./theme-prefs.js";

const base = { mode: "dark", primary: "#1A73E8", skinId: "mui-dashboard" };

test("a chosen Look is saved, including one installed only on another server", () => {
  assert.equal(parseThemePrefsInput({ ...base, lookId: "glass" })?.lookId, "glass");
  assert.equal(parseThemePrefsInput({ ...base, lookId: "hud" })?.lookId, "hud");
});

test("prefs from before Looks get Glass for frosted panels over a background, else Standard", () => {
  assert.equal(themePrefsFromDb({ ...base, gradientId: "seascape", solidContentPanels: false }).lookId, "glass");
  assert.equal(themePrefsFromDb({ ...base, effectId: "snow" }).lookId, "glass");
  assert.equal(themePrefsFromDb({ ...base, gradientId: "seascape", solidContentPanels: true }).lookId, "standard");
  assert.equal(themePrefsFromDb({ ...base }).lookId, "standard");
  assert.equal(themePrefsFromDb(null).lookId, "standard");
});

test("a Look id that is not a short lowercase name is not stored", () => {
  assert.equal(parseThemePrefsInput({ ...base, lookId: "../../etc" })?.lookId, "standard");
});


test("animations are on unless turned off", () => {
  assert.equal(themePrefsFromDb({ ...base }).motion, true);
  assert.equal(parseThemePrefsInput({ ...base, motion: false })?.motion, false);
});

test("text size is one of the offered sizes, else normal; a Look font id is kept when well formed", () => {
  assert.equal(themePrefsFromDb({ ...base }).textSize, 100);
  assert.equal(parseThemePrefsInput({ ...base, textSize: 125 })?.textSize, 125);
  assert.equal(parseThemePrefsInput({ ...base, textSize: 400 })?.textSize, 100);
  assert.equal(parseThemePrefsInput({ ...base, lookFont: "michroma" })?.lookFont, "michroma");
  assert.equal(parseThemePrefsInput({ ...base, lookFont: "<b>" })?.lookFont, undefined);
});

test("a Look button style id is kept when well formed", () => {
  assert.equal(parseThemePrefsInput({ ...base, lookButtons: "style-two" })?.lookButtons, "style-two");
  assert.equal(parseThemePrefsInput({ ...base, lookButtons: "x y" })?.lookButtons, undefined);
});

test("wall display settings are kept within the offered choices", () => {
  assert.deepEqual(themePrefsFromDb({ ...base }).wall, { screen: false, textSize: 110, tabs: true, rotate: 0, light: true, autoscroll: true, start: null });
  assert.deepEqual(parseThemePrefsInput({ ...base, wall: { textSize: 125, tabs: false, rotate: 60, light: false, autoscroll: false, start: "abc-123" } })?.wall, {
    screen: false, textSize: 125, tabs: false, rotate: 60, light: false, autoscroll: false, start: "abc-123",
  });
  assert.equal(parseThemePrefsInput({ ...base, wall: { rotate: 3, start: "<x>" } })?.wall?.rotate, 0);
  assert.equal(parseThemePrefsInput({ ...base, wall: { start: "<x>" } })?.wall?.start, null);
});

test("the room menu is one of the offered places, else the dock", () => {
  assert.equal(themePrefsFromDb({ ...base }).roomNav, "dock");
  assert.equal(parseThemePrefsInput({ ...base, roomNav: "rail" })?.roomNav, "rail");
  assert.equal(parseThemePrefsInput({ ...base, roomNav: "x" })?.roomNav, "dock");
});

test("the colour set and Auto light/dark come back as saved (they were lost on reading back)", () => {
  const saved = parseThemePrefsInput({ ...base, autoMode: true, harmony: "custom", second: "#22D3EE", third: "#C57BC3", tint: "#7A7A7A" });
  const back = themePrefsFromDb(JSON.parse(JSON.stringify(saved)));
  assert.equal(back.autoMode, true);
  assert.equal(back.harmony, "custom");
  assert.equal(back.second, "#22D3EE");
  assert.equal(back.third, "#C57BC3");
  assert.equal(back.tint, "#7A7A7A");
});

test("new accounts and accounts without a main colour get the Turquoise theme as a whole", () => {
  for (const p of [defaultThemePrefs(), themePrefsFromDb({ mode: "light" })]) {
    assert.equal(p.primary, "#08B5C8");
    assert.equal(p.harmony, "custom");
    assert.equal(p.second, "#818CF8");
    assert.equal(p.third, "#87B1D3");
    assert.equal(p.tint, "#7A7A7A");
  }
});

test("colours from an older set of ready-made themes are replaced by Turquoise once; current ones stay", () => {
  const old = themePrefsFromDb({ ...base, primary: "#0EA5A0", harmony: "custom", second: "#BAE6FD", third: "#5FB3AE", tint: "#7A7A7A", gradientId: "glow-aurora", lookId: "glass", textSize: 110 });
  assert.equal(old.primary, "#08B5C8");
  assert.equal(old.second, "#818CF8");
  assert.equal(old.gradientId, "none");
  assert.equal(old.lookId, "glass");
  assert.equal(old.textSize, 110);
  assert.equal(old.themeSet, 2);
  const saved = parseThemePrefsInput({ ...base, primary: "#C2410C", harmony: "custom", second: "#C084FC" });
  assert.equal(saved?.themeSet, 2);
  const back = themePrefsFromDb(JSON.parse(JSON.stringify(saved)));
  assert.equal(back.primary, "#C2410C");
  assert.equal(back.second, "#C084FC");
});
