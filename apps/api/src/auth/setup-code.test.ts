import assert from "node:assert/strict";
import { test } from "node:test";
import { dockerGateways, setupCodeNeeded, setupCodeRight } from "./setup-code.js";

const GATEWAYS = ["172.18.0.1", "172.19.0.1"];
const from = (ip: string, headers: Record<string, string> = {}) => ({ ip, headers });

test("at home no code is asked", () => {
  for (const ip of ["192.168.1.44", "10.0.0.7", "172.20.5.9", "100.101.2.3", "::ffff:192.168.1.44"]) {
    assert.equal(setupCodeNeeded(from(ip), "192.168.1.20", GATEWAYS), false, ip);
  }
});

test("a visitor from the internet is asked", () => {
  for (const ip of ["203.0.113.9", "2001:db8::9"]) {
    assert.equal(setupCodeNeeded(from(ip), "192.168.1.20", GATEWAYS), true, ip);
  }
});

test("a server with an internet address always asks", () => {
  for (const ip of ["203.0.113.9", "10.0.0.7", "172.18.0.1", "127.0.0.1"]) {
    assert.equal(setupCodeNeeded(from(ip), "198.51.100.4", GATEWAYS), true, ip);
  }
});

test("Docker's gateway (IPv6 visitors) and the outside entrance are asked", () => {
  assert.equal(setupCodeNeeded(from("172.18.0.1"), "10.0.0.4", GATEWAYS), true);
  assert.equal(setupCodeNeeded(from("::ffff:172.19.0.1"), "10.0.0.4", GATEWAYS), true);
  assert.equal(setupCodeNeeded(from("192.168.1.44", { "x-nexternel-entrance": "outside" }), "192.168.1.20", GATEWAYS), true);
});

test("an unknown server address leaves it to the visitor's address", () => {
  assert.equal(setupCodeNeeded(from("192.168.1.44"), "", GATEWAYS), false);
  assert.equal(setupCodeNeeded(from("203.0.113.9"), "", GATEWAYS), true);
});

test("the gateway of each Docker network", () => {
  const v4 = (address: string, netmask: string, internal = false) =>
    ({ address, netmask, family: "IPv4", internal, mac: "", cidr: null }) as const;
  assert.deepEqual(
    dockerGateways({ lo: [v4("127.0.0.1", "255.0.0.0", true)], eth0: [v4("172.18.0.9", "255.255.0.0")], eth1: [v4("192.168.48.5", "255.255.240.0")] }),
    ["172.18.0.1", "192.168.48.1"]
  );
});

test("the code: capitals, spaces and the dash do not matter", () => {
  for (const ok of ["ABCD-2345", "abcd2345", " abcd 2345 "]) assert.equal(setupCodeRight(ok, "ABCD-2345"), true, ok);
  for (const no of ["", "ABCD-2346", "ABCD-234", undefined, 5]) assert.equal(setupCodeRight(no, "ABCD-2345"), false, String(no));
});

test("a server without a code lets nobody in from the internet", () => {
  assert.equal(setupCodeRight("", ""), false);
  assert.equal(setupCodeRight("ABCD-2345", ""), false);
});
