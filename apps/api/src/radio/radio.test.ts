import { test } from "node:test";
import assert from "node:assert/strict";
import { IcyStrip, firstPlaylistUrl, isHlsPlaylist, isPlaylistType, looksLikePlaylist, readStreamTitle, soundType } from "./icy.js";
import { isPublicAddress, readOutsideUrl } from "./fetch-outside.js";
import { toStation } from "./directory.js";
import { pictureType } from "./logo.js";
import { readGains } from "./store.js";
import { noteTitle, nowPlaying } from "./stream.js";

function metaBlock(text: string): Buffer {
  const body = Buffer.from(text, "utf8");
  const len = Math.ceil(body.length / 16);
  const padded = Buffer.alloc(len * 16);
  body.copy(padded);
  return Buffer.concat([Buffer.from([len]), padded]);
}

test("the song is taken out of the sound, and only the sound goes on", async () => {
  const titles: string[] = [];
  const strip = new IcyStrip(4, (t) => titles.push(t));
  const out: Buffer[] = [];
  strip.on("data", (c: Buffer) => out.push(c));
  const stream = Buffer.concat([
    Buffer.from("AAAA"),
    metaBlock("StreamTitle='Artist - Song';"),
    Buffer.from("BBBB"),
    Buffer.from([0]),
    Buffer.from("CCCC"),
    metaBlock("StreamTitle='Other - Tune';StreamUrl='';"),
    Buffer.from("DD"),
  ]);
  // Arrives in awkward pieces, as from the internet.
  for (let i = 0; i < stream.length; i += 3) strip.write(stream.subarray(i, i + 3));
  strip.end();
  await new Promise((r) => strip.on("end", r));
  assert.equal(Buffer.concat(out).toString(), "AAAABBBBCCCCDD");
  assert.deepEqual(titles, ["Artist - Song", "Other - Tune"]);
});

test("song titles: tidy, and empty when the station sends none", () => {
  assert.equal(readStreamTitle(Buffer.from("StreamTitle='  A   -  B ';\0\0")), "A - B");
  assert.equal(readStreamTitle(Buffer.from("StreamUrl='x';")), "");
});

test("playlists lead to the stream; HLS is not one stream", () => {
  assert.equal(firstPlaylistUrl("[playlist]\nNumberOfEntries=1\nFile1=http://s.example/live\n"), "http://s.example/live");
  assert.equal(firstPlaylistUrl("#EXTM3U\n#EXTINF:-1,Radio\nhttps://s.example/a.mp3\n"), "https://s.example/a.mp3");
  assert.equal(firstPlaylistUrl("nothing"), null);
  assert.equal(isHlsPlaylist("#EXTM3U\n#EXT-X-TARGETDURATION:6\n"), true);
  assert.equal(isPlaylistType("audio/x-mpegurl"), true);
  assert.equal(isPlaylistType("audio/x-scpls"), true);
  assert.equal(isPlaylistType("audio/mpeg"), false);
  assert.equal(looksLikePlaylist(Buffer.from("[playlist]\n")), true);
  assert.equal(looksLikePlaylist(Buffer.from([0xff, 0xfb, 0x90, 0x00])), false);
});

test("sound types the screens understand", () => {
  assert.equal(soundType("audio/aacp"), "audio/aac");
  assert.equal(soundType("audio/mpeg; charset=x"), "audio/mpeg");
  assert.equal(soundType("application/ogg"), "audio/ogg");
  assert.equal(soundType("text/html"), null);
});

test("only addresses on the internet: never inside the home", () => {
  for (const ip of ["192.168.50.1", "10.0.0.5", "127.0.0.1", "172.20.1.1", "169.254.1.1", "::1", "fe80::1", "fd00::1", "::ffff:192.168.1.1", "0.0.0.0"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "91.98.74.244", "2a01:4f8::1"]) assert.equal(isPublicAddress(ip), true, ip);
  assert.equal(readOutsideUrl("http://192.168.50.10/x"), null);
  assert.equal(readOutsideUrl("http://nexternel.local/x"), null);
  assert.equal(readOutsideUrl("http://localhost:4000/"), null);
  assert.equal(readOutsideUrl("file:///etc/passwd"), null);
  assert.equal(readOutsideUrl("http://user:pw@radio.example/"), null);
  assert.ok(readOutsideUrl("https://icecast.radiofrance.fr/fip-midfi.mp3"));
});

test("stations from the world list: HLS and unknown sound left out, details tidied", () => {
  const base = { stationuuid: "96062a7b-0601-11e8-ae97-52543be04c81", name: " FIP ", url_resolved: "http://x.example/fip.mp3", countrycode: "fr", codec: "MP3", bitrate: 128 };
  assert.deepEqual(toStation(base), {
    uuid: base.stationuuid,
    name: "FIP",
    url: "http://x.example/fip.mp3",
    logo: "",
    country: "France",
    countryCode: "FR",
    place: "",
    language: "",
    tags: "",
    codec: "MP3",
    bitrate: 128,
  });
  assert.equal(toStation({ ...base, hls: 1 }), null);
  assert.equal(toStation({ ...base, codec: "WMA" }), null);
  assert.equal(toStation({ ...base, codec: "UNKNOWN" })?.codec, "");
});

test("logos: only real pictures, never SVG", () => {
  assert.equal(pictureType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(pictureType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>')), null);
});

test("equaliser settings: five bands within ±12 dB", () => {
  assert.deepEqual(readGains([1, -20, 3.14, 0, 12]), [1, -12, 3.1, 0, 12]);
  assert.equal(readGains([1, 2, 3]), null);
  assert.equal(readGains([1, 2, 3, 4, "5"]), null);
});

test("now playing and recent songs", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  noteTitle(id, "One");
  noteTitle(id, "Two");
  noteTitle(id, "Two");
  noteTitle(id, "");
  assert.equal(nowPlaying(id).title, "");
  assert.deepEqual(nowPlaying(id).recent.map((r) => r.title), ["Two", "One"]);
});
