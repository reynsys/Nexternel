/**
 * The message a hand-added MQTT device sends to say it is online or offline (its "last will": Tasmota's
 * tele/…/LWT "Online"/"Offline", Zigbee2MQTT's …/availability {"state":"online"}). Kept per device in
 * devices.mqtt_presence. A device without one counts as online while it is heard from.
 */
import { getPool } from "../db.js";
import { valueAtPath } from "./values.js";

export type Presence = { topic: string; path?: string[]; online: string; offline: string };
export type PresenceTopic = Presence & { deviceId: string };

/** Clean an online / offline setting from a request or the database; null when it is not complete. */
export function cleanPresence(raw: unknown): Presence | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const topic = typeof r.topic === "string" ? r.topic.trim() : "";
  const online = typeof r.online === "string" ? r.online.trim() : "";
  const offline = typeof r.offline === "string" ? r.offline.trim() : "";
  if (!topic || !online || !offline || topic.includes("#") || topic.includes("+")) return null;
  const path = Array.isArray(r.path) ? r.path.filter((p): p is string => typeof p === "string" && p.length > 0) : [];
  return { topic: topic.slice(0, 300), ...(path.length ? { path: path.slice(0, 12) } : {}), online: online.slice(0, 60), offline: offline.slice(0, 60) };
}

/** What the message says: online, offline, or nothing Nexternel understands (null). */
export function presenceWord(p: Presence, payload: string): "online" | "offline" | null {
  const value = p.path?.length ? valueAtPath(payload, p.path) : payload;
  const text = typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value).trim().toLowerCase() : "";
  if (!text) return null;
  if (text === p.online.toLowerCase()) return "online";
  if (text === p.offline.toLowerCase()) return "offline";
  return null;
}

export async function listPresenceTopics(): Promise<PresenceTopic[]> {
  const r = await getPool().query<{ id: string; mqtt_presence: unknown }>(
    `SELECT id, mqtt_presence FROM devices
     WHERE firmware_type = 'mqtt' AND connection = 'mqtt' AND mqtt_presence IS NOT NULL AND COALESCE(is_enabled, TRUE)`
  );
  const out: PresenceTopic[] = [];
  for (const row of r.rows) {
    const p = cleanPresence(row.mqtt_presence);
    if (p) out.push({ ...p, deviceId: row.id });
  }
  return out;
}
