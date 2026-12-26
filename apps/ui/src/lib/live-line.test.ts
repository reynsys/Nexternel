import assert from "node:assert/strict";
import test, { mock } from "node:test";

// A screen without a browser: just enough for connectLiveSocket.
type Fake = { url: string; readyState: number; sent: string[]; closed: boolean; onopen: (() => void) | null; onmessage: ((m: { data: string }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null };
const sockets: Fake[] = [];
class FakeSocket implements Fake {
  static OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.closed = true;
  }
}
const store = new Map<string, string>([["nexternel_access_token", "x.e30.y"]]);
const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: () => {}, removeItem: () => {} };
Object.assign(globalThis, {
  WebSocket: FakeSocket,
  sessionStorage: storage,
  localStorage: storage,
  document: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
});

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
Object.assign(globalThis, { window: Object.assign(globalThis, { location: { origin: "http://nx" }, addEventListener() {}, removeEventListener() {} }) });

// Ordinary requests: `answer` is what Nexternel says, null when it cannot be reached.
let answer: { status: number; body: object } | null = null;
let asked: string[] = [];
globalThis.fetch = (async (url: string) => {
  asked.push(String(url));
  if (!answer) throw new TypeError("Failed to fetch");
  return new Response(JSON.stringify(answer.body), { status: answer.status });
}) as typeof fetch;

const { connectLiveSocket, LIVE_PING_MS, LIVE_ANSWER_MS, LIVE_ASK_MS, LIVE_ASK_FIRST_MS } = await import("../api.ts");
const { linesDownSince } = await import("./live-line.ts");

const open = (s: Fake) => {
  s.readyState = 1;
  s.onopen?.();
};
const hear = (s: Fake, msg: object) => s.onmessage?.({ data: JSON.stringify(msg) });
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
};

test("a line that goes quiet is given up and connects again", async () => {
  sockets.length = 0;
  const heard: string[] = [];
  const stop = connectLiveSocket((ev) => heard.push(ev.type), "changes");
  await flush();
  assert.equal(sockets.length, 1);
  const first = sockets[0];
  open(first);
  hear(first, { type: "hello" });
  assert.equal(linesDownSince(), null, "the line works");

  // Nexternel answers "are you there?": the line stays.
  mock.timers.tick(LIVE_PING_MS);
  assert.equal(first.sent.at(-1), JSON.stringify({ type: "ping" }));
  hear(first, { type: "pong" });
  mock.timers.tick(LIVE_ANSWER_MS);
  assert.equal(first.closed, false);
  assert.equal(linesDownSince(), null);

  // The Wi-Fi drops without the browser noticing: no answer, no close.
  mock.timers.tick(LIVE_PING_MS - LIVE_ANSWER_MS);
  mock.timers.tick(LIVE_ANSWER_MS);
  assert.equal(first.closed, true, "the silent line is given up");
  assert.notEqual(linesDownSince(), null, "the screen knows it cannot reach Nexternel");

  // It connects again by itself; the first message brings the screen up to date.
  mock.timers.tick(1000);
  await flush();
  assert.equal(sockets.length, 2);
  const second = sockets[1];
  open(second);
  hear(second, { type: "hello" });
  assert.equal(linesDownSince(), null, "back: the message goes");
  assert.deepEqual(heard, ["hello", "pong", "hello"]);
  stop();
});

test("a connection that never answers is given up too, and tried again", async () => {
  sockets.length = 0;
  const stop = connectLiveSocket(() => {});
  await flush();
  assert.equal(sockets.length, 1);
  mock.timers.tick(LIVE_ANSWER_MS); // never opened, never greeted
  assert.equal(sockets[0].closed, true);
  assert.notEqual(linesDownSince(), null);
  mock.timers.tick(30_000);
  await flush();
  assert.ok(sockets.length >= 2, "keeps trying");
  stop();
  assert.equal(linesDownSince(), null, "a line closed on purpose is not 'cannot reach'");
});

test("a server that closes the line (restart) is reported and reconnected", async () => {
  sockets.length = 0;
  const stop = connectLiveSocket(() => {});
  await flush();
  open(sockets[0]);
  hear(sockets[0], { type: "hello" });
  sockets[0].onclose?.();
  assert.notEqual(linesDownSince(), null);
  mock.timers.tick(1000);
  await flush();
  assert.equal(sockets.length, 2);
  open(sockets[1]);
  hear(sockets[1], { type: "hello" });
  assert.equal(linesDownSince(), null);
  stop();
});

test("the browser holds the line back while Nexternel answers: no message, and the screen stays up to date", async () => {
  sockets.length = 0;
  asked = [];
  answer = { status: 200, body: { events: [{ type: "hello", channel: "changes" }] } };
  const heard: string[] = [];
  const stop = connectLiveSocket((ev) => heard.push(ev.type), "changes");
  await flush();
  mock.timers.tick(LIVE_ANSWER_MS); // the line never opens
  mock.timers.tick(LIVE_ASK_FIRST_MS);
  await flush();
  assert.ok(asked.at(-1)?.endsWith("/api/v1/live?channel=changes"));
  assert.equal(linesDownSince(), null, "Nexternel answers: it can be reached");
  assert.deepEqual(heard, ["hello"], "what the line would have said");

  // It keeps asking and keeps trying to connect, every few seconds; giving up again is no message.
  for (let i = 0; i < 40; i++) {
    mock.timers.tick(1000);
    await flush();
  }
  assert.equal(linesDownSince(), null);
  assert.ok(heard.length >= 4, `asked every ${LIVE_ASK_MS} ms`);
  assert.ok(sockets.length >= 4);

  // Now it really cannot be reached.
  answer = null;
  mock.timers.tick(LIVE_ASK_MS);
  await flush();
  assert.notEqual(linesDownSince(), null);

  // The line is back: nothing is asked any more.
  mock.timers.tick(5000);
  await flush();
  const last = sockets.at(-1)!;
  open(last);
  hear(last, { type: "hello" });
  assert.equal(linesDownSince(), null);
  const before = asked.length;
  mock.timers.tick(LIVE_ASK_MS * 2);
  await flush();
  assert.equal(asked.length, before);
  stop();
});

test("Nexternel restarting (502) is not an answer; a refusal is", async () => {
  sockets.length = 0;
  answer = { status: 502, body: {} };
  const stop = connectLiveSocket(() => {});
  await flush();
  mock.timers.tick(LIVE_ANSWER_MS);
  mock.timers.tick(LIVE_ASK_FIRST_MS);
  await flush();
  assert.notEqual(linesDownSince(), null);
  answer = { status: 403, body: { error: "no" } };
  mock.timers.tick(3000);
  await flush();
  assert.equal(linesDownSince(), null);
  stop();
  answer = null;
});
