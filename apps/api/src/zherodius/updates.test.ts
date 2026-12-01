import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { UpdateItem, UpdateStep } from "../devices/board-updates.js";
import { createZherodiusConnections, type Pairing } from "./connections.js";
import { hex, x25519Key } from "./line-crypto.js";
import { compareVersions, pairDevice } from "./line.js";
import { PretendDevice } from "./pretend-device.js";
import { createZherodiusUpdater, zherodiusBoardStatus } from "./updates.js";

const device = new PretendDevice();
const hub = x25519Key();
let run = 0;

before(async () => {
  await device.start();
  device.pairingCode = "7KQ2M9XD";
  await pairDevice({ address: device.address, linePort: device.linePort, code: "7KQ2M9XD", hub, hubName: "Nexternel" });
  device.pairingCode = null;
});
after(() => device.stop());

const waitFor = async (check: () => boolean, ms = 3000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** The pretend device on `version`, with `available` on the update server; a connection to it. */
async function setup(version: string, available: string) {
  run += 1;
  device.version = version;
  device.info = { ...device.info, version };
  device.knowsUpdates = compareVersions(version, "1.12.1") >= 0;
  device.available = available;
  device.availableNotes = "Pages open faster.";
  device.newVersionFails = false;
  device.update = { latest: "", notes: "", state: "idle", progress: 0, message: "", trying: false };
  const told: { latest: string; notes: string }[] = [];
  const pairing: Pairing = {
    deviceId: `dev-${run}`,
    deviceName: "Garden Relays",
    deviceSlug: "zherodius-zh-test-0001",
    serial: device.serial,
    address: device.address,
    deviceKey: hex(device.key.pub),
    cfg: null,
    hubName: "Nexternel",
  };
  const conns = createZherodiusConnections({
    hubKey: async () => hub,
    listPairings: async () => [pairing],
    itemsOf: async () => new Map(),
    syncItems: async () => new Map(),
    saveSeen: () => {},
    hubName: async () => "Nexternel",
    saveHubName: () => {},
    findAddress: async () => null,
    path: { reportItem: () => {}, deviceOnline: () => {}, deviceOffline: () => {}, deviceHeard: () => {} },
    logActivity: () => {},
    updateReady: (u) => told.push({ latest: u.latest, notes: u.notes }),
    retryMs: [20],
    linePort: device.linePort,
  });
  await conns.add(pairing);
  const update = createZherodiusUpdater({ conn: conns, pollMs: 10, checkMs: 2000, installMs: 2000, backMs: 2000, keptMs: 2000 });
  const item: UpdateItem = { deviceId: pairing.deviceId, name: "Garden Relays", kind: "zherodius", step: "waiting", message: "", startedAt: null, finishedAt: null, logId: null };
  const steps: { step: UpdateStep; message: string }[] = [];
  const go = () => update(item, { step: (s, m) => steps.push({ step: s, message: m }), log: [] });
  return { conns, pairing, told, go, steps };
}

test("an update from Nexternel: the device checks, installs, restarts and comes back on the new version", async () => {
  const { conns, pairing, go, steps } = await setup("1.12.1", "1.12.2");
  const result = await go();
  assert.deepEqual(result, { step: "done", message: "Updated to Zherodius 1.12.2." });
  assert.equal(conns.hello(pairing.deviceId)?.version, "1.12.2");
  assert.deepEqual([...new Set(steps.map((s) => s.step))], ["preparing", "sending", "restarting"]);
  assert.ok(steps.some((s) => /50% downloaded and checked/.test(s.message)));
  conns.stop();
});

test("a new version that does not start properly: the device went back by itself, and the owner is told", async () => {
  const { conns, go } = await setup("1.12.1", "1.12.2");
  device.newVersionFails = true;
  const result = await go();
  assert.equal(result.step, "failed");
  assert.equal(result.message, "Zherodius 1.12.2 did not start properly; Garden Relays went back to 1.12.1.");
  conns.stop();
});

test("nothing newer: already up to date, nothing installed", async () => {
  const { conns, go } = await setup("1.12.1", "");
  assert.deepEqual(await go(), { step: "done", message: "Already up to date (Zherodius 1.12.1)." });
  assert.equal(device.version, "1.12.1");
  assert.equal(device.update.state, "idle");
  conns.stop();
});

test("a device too old to be updated from Nexternel: it says where to update it instead", async () => {
  const { conns, go } = await setup("1.11.9", "1.12.2");
  const result = await go();
  assert.equal(result.step, "failed");
  assert.match(result.message, /runs Zherodius 1\.11\.9, which can't be updated from Nexternel yet\. Update it once on its own page \(Firmware\)/);
  conns.stop();
});

test("the version the device found is noted with its notes, and told once", async () => {
  const { conns, pairing, told } = await setup("1.12.1", "1.12.2");
  await conns.askUpdate(pairing.deviceId, "check");
  await waitFor(() => conns.updateOf(pairing.deviceId)?.latest === "1.12.2");
  assert.deepEqual(conns.updateOf(pairing.deviceId), { latest: "1.12.2", notes: "Pages open faster." });
  device.notify();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(told, [{ latest: "1.12.2", notes: "Pages open faster." }]);
  conns.stop();
});

test("the Devices list: an update waiting, up to date, or too old to update from Nexternel", () => {
  const base = { deviceId: "d1", name: "Garden Relays", connected: true, recentDrops: 0 };
  const waiting = zherodiusBoardStatus({ ...base, version: "1.12.1", update: { latest: "1.12.2", notes: "Pages open faster." } });
  assert.equal(waiting.updateState, "update");
  assert.equal(waiting.updateReason, "Zherodius 1.12.2 is ready (it runs 1.12.1)");
  assert.equal(waiting.updateNotes, "Pages open faster");
  assert.equal(zherodiusBoardStatus({ ...base, version: "1.12.2", update: { latest: "1.12.2", notes: "" } }).updateState, "current");
  assert.equal(zherodiusBoardStatus({ ...base, version: "1.11.9", update: null }).updateState, "own-page");
  assert.equal(compareVersions("1.11.10", "1.11.9"), 1);
});

/* ---------- Nexternel as safety net (Zherodius 2.7.6+) ---------- */

/** A Nexternel download that always works and gives a file it takes for genuine. */
function fakeFiles(version: string, checkSays: string | null = null) {
  const used: string[] = [];
  return {
    used,
    files: {
      readLatest: async (boardId: string) => {
        used.push(`latest ${boardId}`);
        return { version, urls: ["https://zherodius.com/updates/f.bin"], notes: "" };
      },
      download: async (urls: string[]) => {
        used.push(`download ${urls[0]}`);
        return Buffer.alloc(70_000);
      },
      check: () => checkSays,
    },
  };
}

async function setupNet(version: string, available: string, files: ReturnType<typeof fakeFiles>["files"]) {
  const s = await setup(version, available);
  const update = createZherodiusUpdater({ conn: s.conns, files, port: 8080, pollMs: 10, checkMs: 2000, installMs: 2000, backMs: 2000, keptMs: 2000 });
  const item: UpdateItem = { deviceId: s.pairing.deviceId, name: "Garden Relays", kind: "zherodius", step: "waiting", message: "", startedAt: null, finishedAt: null, logId: null };
  const log: string[] = [];
  return { ...s, log, go: () => update(item, { step: (st, m) => s.steps.push({ step: st, message: m }), log }) };
}

test("the device cannot download the update: Nexternel downloads it and passes it on", async () => {
  device.boardId = "wroom32-ch340";
  const f = fakeFiles("2.7.7");
  const { conns, pairing, go, log } = await setupNet("2.7.6", "2.7.7", f.files);
  device.downloadFails = "Could not download the update. Try again.";
  try {
    const result = await go();
    assert.deepEqual(result, { step: "done", message: "Updated to Zherodius 2.7.7 (downloaded through Nexternel)." });
    assert.equal(conns.hello(pairing.deviceId)?.version, "2.7.7");
    assert.deepEqual(f.used, ["latest wroom32-ch340", "download https://zherodius.com/updates/f.bin"]);
    const p = device.passedOn.at(-1)!;
    assert.equal(p.port, 8080);
    assert.equal(p.version, "2.7.7");
    assert.match(p.path, /^\/api\/v1\/zherodius\/update-file\/[0-9a-f]{32}\.bin$/);
    assert.ok(log.some((l) => /could not download it itself \(Could not download the update\. Try again\)/.test(l)));
  } finally {
    device.downloadFails = "";
    device.boardId = "";
    conns.stop();
  }
});

test("the device cannot reach its update servers: Nexternel looks and passes the update on", async () => {
  device.boardId = "wroom32-ch340";
  const f = fakeFiles("2.7.7");
  const { conns, go } = await setupNet("2.7.6", "2.7.7", f.files);
  device.checkFails = "Could not reach the update servers (zherodius.com, GitHub).";
  try {
    assert.deepEqual(await go(), { step: "done", message: "Updated to Zherodius 2.7.7 (downloaded through Nexternel)." });
  } finally {
    device.checkFails = "";
    device.boardId = "";
    conns.stop();
  }
});

test("a file the device refused is not passed on again", async () => {
  device.boardId = "wroom32-ch340";
  const f = fakeFiles("2.7.7");
  const { conns, go } = await setupNet("2.7.6", "2.7.7", f.files);
  device.downloadFails = "This update is not signed by Zherodius, so it was not installed.";
  try {
    const result = await go();
    assert.equal(result.step, "failed");
    assert.match(result.message, /not signed by Zherodius/);
    assert.deepEqual(f.used, []);
  } finally {
    device.downloadFails = "";
    device.boardId = "";
    conns.stop();
  }
});

test("a file Nexternel does not take for genuine is never passed on", async () => {
  device.boardId = "wroom32-ch340";
  const f = fakeFiles("2.7.7", "This update is not signed by Zherodius.");
  const { conns, go } = await setupNet("2.7.6", "2.7.7", f.files);
  device.downloadFails = "The download stopped. Try again.";
  const before = device.passedOn.length;
  try {
    const result = await go();
    assert.equal(result.step, "failed");
    assert.equal(result.message, "Nexternel downloaded Zherodius 2.7.7, but it was not taken: This update is not signed by Zherodius. Garden Relays still runs 2.7.6.");
    assert.equal(device.passedOn.length, before);
  } finally {
    device.downloadFails = "";
    device.boardId = "";
    conns.stop();
  }
});

test("a device before 2.7.6 cannot take an update from Nexternel: the failure is told as before", async () => {
  device.boardId = "";
  const f = fakeFiles("2.7.6");
  const { conns, go } = await setupNet("2.7.5", "2.7.6", f.files);
  device.downloadFails = "Could not download the update. Try again.";
  try {
    const result = await go();
    assert.equal(result.message, "Could not install Zherodius 2.7.6: Could not download the update. Try again.. Garden Relays still runs 2.7.5.");
    assert.deepEqual(f.used, []);
  } finally {
    device.downloadFails = "";
    conns.stop();
  }
});
