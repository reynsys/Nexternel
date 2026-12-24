/**
 * The add window's listening (Devices → Add device → MQTT device, step "Its messages"): every message
 * on the message service that nothing in Nexternel owns yet, with its newest content, as it arrives.
 *
 * It uses a connection of its own, only while the window is open (each look keeps it open a little
 * longer), so Nexternel's main connection never listens to everything: there a known device's message
 * would arrive twice while it listened.
 *
 * It also notes which logins connect (the message service's own notices), so the window can show
 * that the device has used the login it was given.
 */
import mqtt, { type MqttClient } from "mqtt";
import { config } from "../config.js";
import { BROKER_LOG_TOPIC } from "../telemetry/broker-log.js";
import { isTopicKnown } from "../telemetry/mqtt.js";
import { messageParts, type MessagePart } from "./values.js";

/** How long the listening goes on after the window last looked. */
const KEEP_MS = 3 * 60_000;
const MAX_TOPICS = 400;
const MAX_PAYLOAD = 4000;

type Heard = { payload: string; at: number; retained: boolean; count: number };

let client: MqttClient | null = null;
let until = 0;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
const heard = new Map<string, Heard>();
/** Login name → when it last connected (from the message service's notices). */
const connected = new Map<string, number>();

/** "New client connected from 192.0.2.50:5123 as DVES_1A2B3C (p2, c1, k30, u'desk-plug')." → desk-plug */
export function loginOfNotice(text: string): string | null {
  const m = /New client connected from \S+ as \S+ \(.*\bu'([^']+)'\)/.exec(text);
  return m ? m[1]! : null;
}

function record(topic: string, payload: Buffer, retained: boolean) {
  if (topic.startsWith("$SYS/broker/log/")) {
    const login = loginOfNotice(payload.toString("utf8"));
    if (login) connected.set(login, Date.now());
    return;
  }
  if (isTopicKnown(topic)) return;
  const prev = heard.get(topic);
  heard.delete(topic);
  heard.set(topic, {
    payload: payload.toString("utf8").slice(0, MAX_PAYLOAD),
    at: Date.now(),
    retained,
    count: (prev?.count ?? 0) + 1,
  });
  // Oldest first in the map: the oldest goes when there are too many.
  while (heard.size > MAX_TOPICS) heard.delete(heard.keys().next().value!);
}

function stop() {
  // A plain end says goodbye to the message service, so it is not logged as a dropped connection.
  client?.end();
  client = null;
  until = 0;
  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = null;
}

/** Start listening, or keep it going. A fresh start begins with an empty list. */
export function keepListening(): void {
  until = Date.now() + KEEP_MS;
  if (stopTimer) clearTimeout(stopTimer);
  stopTimer = setTimeout(stop, KEEP_MS);
  stopTimer.unref?.();
  if (client) return;
  heard.clear();
  connected.clear();
  client = mqtt.connect(config.mqttBroker(), {
    username: config.mqttUsername() || undefined,
    password: config.mqttPassword() || undefined,
    clientId: `nexternel-add-${Date.now()}`,
    reconnectPeriod: 5000,
  });
  client.on("connect", () => {
    client?.subscribe(["#", BROKER_LOG_TOPIC], { qos: 0 });
  });
  client.on("message", (topic, payload, packet) => record(topic, payload, Boolean(packet.retain)));
  client.on("error", () => {
    /* reconnects by itself; the window shows "Not listening" when it cannot */
  });
}

export type HeardMessage = {
  topic: string;
  payload: string;
  /** When it arrived (ISO); a kept message replayed on connecting is marked `kept`. */
  at: string;
  kept: boolean;
  count: number;
  parts: MessagePart[];
};

/** What has been heard, newest first; messages a device has taken since are left out. */
export function heardMessages(): { listening: boolean; messages: HeardMessage[]; logins: string[] } {
  const messages: HeardMessage[] = [];
  for (const [topic, h] of heard) {
    if (isTopicKnown(topic)) continue;
    messages.push({
      topic,
      payload: h.payload,
      at: new Date(h.at).toISOString(),
      kept: h.retained && h.count === 1,
      count: h.count,
      parts: messageParts(h.payload),
    });
  }
  messages.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.topic.localeCompare(b.topic)));
  return { listening: Boolean(client?.connected) && Date.now() < until, messages, logins: [...connected.keys()] };
}
