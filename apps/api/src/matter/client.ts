/**
 * The line to the Matter Server (docker-compose.yml, service "matter"): questions and answers as JSON over a
 * socket file, and everything its devices report. It opens again by itself after a break.
 */
import fs from "node:fs";
import WebSocket from "ws";
import type { Attributes } from "./items.js";

export type MatterNode = { nodeId: number; available: boolean; attributes: Attributes };
export type ServerInfo = { bluetooth: boolean; wifiSet: boolean };

/** The Matter Server said no. `reason`: why a device could not be added (its own words for it). */
export class MatterError extends Error {
  constructor(message: string, readonly code: number | null, readonly reason: string | null) {
    super(message);
  }
}

export type MatterClientDeps = {
  socketPath: string;
  /** The line opened: every device it knows. */
  onOpen(nodes: MatterNode[]): void;
  onClose(): void;
  onNode(node: MatterNode): void;
  onNodeGone(nodeId: number): void;
  onAttribute(nodeId: number, path: string, value: unknown): void;
  retryMs?: number;
};

type RawNode = { node_id: number; available: boolean; attributes: Attributes };
const toNode = (n: RawNode): MatterNode => ({ nodeId: Number(n.node_id), available: n.available === true, attributes: n.attributes ?? {} });

const ANSWER_MS = 20_000;

export function createMatterClient(deps: MatterClientDeps) {
  let ws: WebSocket | null = null;
  let open = false;
  let wanted = false;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let info: ServerInfo = { bluetooth: false, wifiSet: false };
  let nextId = 1;
  let listening = "";
  const waiting = new Map<string, { resolve(v: unknown): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();

  function again() {
    if (!wanted || retry) return;
    retry = setTimeout(() => {
      retry = null;
      connect();
    }, deps.retryMs ?? 3_000);
    retry.unref?.();
  }

  function ended(socket: WebSocket) {
    if (ws !== socket) return;
    ws = null;
    for (const w of waiting.values()) {
      clearTimeout(w.timer);
      w.reject(new MatterError("The Matter service stopped answering", null, null));
    }
    waiting.clear();
    if (open) {
      open = false;
      deps.onClose();
    }
    again();
  }

  function connect() {
    if (!wanted || ws) return;
    if (!fs.existsSync(deps.socketPath)) return again();
    const socket = new WebSocket(`ws+unix:${deps.socketPath}:/ws`, { maxPayload: 64 * 1024 * 1024 });
    ws = socket;
    socket.on("open", () => {
      // Answered in heard(), at once: a change right behind the answer must not slip in between.
      listening = String(nextId);
      ask("start_listening").catch(() => socket.terminate());
    });
    socket.on("message", (data) => heard(String(data)));
    socket.on("error", () => ended(socket));
    socket.on("close", () => ended(socket));
  }

  function heard(text: string) {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof m.message_id === "string") {
      const w = waiting.get(m.message_id);
      if (!w) return;
      waiting.delete(m.message_id);
      clearTimeout(w.timer);
      if (m.error_code !== undefined && m.error_code !== null)
        w.reject(new MatterError(String(m.details ?? "The device refused"), Number(m.error_code), typeof m.reason === "string" ? m.reason : null));
      else {
        if (m.message_id === listening) {
          open = true;
          deps.onOpen(((m.result ?? []) as RawNode[]).map(toNode));
        }
        w.resolve(m.result);
      }
      return;
    }
    const about = (m.event === "server_info_updated" ? m.data : m) as Record<string, unknown>;
    if (about && typeof about.bluetooth_enabled === "boolean") info = { bluetooth: about.bluetooth_enabled, wifiSet: about.wifi_credentials_set === true };
    // Before the list of devices is in, changes are part of that list.
    if (!open) return;
    if (m.event === "attribute_updated") {
      const [node, path, value] = m.data as [number, string, unknown];
      deps.onAttribute(Number(node), path, value);
    } else if (m.event === "node_added" || m.event === "node_updated") deps.onNode(toNode(m.data as RawNode));
    else if (m.event === "node_removed") deps.onNodeGone(Number(m.data));
  }

  function ask<T = unknown>(command: string, args: Record<string, unknown> = {}, ms = ANSWER_MS): Promise<T> {
    const socket = ws;
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new MatterError("The Matter service is not running", null, null));
    return new Promise<T>((resolve, reject) => {
      const id = String(nextId++);
      const timer = setTimeout(() => {
        waiting.delete(id);
        reject(new MatterError("No answer", null, "timeout"));
      }, ms);
      waiting.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ message_id: id, command, args }));
    });
  }

  return {
    start() {
      wanted = true;
      connect();
    },
    stop() {
      wanted = false;
      if (retry) clearTimeout(retry);
      retry = null;
      ws?.close();
    },
    isOpen: () => open,
    info: () => info,
    ask,
  };
}
export type MatterClient = ReturnType<typeof createMatterClient>;
