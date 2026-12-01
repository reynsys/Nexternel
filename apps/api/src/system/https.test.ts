import assert from "node:assert/strict";
import test from "node:test";
import { buildCaddyfile, homeNames, validName } from "./https.js";

const base = { enabled: true, extraNames: [], domain: null };

test("home certificate covers the server address, nexternel.local and localhost", () => {
  assert.deepEqual(homeNames({ ...base, extraNames: ["damn-server"] }, "192.0.2.10"), [
    "192.0.2.10",
    "nexternel.local",
    "localhost",
    "damn-server",
  ]);
});

test("home certificate uses the name the network gave this server (nexternel-2.local)", () => {
  assert.deepEqual(homeNames(base, "192.0.2.10", "nexternel-2.local"), ["192.0.2.10", "nexternel-2.local", "localhost"]);
});

test("plain http is the normal address; the home certificate is offered but never forced", () => {
  const c = buildCaddyfile(base, "192.0.2.10", false);
  assert.match(c, /default_sni 192\.0\.2\.10/);
  assert.match(c, /https:\/\/192\.0\.2\.10, https:\/\/nexternel\.local, https:\/\/localhost \{\n\ttls internal/);
  assert.doesNotMatch(c, /\tredir /);
  assert.match(c, /auto_https disable_redirects/);
  assert.match(c, /http:\/\/:80, http:\/\/:8080 \{[\s\S]*reverse_proxy ui:80/);
});

test("with a trusted name, plain http forwards to it", () => {
  const c = buildCaddyfile({ ...base, domain: "smith.example.net" }, "192.0.2.10", true);
  assert.match(c, /redir https:\/\/smith\.example\.net\{uri\} permanent/);
  // except the updates Nexternel passes on to Zherodius devices: they take them over plain http
  assert.match(c, /http:\/\/:80, http:\/\/:8080 \{[\s\S]*\thandle \/api\/v1\/zherodius\/update-file\/\* \{\n\t\treverse_proxy ui:80\n\t\}[\s\S]*redir https/);
});

test("secure off: plain http only, still offering the certificate", () => {
  const c = buildCaddyfile({ ...base, enabled: false }, "192.0.2.10", false);
  assert.doesNotMatch(c, /https:\/\//);
  assert.match(c, /reverse_proxy ui:80/);
});

test("own domain is served only once its certificate is there", () => {
  const withDomain = { ...base, domain: "home.example.com" };
  assert.doesNotMatch(buildCaddyfile(withDomain, "10.0.0.2", false), /home\.example\.com/);
  assert.match(buildCaddyfile(withDomain, "10.0.0.2", true), /tls \/etc\/caddy\/certs\/home\.example\.com\.crt/);
});

test("browser-safety headers are on the pages Nexternel serves", () => {
  const home = buildCaddyfile(base, "192.0.2.10", false);
  for (const h of ["X-Content-Type-Options nosniff", "X-Frame-Options SAMEORIGIN", "Referrer-Policy strict-origin-when-cross-origin", "frame-ancestors 'self'", "-Server"]) {
    assert.ok(home.includes(h), `home config missing ${h}`);
  }
  // Also on the outside entrance and when the padlock is off.
  assert.match(buildCaddyfile(base, "192.0.2.10", false, "smith.nexternel.net"), /X-Frame-Options SAMEORIGIN/);
  assert.match(buildCaddyfile({ ...base, enabled: false }, "192.0.2.10", false), /X-Frame-Options SAMEORIGIN/);
});

test("names are checked", () => {
  assert.equal(validName("damn-server"), true);
  assert.equal(validName("192.168.1.20"), true);
  assert.equal(validName("bad name"), false);
  assert.equal(validName("x}\nimport /etc/passwd"), false);
});

test("Nexternel Anywhere: outside entrance with its own padlock, real visitor address, marked outside", () => {
  const c = buildCaddyfile(base, "192.0.2.10", false, "smith.nexternel.net");
  assert.match(c, /servers :8443 \{\n\t\tlistener_wrappers \{\n\t\t\tproxy_protocol \{[\s\S]*?\t\t\ttls\n/);
  assert.match(c, /https:\/\/smith\.nexternel\.net:8443 \{\n\trequest_header x-nexternel-entrance outside\n/);
  // Its certificate is a public one Caddy gets itself, not the home certificate.
  const site = c.slice(c.indexOf("https://smith.nexternel.net:8443"));
  assert.doesNotMatch(site.slice(0, site.indexOf("}")), /tls internal/);
  // Still there with the home padlock switched off.
  assert.match(buildCaddyfile({ ...base, enabled: false }, "192.0.2.10", false, "smith.nexternel.net"), /https:\/\/smith\.nexternel\.net:8443/);
  // Not there when Anywhere is off.
  assert.doesNotMatch(buildCaddyfile(base, "192.0.2.10", false), /8443|proxy_protocol/);
});
