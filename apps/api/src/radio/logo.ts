/**
 * Station logos, fetched by Nexternel and kept for a day, so screens never reach out to the
 * station's own site (and logos still show with the padlock). Only real pictures are passed on:
 * PNG, JPEG, GIF, WebP and icons, never SVG (an SVG can carry a script).
 */
import { getOutside, readSmall } from "./fetch-outside.js";

const MAX_BYTES = 512 * 1024;
const DAY = 24 * 3600_000;
const cache = new Map<string, { type: string; body: Buffer; at: number } | { missing: true; at: number }>();

/** The picture's real type from its first bytes (null: not a picture we pass on). */
export function pictureType(b: Buffer): string | null {
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 6 && b.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (b.length >= 4 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "image/x-icon";
  return null;
}

/** The station's logo (null: it has none, or it can't be fetched). */
export async function stationLogo(key: string, url: string): Promise<{ type: string; body: Buffer } | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return "missing" in hit ? null : hit;
  let found: { type: string; body: Buffer } | null = null;
  if (url) {
    try {
      const { res } = await getOutside(url, { timeoutMs: 6000, headers: { accept: "image/*" } });
      if ((res.statusCode ?? 0) === 200) {
        const body = await readSmall(res, MAX_BYTES);
        const type = pictureType(body);
        if (type) found = { type, body };
      } else res.resume();
    } catch {
      /* no logo: the panel shows the station's letters */
    }
  }
  if (cache.size > 300) cache.clear();
  cache.set(key, found ? { ...found, at: Date.now() } : { missing: true, at: Date.now() });
  return found;
}
