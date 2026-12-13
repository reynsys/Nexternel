/**
 * Reaching radio stations (and their logos) on the internet, and only there.
 *
 * A station's address comes from a public list that anyone can edit, so it could point at
 * something inside the home (the router, a board, Nexternel itself). Every connection here checks
 * the address it really connects to (after the name lookup, on every redirect) and refuses
 * anything that is not on the public internet.
 */
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import type { IncomingMessage } from "node:http";
import { APP_VERSION } from "../version.js";

const PRIVATE = new net.BlockList();
for (const [a, p] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)
  PRIVATE.addSubnet(a, p, "ipv4");
for (const [a, p] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  PRIVATE.addSubnet(a, p, "ipv6");

/** True for an address on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const v4mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (v4mapped) ip = v4mapped[1]!;
  const family = net.isIP(ip);
  if (family === 4) return !PRIVATE.check(ip, "ipv4");
  if (family === 6) return !PRIVATE.check(ip, "ipv6");
  return false;
}

export class OutsideError extends Error {}

/** The name lookup for every connection: only public addresses get through. */
const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = (addresses as dns.LookupAddress[]).filter((a) => isPublicAddress(a.address));
    if (!list.length) return callback(new OutsideError("This station is not on the internet."), "", 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export const OUTSIDE_USER_AGENT = `Nexternel/${APP_VERSION}`;

/** Only http and https addresses, written plainly, with a host name or a public address. */
export function readOutsideUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host)) return null;
  if (/^(localhost|.*\.local|.*\.localhost|.*\.internal|.*\.lan|.*\.home)$/i.test(host)) return null;
  return url;
}

export type OutsideResponse = { res: IncomingMessage; url: URL };

/**
 * GET an internet address, following up to 5 redirects. The answer comes when the headers arrive
 * (the body is the caller's to read or to drop). Refuses inside-the-home addresses at every step.
 */
export function getOutside(
  raw: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<OutsideResponse> {
  return new Promise((resolve, reject) => {
    let hops = 0;
    const go = (address: string) => {
      const url = readOutsideUrl(address);
      if (!url) return reject(new OutsideError("This station’s address can’t be used."));
      const lib = url.protocol === "https:" ? https : http;
      const req = lib.get(
        url,
        {
          lookup: publicLookup,
          headers: { "user-agent": OUTSIDE_USER_AGENT, accept: "*/*", ...(opts.headers ?? {}) },
          signal: opts.signal,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (++hops > 5) return reject(new OutsideError("This station sends Nexternel round in circles."));
            return go(new URL(res.headers.location, url).toString());
          }
          clearTimeout(timer);
          resolve({ res, url });
        }
      );
      const timer = setTimeout(() => req.destroy(new OutsideError("Station not answering")), opts.timeoutMs ?? 10_000);
      req.on("error", (err) => {
        clearTimeout(timer);
        reject(err instanceof OutsideError ? err : new OutsideError("Station not answering"));
      });
    };
    go(raw);
  });
}

/** Read a whole (small) answer; stops at maxBytes. */
export async function readSmall(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of res) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) {
      res.destroy();
      throw new OutsideError("Too big.");
    }
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}
