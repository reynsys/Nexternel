/**
 * Nexternel as safety net for Zherodius updates: when a device cannot download an update itself (its update
 * servers out of reach, a change at GitHub, too little working memory for a secure download), Nexternel downloads
 * the file, checks it is a genuine Zherodius update for that board and newer, and the device takes it from
 * Nexternel over plain http on Nexternel's network (Zherodius 2.7.6+). The device checks the file again itself.
 *
 * Only an extra for devices that have a Nexternel: devices on their own update by themselves (zherodius.com,
 * then GitHub).
 */
import { createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";
import { compareVersions } from "./line.js";

/** Where the small per-board files are: our own address first, GitHub when that cannot be reached (as the devices do). */
export const UPDATE_BASES = ["https://zherodius.com/updates/", "https://github.com/reynsys/Zherodius/releases/latest/download/"];
/** Tests on a real board only: other places to look (comma-separated), like the device's test address. */
const bases = () => (process.env.ZHERODIUS_UPDATE_BASES ? process.env.ZHERODIUS_UPDATE_BASES.split(",") : UPDATE_BASES);

/** The devices' own key for update files (ZherodiuS firmware/main/update_pub.pem). */
const UPDATE_KEY = createPublicKey(`-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEfOEuzSG+cSiA7q2pJQAK76BPBoMg
BO3wr/4lnQLlngap+B3eK3RThjnodc3MBob1N672zyBG89NmNYZ4LIBQBw==
-----END PUBLIC KEY-----`);

const TRAILER = 160;
/** The first Zherodius version that takes an update passed on by Nexternel. */
export const PASS_ON_FROM = "2.7.6";
/** How long a passed-on file stays available. */
const KEEP_MS = 15 * 60_000;
export const UPDATE_FILE_PATH = "/api/v1/zherodius/update-file/";

export type Latest = { version: string; urls: string[]; notes: string };

type Fetch = typeof fetch;

/** The newest version for this board, read as the devices read it. */
export async function readLatest(boardId: string, f: Fetch = fetch): Promise<Latest> {
  let last = "";
  for (const base of bases()) {
    try {
      const r = await f(`${base}${encodeURIComponent(boardId)}.json`, { redirect: "follow", signal: AbortSignal.timeout(20_000) });
      if (!r.ok) {
        last = r.status === 404 ? "No firmware has been published for this board yet." : `The update server answered with error number ${r.status}.`;
        continue;
      }
      const j = (await r.json()) as { version?: unknown; url?: unknown; url2?: unknown; notes?: unknown };
      if (typeof j.version !== "string" || typeof j.url !== "string") {
        last = "The update server's answer was not complete.";
        continue;
      }
      const urls = [j.url, typeof j.url2 === "string" ? j.url2 : null].filter((u): u is string => Boolean(u && /^https?:\/\//.test(u)));
      return { version: j.version, urls, notes: typeof j.notes === "string" ? j.notes : "" };
    } catch {
      last = "Nexternel could not reach the update servers (zherodius.com, GitHub).";
    }
  }
  throw new Error(last);
}

/**
 * Whether `file` is a Zherodius update signed with our key, for this board, of exactly this version and newer than
 * `running` (the same checks the device makes). Gives the reason when not.
 */
export function checkUpdateFile(file: Buffer, boardId: string, version: string, running: string, key: KeyObject = UPDATE_KEY): string | null {
  if (file.length < TRAILER + 65_536) return "This is not a Zherodius update file.";
  const img = file.subarray(0, file.length - TRAILER);
  const tr = file.subarray(file.length - TRAILER);
  const text = (b: Buffer) => b.toString("latin1").replace(/\0+$/, "");
  if (tr.subarray(0, 8).toString("latin1") !== "ZHSIG1\0\0") return "This is not a Zherodius update file.";
  if (text(tr.subarray(8, 40)) !== boardId) return "This update is for a different kind of board.";
  const v = text(tr.subarray(40, 56));
  if (v !== version) return `The file is version ${v}, not ${version}.`;
  if (compareVersions(v, running) <= 0) return "This update is not newer than the version on the device.";
  if (tr.readUInt32LE(56) !== img.length) return "This update file is damaged.";
  const sl = tr[60];
  if (sl < 8 || sl > 72) return "This update file is damaged.";
  const ok = verify("sha256", Buffer.concat([img, tr.subarray(0, 60)]), { key, dsaEncoding: "der" }, tr.subarray(61, 61 + sl));
  return ok ? null : "This update is not signed by Zherodius.";
}

/** Download the file from the first address that gives it whole. */
export async function downloadUpdate(urls: string[], f: Fetch = fetch): Promise<Buffer> {
  let last = "Nexternel could not download the update.";
  for (const u of urls) {
    try {
      const r = await f(u, { redirect: "follow", signal: AbortSignal.timeout(5 * 60_000) });
      if (!r.ok) {
        last = `Nexternel could not download the update (error number ${r.status}).`;
        continue;
      }
      return Buffer.from(await r.arrayBuffer());
    } catch {
      last = "Nexternel could not download the update.";
    }
  }
  throw new Error(last);
}

/** Files waiting to be taken by a device: under a one-off name, for 15 minutes. */
const waiting = new Map<string, { file: Buffer; until: number }>();

export function offerFile(file: Buffer, now = Date.now()): string {
  for (const [k, v] of waiting) if (v.until < now) waiting.delete(k);
  const name = `${randomBytes(16).toString("hex")}.bin`;
  waiting.set(name, { file, until: now + KEEP_MS });
  return name;
}

export function offeredFile(name: string, now = Date.now()): Buffer | null {
  const w = waiting.get(name);
  if (!w || w.until < now) return null;
  return w.file;
}

export function withdrawFile(name: string): void {
  waiting.delete(name);
}

/** The port the devices reach Nexternel's page server on (plain http): UI_PORT, 8080 unless changed. */
export function pagePort(): number {
  const p = Number(process.env.UI_PORT || 8080);
  return Number.isInteger(p) && p > 0 && p < 65_536 ? p : 8080;
}
