/**
 * Updating one Zherodius device from Nexternel (a step of the shared board updates, devices/board-updates.ts).
 * The device does the real work, exactly as from its own Firmware page: it looks for the newest version for
 * its board, downloads it from the internet, takes it only when it is signed by Zherodius, made for this
 * board and newer, restarts into it, and goes back to the old version by itself if the new one does not
 * start properly. Nexternel asks over the direct line and watches: the download, the restart, the device
 * back with the new version, and the new version kept.
 * When the device cannot download the update itself (Zherodius 2.7.6+), Nexternel downloads it, checks it and passes
 * it on over its own network (update-files.ts); the device checks it again and installs it the same way.
 */
import type { BoardUpdater, BoardStatus } from "../devices/board-updates.js";
import type { ZherodiusConnections } from "./connections.js";
import { updatesFromHub } from "./connections.js";
import { compareVersions, type DeviceUpdate, type Hello } from "./line.js";
import {
  checkUpdateFile,
  downloadUpdate,
  offerFile,
  pagePort,
  PASS_ON_FROM,
  readLatest,
  UPDATE_FILE_PATH,
  withdrawFile,
  type Latest,
} from "./update-files.js";

/** Nexternel's own download (update-files.ts); tests give their own. */
export type UpdateFiles = {
  readLatest(boardId: string): Promise<Latest>;
  download(urls: string[]): Promise<Buffer>;
  check(file: Buffer, boardId: string, version: string, running: string): string | null;
};
const realFiles: UpdateFiles = { readLatest: (b) => readLatest(b), download: (u) => downloadUpdate(u), check: checkUpdateFile };

/** The device refused the file itself: passing the same file on would not help. */
const REFUSED = /signed|different kind|damaged|not newer|too big|not a Zherodius/i;

export type UpdaterDeps = {
  conn: Pick<ZherodiusConnections, "isOpen" | "hello" | "askUpdate" | "updateOf" | "passUpdate">;
  files?: UpdateFiles;
  /** The port devices reach Nexternel's page server on. */
  port?: number;
  /** How often to look while waiting. */
  pollMs?: number;
  /** How long the check, the download, the restart and the trial may each take. */
  checkMs?: number;
  installMs?: number;
  backMs?: number;
  keptMs?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Find and fix things." from the device's notes, for after a colon in a sentence. */
function notesWords(notes: string): string {
  return notes.trim().replace(/[.\s]+$/, "");
}

export function createZherodiusUpdater(d: UpdaterDeps): BoardUpdater {
  const pollMs = d.pollMs ?? 2_000;
  const checkMs = d.checkMs ?? 60_000;
  const installMs = d.installMs ?? 5 * 60_000;
  const backMs = d.backMs ?? 4 * 60_000;
  const keptMs = d.keptMs ?? 4 * 60_000;
  const files = d.files ?? realFiles;

  /** Ask again and again until `done` says so (null: the time ran out or the line closed). */
  async function waitFor(id: string, ms: number, done: (u: DeviceUpdate) => boolean, each?: (u: DeviceUpdate) => void): Promise<DeviceUpdate | null> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (!d.conn.isOpen(id)) return null;
      try {
        const u = await d.conn.askUpdate(id);
        each?.(u);
        if (done(u)) return u;
      } catch {
        if (!d.conn.isOpen(id)) return null;
      }
      await sleep(pollMs);
    }
    return null;
  }

  /** Wait until the line is open again; gives what the device said when it opened (null: not back in time). */
  async function back(id: string, ms: number): Promise<Hello | null> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const h = d.conn.isOpen(id) ? d.conn.hello(id) : null;
      if (h) return h;
      await sleep(pollMs);
    }
    return null;
  }

  return async (item, { step, log, aim }) => {
    const id = item.deviceId;
    const hello = d.conn.isOpen(id) ? d.conn.hello(id) : null;
    if (!hello) {
      return { step: "failed", message: `${item.name} is not connected to Nexternel.` };
    }
    const from = hello.version;
    if (!updatesFromHub(from)) {
      return { step: "failed", message: `${item.name} runs Zherodius ${from}, which can't be updated from Nexternel yet. Update it once on its own page (Firmware); after that Nexternel can.` };
    }

    const boardId = hello.boardId;
    const canPassOn = Boolean(boardId) && compareVersions(from, PASS_ON_FROM) >= 0;

    /** Watch the install on the device (from the internet or from Nexternel): null = it went well so far. */
    async function watchInstall(target: string, words: string): Promise<{ failed: string | null; timedOut: boolean }> {
      let shown = -1;
      const installed = await waitFor(
        id,
        installMs,
        (u) => u.state === "failed" || u.state === "done",
        (u) => {
          if (u.state === "installing" && u.progress !== shown) {
            shown = u.progress;
            step("sending", `${words}: ${u.progress}% downloaded and checked…`);
          }
        }
      );
      if (installed?.state === "failed") return { failed: installed.message || "no reason given", timedOut: false };
      return { failed: null, timedOut: !installed && d.conn.isOpen(id) };
    }

    /** Nexternel downloads the update and passes it on (the device could not download it itself). */
    async function viaNexternel(why: string): Promise<{ target: string } | { result: Awaited<ReturnType<BoardUpdater>> }> {
      log.push(`The device could not download it itself (${why}): Nexternel downloads it and passes it on`);
      step("sending", "Downloading the update through Nexternel…");
      let latest: Latest;
      let file: Buffer;
      try {
        latest = await files.readLatest(boardId!);
        if (compareVersions(latest.version, from) <= 0) return { result: { step: "done", message: `Already up to date (Zherodius ${from}).` } };
        file = await files.download(latest.urls);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        log.push(`Nexternel could not download it either: ${reason}`);
        return { result: { step: "failed", message: `${item.name} could not download the update (${why}), and Nexternel could not either: ${reason} ${item.name} still runs ${from}.` } };
      }
      const target = latest.version;
      aim?.(from, target);
      const bad = files.check(file, boardId!, target, from);
      if (bad) {
        log.push(`The file Nexternel downloaded was not taken: ${bad}`);
        return { result: { step: "failed", message: `Nexternel downloaded Zherodius ${target}, but it was not taken: ${bad} ${item.name} still runs ${from}.` } };
      }
      log.push(`Nexternel downloaded Zherodius ${target} (${Math.round(file.length / 1024)} KB, signed by Zherodius); the device takes it from Nexternel`);
      const name = offerFile(file);
      try {
        await d.conn.passUpdate(id, { port: d.port ?? pagePort(), path: `${UPDATE_FILE_PATH}${name}`, version: target });
        const w = await watchInstall(target, `Installing Zherodius ${target} (downloaded through Nexternel)`);
        if (w.failed) {
          log.push(`The install failed: ${w.failed}`);
          return { result: { step: "failed", message: `Could not install Zherodius ${target}: ${w.failed}. ${item.name} still runs ${from}.` } };
        }
        if (w.timedOut) return { result: { step: "failed", message: `${item.name} did not finish installing Zherodius ${target} in time. It still runs ${from}; try again.` } };
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return { result: { step: "failed", message: `${item.name} could not take the update from Nexternel: ${reason} It still runs ${from}.` } };
      } finally {
        withdrawFile(name);
      }
      return { target };
    }

    // 1. The newest version for this board, asked now (not what the device found earlier today).
    step("preparing", "Asking the device which Zherodius version is the newest for it…");
    log.push(`== Runs Zherodius ${from}: asked to check for the newest version ==`);
    await d.conn.askUpdate(id, "check");
    const checked = await waitFor(id, checkMs, (u) => u.state !== "checking");
    if (!checked) return { step: "failed", message: `${item.name} did not finish looking for an update.` };
    let target: string;
    let throughNexternel = false;
    if (checked.state === "failed") {
      log.push(`The check failed: ${checked.message}`);
      if (!canPassOn) return { step: "failed", message: `${item.name} could not look for an update: ${checked.message || "no reason given"}` };
      const r = await viaNexternel(checked.message || "its check failed");
      if ("result" in r) return r.result;
      target = r.target;
      throughNexternel = true;
    } else {
      if (!checked.latest || compareVersions(checked.latest, from) <= 0) {
        log.push("No newer version.");
        return { step: "done", message: `Already up to date (Zherodius ${from}).` };
      }
      target = checked.latest;
      aim?.(from, target);
      log.push(`Newest version: ${target}${checked.notes ? ` (${notesWords(checked.notes)})` : ""}`);

      // 2. Download and install, on the device.
      step("sending", `Installing Zherodius ${target}: the device downloads it and checks it is genuine…`);
      await d.conn.askUpdate(id, "install");
      const w = await watchInstall(target, `Installing Zherodius ${target}`);
      if (w.failed) {
        log.push(`The install failed: ${w.failed}`);
        if (!canPassOn || REFUSED.test(w.failed)) {
          return { step: "failed", message: `Could not install Zherodius ${target}: ${w.failed}. ${item.name} still runs ${from}.` };
        }
        const r = await viaNexternel(w.failed.replace(/[.\s]+$/, ""));
        if ("result" in r) return r.result;
        target = r.target;
        throughNexternel = true;
      } else if (w.timedOut) {
        return { step: "failed", message: `${item.name} did not finish installing Zherodius ${target} in time. It still runs ${from}; try again.` };
      }
    }
    const updated = `Updated to Zherodius ${target}${throughNexternel ? " (downloaded through Nexternel)" : ""}.`;
    log.push("== Installed: the device restarts into the new version ==");

    // 3. The restart: the line closes, then opens again with the new version.
    step("restarting", "The device is restarting with the new version…");
    const closeBy = Date.now() + 30_000;
    while (d.conn.isOpen(id) && d.conn.hello(id)?.version === from && Date.now() < closeBy) await sleep(pollMs);
    const after = await back(id, backMs);
    if (!after) {
      log.push("== Not back within the time allowed ==");
      return { step: "failed", message: `Installed, but ${item.name} has not come back after ${Math.round(backMs / 60_000)} minutes. Check its power and Wi-Fi.` };
    }
    if (after.version !== target) {
      log.push(`== Back, but on ${after.version} ==`);
      return {
        step: "failed",
        message: `Zherodius ${target} did not start properly; ${item.name} went back to ${after.version}.`,
      };
    }

    // 4. On trial until it has joined the Wi-Fi properly; then the device keeps it.
    log.push(`== Back on Zherodius ${target}; waiting until the device keeps it ==`);
    const kept = await waitFor(id, keptMs, (u) => !u.trying);
    if (!kept) {
      const now = await back(id, backMs);
      if (now && now.version !== target) {
        return { step: "failed", message: `Zherodius ${target} did not keep running; ${item.name} went back to ${now.version}.` };
      }
      return { step: "done", message: updated };
    }
    log.push("== The device keeps the new version ==");
    return { step: "done", message: updated };
  };
}

/** One Zherodius device in the board list: which version it runs and whether a newer one is waiting. */
export function zherodiusBoardStatus(o: {
  deviceId: string;
  name: string;
  version: string | null;
  connected: boolean;
  update: { latest: string; notes: string } | null;
  recentDrops: number;
}): BoardStatus {
  const own = Boolean(o.version) && !updatesFromHub(o.version);
  const latest = o.update?.latest && o.version && compareVersions(o.update.latest, o.version) > 0 ? o.update.latest : null;
  const state: BoardStatus["updateState"] = own ? "own-page" : latest ? "update" : "current";
  return {
    deviceId: o.deviceId,
    name: o.name,
    kind: "zherodius",
    file: null,
    known: true,
    linkProblem: null,
    choices: [],
    needsUpdate: state === "update",
    updateReason: latest ? `Zherodius ${latest} is ready (it runs ${o.version})` : null,
    updateNotes: latest && o.update!.notes ? notesWords(o.update!.notes) : null,
    updateState: state,
    fingerprint: null,
    reachable: o.connected,
    deployedVersion: o.version,
    currentVersion: latest ?? o.version,
    recentDrops: o.recentDrops,
  };
}
