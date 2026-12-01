import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { checkUpdateFile, offerFile, offeredFile, readLatest, withdrawFile } from "./update-files.js";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });

/** A signed file the way scripts/sign.sh makes it: image + 160-byte trailer. */
function signed(board: string, version: string, size = 70_000, key = privateKey): Buffer {
  const img = Buffer.alloc(size, 7);
  img[0] = 0xe9;
  const head = Buffer.alloc(60);
  head.write("ZHSIG1\0\0", 0, "latin1");
  head.write(board, 8, "latin1");
  head.write(version, 40, "latin1");
  head.writeUInt32LE(img.length, 56);
  const sig = sign("sha256", Buffer.concat([img, head]), { key, dsaEncoding: "der" });
  const tr = Buffer.alloc(160);
  head.copy(tr);
  tr[60] = sig.length;
  sig.copy(tr, 61);
  return Buffer.concat([img, tr]);
}

test("a genuine file for this board, newer: taken", () => {
  assert.equal(checkUpdateFile(signed("wroom32-ch340", "2.7.7"), "wroom32-ch340", "2.7.7", "2.7.6", publicKey), null);
});

test("files that are not right are refused, with the reason", () => {
  assert.equal(checkUpdateFile(signed("devkitc-32u", "2.7.7"), "wroom32-ch340", "2.7.7", "2.7.6", publicKey), "This update is for a different kind of board.");
  assert.equal(checkUpdateFile(signed("wroom32-ch340", "2.7.6"), "wroom32-ch340", "2.7.6", "2.7.6", publicKey), "This update is not newer than the version on the device.");
  assert.equal(checkUpdateFile(signed("wroom32-ch340", "2.7.7"), "wroom32-ch340", "2.7.8", "2.7.6", publicKey), "The file is version 2.7.7, not 2.7.8.");
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  assert.equal(checkUpdateFile(signed("wroom32-ch340", "2.7.7", 70_000, other), "wroom32-ch340", "2.7.7", "2.7.6", publicKey), "This update is not signed by Zherodius.");
  const f = signed("wroom32-ch340", "2.7.7");
  f[100] ^= 1;
  assert.equal(checkUpdateFile(f, "wroom32-ch340", "2.7.7", "2.7.6", publicKey), "This update is not signed by Zherodius.");
  assert.equal(checkUpdateFile(Buffer.alloc(1000), "wroom32-ch340", "2.7.7", "2.7.6", publicKey), "This is not a Zherodius update file.");
});

test("the real key: a file signed with another key is refused", () => {
  assert.equal(checkUpdateFile(signed("wroom32-ch340", "2.7.7"), "wroom32-ch340", "2.7.7", "2.7.6"), "This update is not signed by Zherodius.");
});

test("the newest version: zherodius.com first, GitHub when that does not answer", async () => {
  const asked: string[] = [];
  const f = (async (u: string) => {
    asked.push(u);
    if (u.startsWith("https://zherodius.com/")) throw new Error("no answer");
    return new Response(JSON.stringify({ version: "2.7.7", url: "https://zherodius.com/updates/a.bin", url2: "https://github.com/x/a.bin", notes: "n" }));
  }) as typeof fetch;
  const l = await readLatest("wroom32-ch340", f);
  assert.deepEqual(asked, ["https://zherodius.com/updates/wroom32-ch340.json", "https://github.com/reynsys/Zherodius/releases/latest/download/wroom32-ch340.json"]);
  assert.deepEqual(l, { version: "2.7.7", urls: ["https://zherodius.com/updates/a.bin", "https://github.com/x/a.bin"], notes: "n" });
});

test("a passed-on file: under a one-off name, gone when withdrawn or after 15 minutes", () => {
  const name = offerFile(Buffer.from("x"), 1000);
  assert.match(name, /^[0-9a-f]{32}\.bin$/);
  assert.equal(offeredFile(name, 2000)?.toString(), "x");
  assert.equal(offeredFile(name, 1000 + 15 * 60_000 + 1), null);
  withdrawFile(name);
  assert.equal(offeredFile(name, 2000), null);
});
