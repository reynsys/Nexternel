import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { networkInterfaces } from "node:os";
import { isFromHome, isHomeAddress } from "./login-guard.js";

/**
 * The setup code: before the first account exists, anyone who can open Nexternel could take it
 * over. At home that is only the home network, and no code is asked. On the internet (a rented
 * server) the first setup screen asks for the code the installer showed (SETUP_CODE in .env,
 * made by scripts/setup-code.sh).
 */
export const SETUP_CODE_HEADER = "x-nexternel-setup-code";

/** The home side of each Docker network this server part is in ("172.18.0.1"). */
export function dockerGateways(nets: ReturnType<typeof networkInterfaces> = networkInterfaces()): string[] {
  const found: string[] = [];
  for (const list of Object.values(nets)) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const ip = a.address.split(".").map(Number);
      const mask = a.netmask.split(".").map(Number);
      const first = ip.map((n, i) => n & mask[i]!);
      first[3]! += 1;
      found.push(first.join("."));
    }
  }
  return found;
}

/**
 * Is the code needed for this visitor?
 * - the server itself has an internet address: always;
 * - the visitor does not have a home address: always;
 * - the visitor shows up as Docker's own gateway: Docker does that to visitors who came over IPv6
 *   (or on the server itself, at "localhost"), so where they are cannot be known: yes.
 */
export function setupCodeNeeded(
  request: { ip: string; headers: Record<string, string | string[] | undefined> },
  serverIp: string,
  gateways: string[]
): boolean {
  const server = serverIp.trim();
  if (isIP(server) && !isHomeAddress(server)) return true;
  if (!isFromHome(request)) return true;
  const ip = request.ip.toLowerCase().replace(/^::ffff:/, "");
  return gateways.includes(ip);
}

const plain = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digest = (text: string) => createHash("sha256").update(text).digest();

/** Capitals, spaces and the dash do not matter. Without a code on the server nothing is right. */
export function setupCodeRight(given: unknown, code: string): boolean {
  const wanted = plain(code);
  if (wanted.length < 8 || typeof given !== "string") return false;
  return timingSafeEqual(digest(plain(given)), digest(wanted));
}
