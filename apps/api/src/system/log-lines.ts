/**
 * What Nexternel's parts write in their logs, made fit to keep and to show: which lines are errors,
 * what they mean in plain words, and never a password. No connections here, so all of it is tested.
 */
export type LogLevel = "error" | "warning";
export type LogLine = { level: LogLevel; text: string };

/** Container (without "nexternel-") → the name an owner sees. */
export const PARTS: Record<string, string> = {
  api: "Nexternel",
  ui: "Pages",
  caddy: "Addresses",
  postgres: "Database",
  influxdb: "History",
  mosquitto: "Device messages",
  esphome: "ESPHome",
  go2rtc: "Cameras",
  plugins: "Extensions",
  "local-name": "Local name",
  "door-link": "Nexternel Anywhere",
  matter: "Matter",
  zigbee: "Zigbee",
  traccar: "GPS tracking",
  "traccar-db": "GPS database",
  "traccar-cleanup": "GPS clean-up",
};

const HIDDEN = "[hidden]";
const SECRET_WORD = "(?:[\\w-]*(?:password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|setup[_-]?code|authorization|cookie)[\\w-]*|psk)";

/** Everything secret out: this server's own passwords, sign-in passes, logins in addresses, "password: …". */
export function redactSecrets(text: string, known: readonly string[] = []): string {
  let out = text;
  for (const s of known) if (s.length >= 6) out = out.split(s).join(HIDDEN);
  return (
    out
      .replace(/eyJ[\w-]+(?:\.[\w-]+)*/g, HIDDEN)
      .replace(/\b(bearer|basic)\s+[\w.~+/=-]{6,}/gi, `$1 ${HIDDEN}`)
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@"']+@/gi, `$1${HIDDEN}@`)
      .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN)
      // "password": "x", password=x, token: x (JSON, addresses, settings files)
      .replace(new RegExp(`(["']?\\b${SECRET_WORD}["']?\\s*[:=]\\s*)(\\[[^\\]]*\\]|"(?:[^"\\\\]|\\\\.)*"|'[^']*'|[^\\s"',&;}]+)`, "gi"), (all, name: string, value: string) =>
        value.includes(HIDDEN) || /^(true|false|null|undefined)$/i.test(value) ? all : `${name}${HIDDEN}`
      )
  );
}

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "").trim();

/** Said at every start, or when a browser leaves a page half way: nothing is wrong. */
const CHATTER =
  /exiting; byeee|no automatic HTTPS will be applied|HTTP\/3 skipped|HTTP\/2 skipped|WITHOUT AUTHENTICATION|sun\.misc\.Unsafe|terminally deprecated|maintainers of class|Cannot write to closing transport|terminating connection due to administrator command|the database system is (?:starting up|shutting down)|Error handling request from\b|aborting with incomplete response|argument is deprecated/i;

function json(line: string): Record<string, unknown> | null {
  if (!line.startsWith("{")) return null;
  try {
    return JSON.parse(line) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The error or warning in one line of a part's log, or null for everything else. */
export function readLine(part: string, raw: string): LogLine | null {
  const line = plain(raw);
  if (!line || CHATTER.test(line)) return null;
  const found = (level: LogLevel, text: string): LogLine => ({ level, text: text.trim().slice(0, 600) });
  const j = json(line);
  if (part === "api" && j) {
    const level = Number(j.level);
    if (!(level >= 40)) return null;
    const err = (j.err ?? j.error) as { message?: string } | string | undefined;
    const why = typeof err === "string" ? err : err?.message;
    const text = [j.msg, why].filter((x, i, all) => typeof x === "string" && x && all.indexOf(x) === i).join(": ");
    return text ? found(level >= 50 ? "error" : "warning", text) : null;
  }
  if (part === "caddy" && j) {
    if (j.level !== "error" && j.level !== "warn") return null;
    const why = typeof j.error === "string" ? `: ${j.error}` : "";
    return found(j.level === "error" ? "error" : "warning", `${String(j.msg ?? "")}${why}`);
  }
  if (part === "ui") {
    const m = /\[(error|crit|alert|emerg)\] \d+#\d+: (?:\*\d+ )?(.*)/.exec(line);
    // Who asked for what is in the full log; the message is enough here.
    return m ? found("error", m[2]!.replace(/, client: .*$/, "")) : null;
  }
  if (part === "postgres" || part === "traccar-db") {
    const m = /\b(ERROR|FATAL|PANIC):\s+(.*)/.exec(line);
    return m ? found("error", m[2]!) : null;
  }
  if (part === "influxdb") {
    const m = /\blvl=(error|warn)\b/.exec(line);
    return m ? found(m[1] === "error" ? "error" : "warning", line.replace(/^ts=\S+ /, "").replace(/\blog_id=\S+ /, "")) : null;
  }
  if (part === "go2rtc") {
    const m = /^[\d:.]+ (WRN|ERR|FTL) (?:\S+\.go:\d+ > )?(.*)/.exec(line);
    return m ? found(m[1] === "WRN" ? "warning" : "error", m[2]!) : null;
  }
  if (part === "mosquitto") {
    const m = /(?:^|\s)(Error|Warning): (.*)/.exec(line);
    return m ? found(m[1] === "Error" ? "error" : "warning", m[2]!) : null;
  }
  if (part === "esphome") {
    const m = /^\S+ \S+ (ERROR|CRITICAL|WARNING|INFO|DEBUG) \(\w+\) \[[^\]]*\] ?(.*)/.exec(line);
    if (m) return m[2] && !/INFO|DEBUG/.test(m[1]!) ? found(m[1] === "WARNING" ? "warning" : "error", m[2]) : null;
  }
  // The others write plain sentences: a clear mark at the start of the message, or a failure in words.
  const mark = /(?:^|[\s[])(ERROR|FATAL|CRITICAL|WARNING|WARN)\b[\]:]?/i.exec(line.slice(0, 80));
  if (mark && mark[1] === mark[1]!.toUpperCase()) return found(/^WARN/.test(mark[1]!) ? "warning" : "error", line);
  if (/\b(?:error|failed|cannot|could not|exception|uncaught)\b/i.test(line) && !/\b(?:0|no) (?:errors?|failed)\b/i.test(line)) return found("error", line);
  return null;
}

/** Known messages in plain words. */
const MEANING: [RegExp, string][] = [
  [
    /connect\(\) failed \(111|connection refused|cannot reach the API|server misbehaving|host not found in upstream|no live upstreams|prematurely closed connection/i,
    "Another part of Nexternel did not answer. Normal for a moment during an update or a restart.",
  ],
  [/no space left on device|disk full|could not extend file/i, "The server's disk is full."],
  [/out of memory|ENOMEM|cannot allocate memory/i, "The server ran out of memory."],
  [/password authentication failed|not authori[sz]ed|authentication failed|\b401\b.*unauthori[sz]ed/i, "A name or password was refused."],
  [/ENOTFOUND|EAI_AGAIN|temporary failure in name resolution|no such host|getaddrinfo/i, "An address could not be found. Check the server's internet connection."],
  [/i\/o timeout|ETIMEDOUT|timed? ?out|EHOSTUNREACH|no route to host/i, "Something on the network did not answer in time."],
  [/address already in use|port is already allocated/i, "Another program on the server uses a port that Nexternel needs."],
];

export function meaningOf(text: string): string | null {
  return MEANING.find(([rx]) => rx.test(text))?.[1] ?? null;
}

/** The same message with other numbers, addresses or ids counts as the same. */
export function sameKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/g, "#")
    .replace(/\b0x[0-9a-f]+\b|\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/g, "#")
    .replace(/\d+/g, "#")
    .replace(/"[^"]{0,200}"/g, '"#"')
    .slice(0, 300);
}

/** Docker's log stream: blocks with an 8-byte head (stream, length), or plain text for a terminal. */
export function dockerText(buf: Buffer): string {
  const framed = buf.length >= 8 && buf[0]! <= 2 && buf[1] === 0 && buf[2] === 0 && buf[3] === 0;
  if (!framed) return buf.toString("utf8");
  const parts: Buffer[] = [];
  for (let at = 0; at + 8 <= buf.length; ) {
    const end = at + 8 + buf.readUInt32BE(at + 4);
    parts.push(buf.subarray(at + 8, Math.min(end, buf.length)));
    at = end;
  }
  return Buffer.concat(parts).toString("utf8");
}

/** "2026-12-27T12:03:33.123456789Z message" → its time and the message. */
export function splitStamp(line: string): { at: string; text: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z) ?(.*)$/.exec(line);
  return m ? { at: m[1]!, text: m[2]! } : null;
}

/** Docker leaves zeros off the end of the time, so times are compared at full length. */
export function fullStamp(at: string): string {
  const [head, frac = ""] = at.replace(/Z$/, "").split(".");
  return `${head}.${frac.padEnd(9, "0").slice(0, 9)}Z`;
}
