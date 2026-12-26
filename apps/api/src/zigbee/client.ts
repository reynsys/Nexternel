/**
 * The line to Zigbee2MQTT (docker-compose.yml, service "zigbee"): it speaks over the message service, under its
 * own address. What it says about itself, its devices and their values comes in; questions go out and are answered.
 */
import crypto from "node:crypto";
import mqtt, { type MqttClient } from "mqtt";
import { config } from "../config.js";
import type { Expose, Values } from "./items.js";

export const ZIGBEE_TOPIC = "nexternel-zigbee";

/** A device in the Zigbee network, as Zigbee2MQTT lists it. */
export type ZigbeeNode = {
  ieee: string;
  /** Its introduction is finished: Zigbee2MQTT knows what it is. */
  ready: boolean;
  maker: string | null;
  model: string | null;
  description: string | null;
  version: string | null;
  battery: boolean;
  exposes: Expose[];
};
export type JoinEvent = { type: "joined" | "started" | "successful" | "failed"; ieee: string };

export type ZigbeeClientDeps = {
  /** Zigbee2MQTT runs and answers (true), or not (false). */
  onBridge(online: boolean): void;
  onNodes(nodes: ZigbeeNode[]): void;
  onValues(ieee: string, values: Values, kept: boolean): void;
  onAvailable(ieee: string, online: boolean): void;
  onJoin(e: JoinEvent): void;
};

const ANSWER_MS = 20_000;
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The list on bridge/devices, without the stick itself. */
export function nodesFrom(raw: unknown): ZigbeeNode[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[]).flatMap((d) => {
    const ieee = text(d?.ieee_address);
    if (!ieee || d.type === "Coordinator") return [];
    const def = (d.definition ?? null) as Record<string, unknown> | null;
    return [{
      ieee,
      ready: d.interview_completed === true || d.interview_state === "SUCCESSFUL",
      maker: text(def?.vendor) ?? text(d.manufacturer),
      model: text(def?.model) ?? text(d.model_id),
      description: text(def?.description),
      version: text(d.software_build_id),
      battery: d.power_source === "Battery",
      exposes: Array.isArray(def?.exposes) ? (def.exposes as Expose[]) : [],
    }];
  });
}

export function createZigbeeClient(deps: ZigbeeClientDeps) {
  let client: MqttClient | null = null;
  let bridge = false;
  const waiting = new Map<string, { resolve(v: unknown): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();

  function setBridge(online: boolean) {
    if (bridge === online) return;
    bridge = online;
    deps.onBridge(online);
  }

  function heard(topic: string, payload: string, kept: boolean) {
    const at = topic.slice(ZIGBEE_TOPIC.length + 1);
    let m: unknown;
    try {
      m = JSON.parse(payload);
    } catch {
      return;
    }
    const o = (m ?? {}) as Record<string, unknown>;
    if (at === "bridge/state") return setBridge(o.state === "online");
    if (at === "bridge/devices") return deps.onNodes(nodesFrom(m));
    if (at === "bridge/event") {
      const d = (o.data ?? {}) as Record<string, unknown>;
      const ieee = text(d.ieee_address);
      if (!ieee || kept) return;
      if (o.type === "device_joined") deps.onJoin({ type: "joined", ieee });
      else if (o.type === "device_interview" && (d.status === "started" || d.status === "successful" || d.status === "failed")) deps.onJoin({ type: d.status, ieee });
      return;
    }
    if (at.startsWith("bridge/response/")) {
      const w = waiting.get(String(o.transaction));
      if (!w) return;
      waiting.delete(String(o.transaction));
      clearTimeout(w.timer);
      if (o.status === "ok") w.resolve(o.data);
      else w.reject(new Error(text(o.error) ?? "Zigbee refused"));
      return;
    }
    const dev = /^(0x[0-9a-f]{16})(\/availability)?$/.exec(at);
    if (!dev) return;
    if (dev[2]) deps.onAvailable(dev[1]!, o.state === "online");
    else if (m && typeof m === "object" && !Array.isArray(m)) deps.onValues(dev[1]!, o, kept);
  }

  function publish(topic: string, body: unknown): void {
    if (!client?.connected) throw new Error("The message service is not connected");
    client.publish(`${ZIGBEE_TOPIC}/${topic}`, JSON.stringify(body), { qos: 1 });
  }

  return {
    start() {
      if (client) return;
      const c = mqtt.connect(config.mqttBroker(), {
        username: config.mqttUsername() || undefined,
        password: config.mqttPassword() || undefined,
        clientId: `nexternel-zigbee-${crypto.randomBytes(4).toString("hex")}`,
        reconnectPeriod: 5000,
        reconnectOnConnackError: true,
      });
      client = c;
      const all = ["bridge/state", "bridge/devices", "bridge/event", "bridge/response/#", "+", "+/availability"].map((t) => `${ZIGBEE_TOPIC}/${t}`);
      c.on("connect", () => c.subscribe(all, { qos: 0 }));
      c.on("message", (topic, payload, packet) => heard(topic, payload.toString("utf8"), Boolean(packet.retain)));
      c.on("close", () => setBridge(false));
      c.on("error", () => {
        /* it connects again by itself */
      });
    },
    stop() {
      client?.end(true);
      client = null;
      setBridge(false);
    },
    isOnline: () => bridge,
    /** Ask Zigbee2MQTT itself something, and wait for its answer. */
    ask(what: string, body: Record<string, unknown>, ms = ANSWER_MS): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const transaction = crypto.randomUUID();
        const timer = setTimeout(() => {
          waiting.delete(transaction);
          reject(new Error("No answer"));
        }, ms);
        waiting.set(transaction, { resolve, reject, timer });
        try {
          publish(`bridge/request/${what}`, { ...body, transaction });
        } catch (err) {
          clearTimeout(timer);
          waiting.delete(transaction);
          reject(err as Error);
        }
      });
    },
    set: (ieee: string, values: Values) => publish(`${ieee}/set`, values),
    get: (ieee: string, properties: string[]) => publish(`${ieee}/get`, Object.fromEntries(properties.map((p) => [p, ""]))),
  };
}
