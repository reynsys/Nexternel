import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { fromShown, readingNumber, roomDegrees, shownText, shownUnit, toShown } from "./degrees.js";
import { homeFormatOfZone, setHomeFormat } from "./home-format.js";
import { statusReason, defaultStatusLimits } from "./status-light.js";

const uk = homeFormatOfZone("Europe/London");
const inF = () => setHomeFormat({ ...uk, temperature: "°F" });
afterEach(() => setHomeFormat(uk));

test("the United States starts with °F, others with °C", () => {
  assert.equal(homeFormatOfZone("America/New_York").temperature, "°F");
  for (const z of ["Europe/London", "America/Toronto", "America/Sao_Paulo", "Asia/Tokyo"]) assert.equal(homeFormatOfZone(z).temperature, "°C");
});

test("a °C home sees °C, also from a °F sensor", () => {
  assert.equal(shownText(21.5, { unit: "°C" }), "21.5 °C");
  assert.equal(shownText(212, { unit: "°F" }), "100 °C");
});

test("a °F home sees °F; other units stay", () => {
  inF();
  assert.equal(shownText(21.5, { unit: "°C" }), "70.7 °F");
  assert.equal(shownText(-40, { unit: "C" }), "-40 °F");
  assert.equal(shownText(640, { unit: "ppm" }), "640 ppm");
  assert.equal(shownUnit({ unit: null }), "");
  assert.equal(toShown(300, { unit: "K" }), 300);
});

test("a dose rate has two digits, other readings as before (Rey 01/01/2027)", () => {
  for (const unit of ["µSv/h", "μSv/h"]) assert.deepEqual([0.2, 0.25, 1].map((v) => readingNumber(v, unit)), ["0.20", "0.25", "1.00"]);
  assert.deepEqual([21, 21.46].map((v) => readingNumber(v, "°C")), ["21", "21.5"]);
  assert.equal(readingNumber(31, "CPM"), "31");
  assert.equal(readingNumber(0.25, null), "0.3");
});

test("a difference has no 32 added", () => {
  inF();
  assert.equal(shownText(2, { unit: "°C", difference: true }), "3.6 °F");
  assert.equal(fromShown(3.6, { unit: "°C", difference: true }), 2);
});

test("a typed number comes back as typed", () => {
  inF();
  for (let f = -40; f <= 250; f += 0.5) assert.equal(toShown(fromShown(f, { unit: "°C" }), { unit: "°C" }), f);
});

test("every whole °F can be set on heating that takes half °C", () => {
  inF();
  for (let f = 50; f <= 86; f++) assert.equal(roomDegrees(Math.round(fromShown(f, { unit: "°C" }) * 2) / 2), f);
});

test("limits: the words follow the home, the starting limits the sensor", () => {
  assert.equal(defaultStatusLimits("temperature", "°F")?.alertHigh, 80.6);
  assert.equal(defaultStatusLimits("temperature", "°C")?.alertHigh, 27);
  assert.equal(statusReason(82, defaultStatusLimits("temperature", "°F")!, "alert", { unit: "°F" }), "above 27 °C");
  inF();
  assert.equal(statusReason(28, { alertHigh: 25 }, "alert", { unit: "°C" }), "above 77 °F");
});
