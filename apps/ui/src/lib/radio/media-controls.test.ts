import assert from "node:assert/strict";
import test from "node:test";
import { mediaLines } from "./media-controls";
import { __testing, stationBeside } from "./player";
import type { RadioStation } from "../../api";

const st = (uuid: string) => ({ uuid, name: uuid }) as RadioStation;
const mine = [st("a"), st("b"), st("c")];

test("Next and Previous go round My stations", () => {
  assert.equal(stationBeside(mine, st("a"), 1)?.uuid, "b");
  assert.equal(stationBeside(mine, st("c"), 1)?.uuid, "a");
  assert.equal(stationBeside(mine, st("a"), -1)?.uuid, "c");
  assert.equal(stationBeside(mine, st("not in the list"), 1)?.uuid, "a");
  assert.equal(stationBeside(mine, st("not in the list"), -1)?.uuid, "c");
  assert.equal(stationBeside([], st("a"), 1), null);
});

test("the car shows the song over the station, or the station alone", () => {
  assert.deepEqual(mediaLines("City Radio", "Singer - Song", false), { title: "Singer - Song", line: "City Radio" });
  assert.deepEqual(mediaLines("City Radio", "", false), { title: "City Radio", line: "" });
  assert.deepEqual(mediaLines("City Radio", "Singer - Song", true), { title: "City Radio", line: "Station not answering" });
});

test("volume: silent at 0, full at 100, always rising", () => {
  assert.equal(__testing.volumeGain(0), 0);
  assert.equal(__testing.volumeGain(100), 1);
  for (let v = 1; v <= 100; v++) assert.ok(__testing.volumeGain(v) > __testing.volumeGain(v - 1));
});
