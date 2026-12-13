import { test } from "node:test";
import assert from "node:assert/strict";
import { __testing, playingNow, recentlyStopped, startPlay, stopPlay, wasStopped } from "./players.js";
import { subscribeChanges } from "../live/changes.js";

const station = { uuid: "11111111-1111-1111-1111-111111111111", name: "Test FM" };

test("a play is listed while it sends sound, and leaves the list when it ends", () => {
  __testing.reset();
  const end = startPlay({ id: "play-aaaa-1", screen: "Kitchen", station }, () => undefined);
  assert.deepEqual(playingNow().map((p) => [p.id, p.screen, p.station.name]), [["play-aaaa-1", "Kitchen", "Test FM"]]);
  end();
  end();
  assert.equal(playingNow().length, 0);
});

test("the sound fetched again after a drop keeps the play listed, with its start time", () => {
  __testing.reset();
  const first = startPlay({ id: "play-bbbb-1", screen: "Hall", station }, () => undefined);
  const since = playingNow()[0]!.since;
  const second = startPlay({ id: "play-bbbb-1", screen: "Hall", station }, () => undefined);
  first();
  assert.equal(playingNow().length, 1);
  assert.equal(playingNow()[0]!.since, since);
  second();
  assert.equal(playingNow().length, 0);
});

test("stopping from another screen ends the sound, and the play may not start again", () => {
  __testing.reset();
  let closed = 0;
  const topics: string[] = [];
  const unsub = subscribeChanges((e) => topics.push(e.topic));
  const end = startPlay({ id: "play-cccc-1", screen: "Tablet", station }, () => closed++);
  assert.equal(stopPlay("play-cccc-1"), true);
  assert.equal(closed, 1);
  end();
  assert.equal(playingNow().length, 0);
  assert.equal(wasStopped("play-cccc-1"), true);
  assert.deepEqual(recentlyStopped(), ["play-cccc-1"]);
  assert.ok(topics.includes("radio-playing"));
  assert.equal(stopPlay("play-cccc-1"), false);
  unsub();
});
