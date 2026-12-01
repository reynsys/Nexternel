/**
 * A pretend Zherodius device for the automatic tests: it speaks direct line 2 exactly as
 * ZherodiuS docs/direct-line.md describes (its side of SPAKE2+ and Noise IK, the same asks and
 * NotifyStatus), so the hub side is tested end to end without touching a real board.
 * Never used by the running server.
 */
import { WebSocketServer, type WebSocket } from "ws";
import net, { type AddressInfo } from "node:net";
import crypto from "node:crypto";
import { hex, noiseResponder, spakeL, spakeSecrets, spakeVerifier, unhex, x25519Key, type CipherState } from "./line-crypto.js";
import type { DeviceInfo, DeviceStatus } from "./line.js";

/** One connection to the pretend device, over its own line port or over the WebSocket. */
type Channel = { send(m: string | Buffer): void; close(): void; drop(): void };
type Conn = { ch: Channel; send?: CipherState; recv?: CipherState };

export class PretendDevice {
  readonly key = x25519Key();
  serial = "ZH-TEST-0001";
  name = "Pretend Relays";
  version = "1.10.2";
  pairingCode: string | null = null;
  readonly pairedHubs = new Map<string, string>(); // hub key hex → hub name
  info: DeviceInfo;
  relays = new Map<number, boolean>([[1, false], [2, false]]);
  sensors = new Map<number, { t?: number; h?: number; p?: number }>([[3, { t: 21.5, h: 48 }]]);
  /** Lights and buzzers (Zherodius 2.7.1+); a test adds their parts to info as well. */
  lights = new Map<number, { on: boolean; level: number; rgb?: number[] }>();
  buzzers = new Map<number, boolean>();
  /** Asks received, in order (method names). */
  readonly asked: string[] = [];
  /** Whether it understands Zh.SetHubName (Zherodius 1.11.2+). */
  knowsHubName = true;
  /** Whether it understands Zh.Unpair (Zherodius 1.11.9+). It answers but keeps the hub, so other tests can go on. */
  knowsUnpair = true;
  /** When false, Relay.Set is not answered (a device cut off mid-press). */
  answers = true;
  /** Updates over the line (Zherodius 1.12.1+): the newest version on the update server, and what the device knows. */
  knowsUpdates = false;
  available = "";
  availableNotes = "";
  /** The new version does not start properly: after the restart the device is back on the old one. */
  newVersionFails = false;
  /** Which update file is for it (said in its hello, Zherodius 2.7.6+); "" = not said, like older versions. */
  boardId = "";
  /** Its own check or download fails with these words ("" = works). */
  checkFails = "";
  downloadFails = "";
  /** Updates Nexternel passed on to it: the port, path and version it was told. */
  readonly passedOn: { port: number; path: string; version: string }[] = [];
  update = { latest: "", notes: "", state: "idle", progress: 0, message: "", trying: false };
  /** Its own line port (Zherodius 1.13.1+); false: only the WebSocket, like older versions. */
  ownLinePort = true;
  /** Connections that came over its line port, and over its web page's WebSocket. */
  viaPort = 0;
  viaWebSocket = 0;
  private readonly conns = new Set<Conn>();
  private server!: WebSocketServer;
  private lineServer: net.Server | null = null;
  port = 0;
  /** Where its line port is (with ownLinePort false: a port nobody answers on, so the connection is refused). */
  linePort = 0;

  constructor() {
    this.info = {
      name: this.name,
      serial: this.serial,
      board: "esp32-relay-x2",
      version: this.version,
      mac: "AA:BB:CC:DD:EE:FF",
      parts: [
        { id: 1, type: "relay", name: "Pump" },
        { id: 2, type: "relay", name: "Lights" },
        { id: 3, type: "sensor", name: "Shed", model: "SHT4x" },
      ],
    };
  }

  get address(): string {
    return `127.0.0.1:${this.port}`;
  }

  async start(port = 0, host = "127.0.0.1", linePort = this.linePort): Promise<void> {
    this.server = new WebSocketServer({ port, host, path: "/api/line" });
    await new Promise<void>((r) => this.server.once("listening", () => r()));
    this.port = (this.server.address() as AddressInfo).port;
    this.server.on("connection", (ws) => {
      this.viaWebSocket += 1;
      this.connected(wsChannel(ws), (on) => wsMessages(ws, on));
    });
    const line = net.createServer((sock) => {
      this.viaPort += 1;
      this.connected(tcpChannel(sock), (on) => tcpMessages(sock, on));
    });
    await new Promise<void>((r) => line.listen(linePort, host, () => r()));
    this.linePort = (line.address() as AddressInfo).port;
    if (this.ownLinePort) this.lineServer = line;
    else await new Promise<void>((r) => line.close(() => r())); // the port stays free: connections to it are refused
  }

  async stop(): Promise<void> {
    this.dropAll();
    await new Promise<void>((r) => this.server.close(() => r()));
    const line = this.lineServer;
    this.lineServer = null;
    if (line) await new Promise<void>((r) => line.close(() => r()));
  }

  /** Every open line ends (the device restarted or left the Wi-Fi). */
  dropAll() {
    for (const c of this.conns) c.ch.drop();
    this.conns.clear();
  }

  get openLines(): number {
    return [...this.conns].filter((c) => c.send).length;
  }

  cfg(): number {
    return parseInt(crypto.createHash("sha256").update(JSON.stringify(this.info)).digest("hex").slice(0, 8), 16);
  }

  status(): DeviceStatus {
    return {
      relays: [...this.relays].map(([id, on]) => ({ id, on })),
      sensors: [...this.sensors].map(([id, r]) => ({ id, ...r })),
      lights: [...this.lights].map(([id, l]) => ({ id, ...l })),
      buzzers: [...this.buzzers].map(([id, on]) => ({ id, on })),
      rssi: -61,
      uptime: 1234,
      cfg: this.cfg(),
      ...(this.knowsUpdates ? { update: this.update.latest } : {}),
    };
  }

  /** The device restarts: every line ends, and it answers again a moment later (on `version`). */
  restart(version = this.version, afterMs = 30) {
    this.dropAll();
    this.server.close();
    this.lineServer?.close();
    this.lineServer = null;
    setTimeout(() => {
      this.version = version;
      this.info = { ...this.info, version };
      void this.start(this.port, "127.0.0.1", this.linePort);
    }, afterMs).unref?.();
  }

  private updateAnswer(what?: string, from?: { port?: number; path?: string; version?: string }): object {
    if (what === "check") {
      this.update.state = "checking";
      setTimeout(() => {
        this.update = this.checkFails
          ? { ...this.update, state: "failed", message: this.checkFails }
          : { ...this.update, state: "idle", latest: this.available, notes: this.availableNotes, message: "" };
        this.notify();
      }, 20).unref?.();
    } else if (what === "install") {
      const passed = typeof from?.path === "string";
      if (passed) {
        this.passedOn.push({ port: from!.port!, path: from!.path!, version: from!.version! });
        this.update.latest = from!.version!;
      } else if (this.downloadFails) {
        this.update.state = "installing";
        setTimeout(() => (this.update = { ...this.update, state: "failed", message: this.downloadFails }), 20).unref?.();
        return { result: { version: this.version, auto: true, lastCheck: 1, ...this.update } };
      }
      if (!this.update.latest) return { error: { code: 400, message: "Check for an update first." } };
      const target = this.update.latest;
      this.update.state = "installing";
      this.update.progress = 0;
      const step = setInterval(() => {
        this.update.progress = Math.min(100, this.update.progress + 50);
        if (this.update.progress < 100) return;
        clearInterval(step);
        this.update.state = "done";
        setTimeout(() => {
          const old = this.version;
          this.update = { latest: "", notes: "", state: "idle", progress: 0, message: "", trying: !this.newVersionFails };
          this.restart(this.newVersionFails ? old : target);
          if (!this.newVersionFails) setTimeout(() => (this.update.trying = false), 80).unref?.();
        }, 20).unref?.();
      }, 15);
      step.unref?.();
    }
    return { result: { version: this.version, auto: true, lastCheck: 1, ...this.update } };
  }

  /** Something changed on the device itself (its button, a new reading): every hub is told at once. */
  notify() {
    for (const c of this.conns) if (c.send) this.secret(c, { method: "NotifyStatus", params: this.status() });
  }

  private connected(ws: Channel, messages: (on: { message(buf: Buffer, isBinary: boolean): void; close(): void }) => void) {
    const conn: Conn = { ch: ws };
    this.conns.add(conn);
    const salt = crypto.randomBytes(16);
    ws.send(JSON.stringify({
      hello: { zherodius: 2, serial: this.serial, name: this.name, version: this.version, ...(this.boardId ? { boardId: this.boardId } : {}), key: hex(this.key.pub), pairing: this.pairingCode !== null, ...(this.pairingCode ? { salt: hex(salt) } : {}) },
    }));
    let verifier: ReturnType<typeof spakeVerifier> | null = null;
    let pairingHub: { key: string; name: string } | null = null;
    messages({ close: () => this.conns.delete(conn), message: (buf, isBinary) => {
      if (!isBinary) {
        const pair = JSON.parse(buf.toString()).pair;
        if (pair?.share && this.pairingCode) {
          const hubKey = unhex(pair.key);
          const s = spakeSecrets(this.pairingCode, salt, hubKey, this.key.pub);
          verifier = spakeVerifier({ idProver: hubKey, idVerifier: this.key.pub, w0: s.w0, L: spakeL(s.w1) }, unhex(pair.share));
          pairingHub = { key: pair.key, name: pair.hub };
          ws.send(JSON.stringify({ pair: { share: hex(verifier.shareV), confirm: hex(verifier.confirmV) } }));
        } else if (pair?.confirm && verifier && pairingHub) {
          if (verifier.check(unhex(pair.confirm))) {
            this.pairedHubs.set(pairingHub.key, pairingHub.name);
            ws.send(JSON.stringify({ pair: { ok: true } }));
          } else {
            ws.send(JSON.stringify({ pair: { error: "The pairing code is not right." } }));
          }
          ws.close();
        } else {
          ws.close();
        }
        return;
      }
      if (!conn.send) {
        const res = noiseResponder({ s: this.key });
        const m1 = res.readMessage1(buf);
        if (!this.pairedHubs.has(hex(m1.hubKey))) {
          ws.send(JSON.stringify({ line: { error: "This hub is not paired with this device." } }));
          ws.close();
          return;
        }
        const m2 = res.writeMessage2();
        ws.send(m2.message);
        conn.send = m2.send;
        conn.recv = m2.recv;
        return;
      }
      let ask: { id: number; method: string; params?: { id?: number; on?: boolean } };
      try {
        ask = JSON.parse(conn.recv!.decrypt(Buffer.alloc(0), buf).toString());
      } catch {
        ws.close();
        return;
      }
      this.asked.push(ask.method);
      this.answer(conn, ask);
    } });
  }

  private answer(conn: Conn, ask: { id: number; method: string; params?: { id?: number; on?: boolean; name?: string; do?: string; level?: number; rgb?: number[] } }) {
    const reply = (body: object) => this.secret(conn, { id: ask.id, ...body });
    if (ask.method === "Zh.GetInfo") return reply({ result: this.info });
    if (ask.method === "Zh.GetStatus") return reply({ result: this.status() });
    if (ask.method === "Relay.Set" || ask.method === "Relay.Toggle") {
      const id = Number(ask.params?.id);
      if (!this.relays.has(id)) return reply({ error: { code: 400, message: "There is no relay with that number." } });
      if (!this.answers) return;
      const on = ask.method === "Relay.Set" ? Boolean(ask.params?.on) : !this.relays.get(id);
      this.relays.set(id, on);
      reply({ result: { on } });
      this.notify();
      return;
    }
    if (ask.method === "Light.Set") {
      const l = this.lights.get(Number(ask.params?.id));
      if (!l) return reply({ error: { code: 400, message: "No light with that id." } });
      if (typeof ask.params?.on === "boolean") l.on = ask.params.on;
      if (typeof ask.params?.level === "number") l.level = ask.params.level;
      if (Array.isArray(ask.params?.rgb) && l.rgb) l.rgb = ask.params.rgb;
      reply({ result: { ...l } });
      this.notify();
      return;
    }
    if (ask.method === "Buzzer.Sound") {
      const id = Number(ask.params?.id);
      if (!this.buzzers.has(id)) return reply({ error: { code: 400, message: "No buzzer with that id." } });
      this.buzzers.set(id, ask.params?.on !== false);
      reply({ result: { on: this.buzzers.get(id) } });
      this.notify();
      return;
    }
    if (ask.method === "Zh.SetHubName" && this.knowsHubName) {
      // The hub on this line has a new name: only that hub's entry changes.
      const key = [...this.pairedHubs.keys()][0];
      if (key && ask.params?.name) this.pairedHubs.set(key, ask.params.name);
      return reply({ result: {} });
    }
    if (ask.method === "Zh.Unpair" && this.knowsUnpair) return reply({ result: {} });
    if (ask.method === "Zh.GetUpdate" && this.knowsUpdates) return reply(this.updateAnswer());
    if (ask.method === "Zh.Update" && this.knowsUpdates) {
      const pa = ask.params as { do?: string; port?: number; path?: string; version?: string } | undefined;
      return reply(this.updateAnswer(pa?.do, pa));
    }
    reply({ error: { code: 400, message: "Unknown method." } });
  }

  private secret(conn: Conn, body: object) {
    conn.ch.send(conn.send!.encrypt(Buffer.alloc(0), Buffer.from(JSON.stringify(body))));
  }
}

function wsChannel(ws: WebSocket): Channel {
  return { send: (m) => ws.send(m), close: () => ws.close(), drop: () => ws.terminate() };
}
function wsMessages(ws: WebSocket, on: { message(buf: Buffer, isBinary: boolean): void; close(): void }) {
  ws.on("message", (data, isBinary) => on.message(Buffer.from(data as Buffer), isBinary));
  ws.on("close", () => on.close());
}

/** The line port's messages: 1 byte kind (1 = words, 2 = bytes), 2 bytes length (high byte first), the message. */
function tcpChannel(sock: net.Socket): Channel {
  return {
    send: (m) => {
      const body = typeof m === "string" ? Buffer.from(m, "utf8") : m;
      const head = Buffer.from([typeof m === "string" ? 1 : 2, body.length >> 8, body.length & 0xff]);
      sock.write(Buffer.concat([head, body]));
    },
    close: () => sock.end(),
    drop: () => sock.destroy(),
  };
}
function tcpMessages(sock: net.Socket, on: { message(buf: Buffer, isBinary: boolean): void; close(): void }) {
  let pending: Buffer = Buffer.alloc(0);
  sock.on("data", (d: Buffer) => {
    pending = Buffer.concat([pending, d]);
    while (pending.length >= 3) {
      const n = pending.readUInt16BE(1);
      if (pending.length < 3 + n) return;
      const kind = pending[0];
      const body = Buffer.from(pending.subarray(3, 3 + n));
      pending = pending.subarray(3 + n);
      on.message(body, kind === 2);
    }
  });
  sock.on("close", () => on.close());
  sock.on("error", () => sock.destroy());
}
