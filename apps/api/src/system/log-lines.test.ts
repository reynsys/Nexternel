import assert from "node:assert/strict";
import { test } from "node:test";
import { dockerText, fullStamp, meaningOf, readLine, redactSecrets, sameKey, splitStamp } from "./log-lines.js";
import { ownSecrets } from "./log-keeper.js";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VybmFtZSI6IndhbGwifQ.abc-DEF_123";

test("no password, pass or login gets through", () => {
  const lines = [
    `request: "GET /api/v1/ws?access_token=${JWT} HTTP/1.1"`,
    `Authorization: Bearer ${JWT}`,
    `{"headers":{"Cookie":["session=Saturn77"],"X-Nexternel-Token":["Saturn77"]}}`,
    `rtsp://admin:Saturn77@192.168.1.30/ch01`,
    `postgresql://nexternel:Saturn77@postgres:5432/nexternel`,
    `wifi password: Saturn77`,
    `{"password":"Saturn77","api_key":"Saturn77"}`,
    `MQTT_PASSWORD=Saturn77 SETUP_CODE=Saturn77`,
    `POST /x?licence_key=1&token=Saturn77&a=1`,
    `mqtt login nexternel / Saturn77`,
  ];
  for (const l of lines) {
    const out = redactSecrets(l, ["Saturn77"]);
    assert.ok(!out.includes("Saturn77") && !out.includes("eyJ"), out);
  }
  // Without knowing the value: everything that is marked as secret.
  for (const l of lines.slice(0, 9)) {
    const out = redactSecrets(l);
    assert.ok(!out.includes("Saturn77") && !out.includes("eyJ"), out);
  }
  assert.equal(redactSecrets("Living room lamp: on, 21.5 °C"), "Living room lamp: on, 21.5 °C");
});

test("this server's own secrets come from its settings", () => {
  const s = ownSecrets({ DATABASE_URL: "postgresql://nexternel:pg%2Dpass99@postgres/x", MQTT_PASSWORD: "mqttpass99", INFLUXDB_TOKEN: "influx99", SETUP_CODE: "ABCD-2345", TZ: "Europe/London", POSTGRES_USER: "nexternel" });
  for (const x of ["pg%2Dpass99", "pg-pass99", "mqttpass99", "influx99", "ABCD-2345"]) assert.ok(s.includes(x), x);
  assert.ok(!s.includes("nexternel") && !s.includes("Europe/London"));
});

test("errors are found in each part's own way of writing", () => {
  assert.deepEqual(readLine("api", `{"level":50,"time":1,"err":{"message":"boom"},"msg":"backup failed"}`), { level: "error", text: "backup failed: boom" });
  assert.deepEqual(readLine("api", `{"level":40,"msg":"login refused"}`), { level: "warning", text: "login refused" });
  assert.deepEqual(
    readLine("ui", `2026/12/27 12:03:33 [error] 29#29: *1 connect() failed (111: Connection refused) while connecting to upstream, client: 172.18.0.5, server: _, request: "GET /api/v1/live HTTP/1.1"`),
    { level: "error", text: "connect() failed (111: Connection refused) while connecting to upstream" }
  );
  assert.deepEqual(readLine("caddy", `{"level":"error","ts":1.2,"msg":"dial tcp 172.18.0.7:80: connect: connection refused","request":{"uri":"/x"}}`), {
    level: "error",
    text: "dial tcp 172.18.0.7:80: connect: connection refused",
  });
  assert.deepEqual(readLine("postgres", `2026-12-26 07:21:32.554 GMT [1] ERROR:  operator does not exist: uuid = text`), { level: "error", text: "operator does not exist: uuid = text" });
  assert.equal(readLine("go2rtc", `00:01:04.312 WRN github.com/x/producer.go:170 > error="i/o timeout"`)?.text, `error="i/o timeout"`);
  assert.equal(readLine("mosquitto", "1798: Error: Address in use")?.level, "error");
  assert.equal(readLine("esphome", "2026-11-07 14:32:08.758 ERROR (MainThread) [x] Broken")?.level, "error");
  assert.equal(readLine("zigbee", "[2026-12-27 10:00:00] error: z2m: Failed to start")?.level, "error");
  assert.equal(readLine("plugins", "cannot reach the API: fetch failed")?.level, "error");
});

test("ordinary lines and the usual words at every start are left out", () => {
  const quiet: [string, string][] = [
    ["api", `{"level":30,"errors":[],"msg":"cameras synced"}`],
    ["ui", `172.18.0.5 - - "GET /error HTTP/1.1" 200`],
    ["caddy", `{"level":"warn","msg":"exiting; byeee!! 👋","signal":"SIGTERM"}`],
    ["caddy", `{"level":"warn","msg":"HTTP/3 skipped because it requires TLS"}`],
    ["postgres", `2026-12-26 GMT [27] LOG:  checkpoint starting: time`],
    ["traccar-db", `2026-12-14 GMT [9] FATAL:  terminating connection due to administrator command`],
    ["traccar", "WARNING: sun.misc.Unsafe::staticFieldBase will be removed in a future release"],
    ["influxdb", "ts=2026-12-01T04:10:00Z lvl=info msg=added error_count=0"],
    ["local-name", "answers nexternel.local, 0 errors"],
    ["caddy", `{"level":"warn","msg":"aborting with incomplete response","error":"reading: context canceled"}`],
    ["esphome", "2026-11-07 14:34:38.901 INFO (MainThread) [runner] Job 1 failed (exit code 1)"],
    ["esphome", "2026-10-30 17:32:21.180 WARNING (MainThread) [esphome_device_builder] "],
    ["api", ""],
  ];
  for (const [part, line] of quiet) assert.equal(readLine(part, line), null, line);
});

test("known messages in plain words", () => {
  assert.match(meaningOf("dial tcp 172.18.0.7:80: connect: connection refused")!, /did not answer/);
  assert.equal(meaningOf("write: no space left on device"), "The server's disk is full.");
  assert.equal(meaningOf("something new"), null);
});

test("the same message with other numbers is the same", () => {
  assert.equal(sameKey("dial tcp 172.18.0.7:80 refused"), sameKey("dial tcp 172.18.0.12:80 refused"));
  assert.equal(sameKey("device 3f2504e0-4f89-11d3-9a0c-0305e82c3301 gone"), sameKey("device 9b2504e0-4f89-11d3-9a0c-0305e82c3302 gone"));
  assert.notEqual(sameKey("disk full"), sameKey("disk slow"));
});

test("Docker's stream and times", () => {
  const block = (s: string) => {
    const head = Buffer.alloc(8);
    head[0] = 2;
    head.writeUInt32BE(Buffer.byteLength(s), 4);
    return Buffer.concat([head, Buffer.from(s)]);
  };
  assert.equal(dockerText(Buffer.concat([block("één\n"), block("two\n")])), "één\ntwo\n");
  assert.equal(dockerText(Buffer.from("plain text")), "plain text");
  assert.deepEqual(splitStamp("2026-12-27T12:03:33.12Z hello there"), { at: "2026-12-27T12:03:33.12Z", text: "hello there" });
  assert.equal(splitStamp("no time"), null);
  assert.ok(fullStamp("2026-12-27T12:03:33.12Z") < fullStamp("2026-12-27T12:03:33.120000001Z"));
  assert.equal(fullStamp("2026-12-27T12:03:33Z"), "2026-12-27T12:03:33.000000000Z");
});
