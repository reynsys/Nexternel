import { test } from "node:test";
import assert from "node:assert/strict";
import { __testing, chooseSpeaker, playStation, radioState, readSound, screenGone, screenHere, setSleep, speakerSays, stopRadio, tidyScreens } from "./shared.js";
import { subscribeChanges } from "../live/changes.js";
import { changeTopicFor } from "../live/changes.js";
import type { RadioStation } from "./directory.js";

const st = (uuid: string, name: string) => ({ uuid, name, url: "https://radio.example/s", logo: "", country: "", countryCode: "", place: "", language: "", tags: "", codec: "MP3", bitrate: 128 }) as unknown as RadioStation;
const A = st("11111111-1111-1111-1111-111111111111", "One FM");
const living = { id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", name: "Living Room" };
const TABLET = "tablet-screen-1";
const LAPTOP = "laptop-screen-1";
const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";

test("one radio: the first Play chooses the screen that pressed it; after that every screen is a remote", async () => {
  __testing.reset();
  await screenHere(TABLET, living, firefox);
  await screenHere(LAPTOP, null, firefox);
  await playStation(A, TABLET);
  let { radio, screens } = await radioState();
  assert.equal(radio.speaker, TABLET);
  assert.equal(radio.status, "starting");
  assert.deepEqual(screens.map((s) => s.name), ["Firefox on Linux", "Living Room"]);
  // Play pressed on the laptop: the sound stays in the Living Room.
  await playStation(A, LAPTOP);
  ({ radio } = await radioState());
  assert.equal(radio.speaker, TABLET);
  // Only the speaker says how it goes.
  assert.equal(await speakerSays(LAPTOP, "playing"), false);
  assert.equal(await speakerSays(TABLET, "playing"), true);
  ({ radio } = await radioState());
  assert.equal(radio.status, "playing");
  assert.ok(radio.since);
  await stopRadio();
  ({ radio } = await radioState());
  assert.equal(radio.status, "stopped");
  assert.equal(radio.speaker, TABLET, "the chosen speaker is kept");
});

test("Play on moves the sound; a closed speaker is said, and Play then uses the screen that pressed it", async () => {
  __testing.reset();
  await screenHere(TABLET, living, firefox);
  await screenHere(LAPTOP, null, firefox);
  await playStation(A, TABLET);
  assert.equal(await chooseSpeaker(LAPTOP), true);
  let { radio } = await radioState();
  assert.equal(radio.speaker, LAPTOP);
  assert.equal(radio.status, "starting");
  assert.equal(await chooseSpeaker("not-open-screen"), false);
  __testing.age(LAPTOP, 120_000);
  tidyScreens();
  ({ radio } = await radioState());
  assert.equal(radio.status, "speakerGone");
  await playStation(A, TABLET);
  ({ radio } = await radioState());
  assert.equal(radio.speaker, TABLET);
  // A speaker screen that closes is noticed at once.
  await speakerSays(TABLET, "playing");
  screenGone(TABLET);
  ({ radio } = await radioState());
  assert.equal(radio.status, "speakerGone");
});

test("a speaker that does not start within 20 s is said on every screen", async () => {
  __testing.reset();
  await screenHere(TABLET, living, firefox);
  await playStation(A, TABLET);
  __testing.askedAgo(25_000);
  tidyScreens();
  const { radio } = await radioState();
  assert.equal(radio.status, "speakerGone");
});

test("two screens in one Area are told apart; changes are announced as radio-state", async () => {
  __testing.reset();
  const topics: string[] = [];
  const unsub = subscribeChanges((e) => topics.push(e.topic));
  await screenHere(TABLET, living, firefox);
  await screenHere(LAPTOP, living, "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
  const { screens } = await radioState();
  assert.deepEqual(screens.map((s) => s.name).sort(), ["Living Room · Chrome on Android", "Living Room · Firefox on Linux"]);
  assert.ok(topics.includes("radio-state"));
  unsub();
});

test("sleep timer and sound settings are checked", async () => {
  __testing.reset();
  await setSleep(30);
  let { radio } = await radioState();
  assert.ok(radio.sleepAt && Date.parse(radio.sleepAt) > Date.now() + 29 * 60_000);
  await setSleep(0);
  ({ radio } = await radioState());
  assert.equal(radio.sleepAt, null);
  assert.equal(readSound({ gains: [1, 2, 3] }), null);
  assert.deepEqual(readSound({ preset: "Jazz", gains: [99, 0, 0, 0, -99], balance: 5 })?.gains, [12, 0, 0, 0, -12]);
});

test("radio Play/Stop/here are not announced as a change of My stations", () => {
  assert.equal(changeTopicFor("POST", "/api/v1/radio/control"), null);
  assert.equal(changeTopicFor("POST", "/api/v1/radio/here"), null);
  assert.equal(changeTopicFor("POST", "/api/v1/radio/stations"), "radio");
});
