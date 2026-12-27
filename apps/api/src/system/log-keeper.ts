import http from "node:http";
import { getPool } from "../db.js";
import { readCarriedMqttLogin } from "../mqtt-login.js";
import { dockerText, fullStamp, meaningOf, PARTS, readLine, redactSecrets, sameKey, splitStamp, type LogLevel } from "./log-lines.js";

/**
 * Keeps the errors and warnings of every part of Nexternel for 30 days. Docker throws a part's log away
 * when an update replaces the part, so once a minute, and once more when Nexternel stops, what is new
 * is read and the errors are kept in the database (Settings → System → Logs).
 */
const EVERY_MS = 60_000;
const KEEP_DAYS = 30;
const KEEP_ROWS = 5_000;
/** The first time, this far back. */
const FIRST_LOOK_MS = 7 * 86_400_000;
/** The same message again within this time is counted on the same line. */
const SAME_LINE = "1 hour";
const MAX_BYTES = 8_000_000;

type Log = { warn: (obj: unknown, msg: string) => void };

export async function ensureLogSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS part_log (
      id       BIGSERIAL PRIMARY KEY,
      part     VARCHAR(40) NOT NULL,
      level    VARCHAR(10) NOT NULL,
      text     TEXT NOT NULL,
      same_key TEXT NOT NULL,
      first_at TIMESTAMPTZ NOT NULL,
      last_at  TIMESTAMPTZ NOT NULL,
      times    INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS idx_part_log_last ON part_log (last_at DESC);
    CREATE INDEX IF NOT EXISTS idx_part_log_same ON part_log (part, same_key, last_at DESC);
    CREATE TABLE IF NOT EXISTS part_log_read (
      part    VARCHAR(40) PRIMARY KEY,
      read_to TEXT NOT NULL
    );
  `);
}

/** This server's own passwords and keys, so they can be taken out of every log. */
export function ownSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const found = new Set<string>();
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    if (/PASSWORD|SECRET|TOKEN|SETUP_CODE|_KEY$/.test(name)) found.add(value);
    const inUrl = /^[a-z][a-z0-9+.-]*:\/\/[^:/@]*:([^@]+)@/i.exec(value)?.[1];
    if (inUrl) {
      found.add(inUrl);
      try {
        found.add(decodeURIComponent(inUrl));
      } catch {
        /* not encoded */
      }
    }
  }
  return [...found].filter((s) => s.length >= 6).sort((a, b) => b.length - a.length);
}
/** Also the devices' message login, which after a restore is not the one in the settings. */
function allSecrets(): string[] {
  const carried = readCarriedMqttLogin()?.password;
  return carried && carried.length >= 6 ? [carried, ...ownSecrets()] : ownSecrets();
}
export const cleanText = (text: string) => redactSecrets(text, allSecrets());

function dockerGet(path: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const req = http.get({ socketPath: "/var/run/docker.sock", path, timeout: 20_000 }, (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (d: Buffer) => {
        size += d.length;
        // A flood of messages: what has arrived is used, the next round reads on from there.
        if (size > MAX_BYTES) return res.destroy();
        parts.push(d);
      });
      res.on("close", () => (res.statusCode === 200 ? resolve(Buffer.concat(parts)) : reject(new Error(`Docker answered ${res.statusCode}`))));
      res.on("error", () => undefined);
    });
    req.on("timeout", () => req.destroy(new Error("Docker did not answer")));
    req.on("error", reject);
  });
}

/** The parts there are on this server, also stopped ones. */
async function partsHere(): Promise<{ part: string; id: string }[]> {
  const list = JSON.parse((await dockerGet("/containers/json?all=1")).toString("utf8")) as { Id: string; Names: string[] }[];
  return list.flatMap((c) => {
    const part = c.Names.map((n) => /^\/nexternel-(.+)$/.exec(n)?.[1]).find((n) => n && n in PARTS);
    return part ? [{ part, id: c.Id }] : [];
  });
}

async function readPart(part: string, id: string): Promise<void> {
  const pool = getPool();
  const row = await pool.query<{ read_to: string }>(`SELECT read_to FROM part_log_read WHERE part = $1`, [part]);
  const from = row.rows[0]?.read_to ?? fullStamp(new Date(Date.now() - FIRST_LOOK_MS).toISOString());
  const [sec, nano] = [Math.floor(Date.parse(from) / 1000), /\.(\d+)Z$/.exec(from)?.[1] ?? "0"];
  const text = dockerText(await dockerGet(`/containers/${id}/logs?stdout=1&stderr=1&timestamps=1&since=${sec}.${nano}`));
  const secrets = allSecrets();
  // The same message within this reading is one line with a count: far fewer writes.
  const found = new Map<string, { level: LogLevel; text: string; first: string; last: string; times: number }>();
  let to = from;
  for (const line of text.split("\n")) {
    const s = splitStamp(line);
    if (!s) continue;
    const at = fullStamp(s.at);
    if (at <= from) continue;
    if (at > to) to = at;
    const hit = readLine(part, s.text);
    if (!hit) continue;
    const clean = redactSecrets(hit.text, secrets);
    const key = `${hit.level} ${sameKey(clean)}`;
    const old = found.get(key);
    if (old) {
      old.times += 1;
      if (at > old.last) old.last = at;
      if (at < old.first) old.first = at;
    } else found.set(key, { level: hit.level, text: clean, first: at, last: at, times: 1 });
  }
  if (to === from && row.rows[0]) return;
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    for (const [key, e] of found) {
      const same = await db.query(
        `UPDATE part_log SET times = times + $3, last_at = GREATEST(last_at, $4::timestamptz)
          WHERE id = (SELECT id FROM part_log WHERE part = $1 AND same_key = $2 AND last_at > $5::timestamptz - INTERVAL '${SAME_LINE}' ORDER BY last_at DESC LIMIT 1)`,
        [part, key, e.times, e.last, e.first]
      );
      if (!same.rowCount)
        await db.query(`INSERT INTO part_log (part, level, text, same_key, first_at, last_at, times) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
          part, e.level, e.text, key, e.first, e.last, e.times,
        ]);
    }
    await db.query(`INSERT INTO part_log_read (part, read_to) VALUES ($1, $2) ON CONFLICT (part) DO UPDATE SET read_to = EXCLUDED.read_to`, [part, to]);
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    db.release();
  }
}

let running: Promise<void> | null = null;

/** Read what is new from every part. One at a time: a second call waits for the first. */
export function readLogsNow(): Promise<void> {
  running ??= (async () => {
    for (const { part, id } of await partsHere()) await readPart(part, id);
  })().finally(() => (running = null));
  return running;
}

async function tidyLogs(): Promise<void> {
  await getPool().query(
    `DELETE FROM part_log WHERE last_at < NOW() - INTERVAL '${KEEP_DAYS} days'
        OR id IN (SELECT id FROM part_log ORDER BY last_at DESC OFFSET ${KEEP_ROWS})`
  );
}

export function startLogKeeper(log: Log): void {
  let told = false;
  let rounds = 0;
  const tick = async () => {
    try {
      await readLogsNow();
      if (rounds++ % 60 === 0) await tidyLogs();
      told = false;
    } catch (err) {
      // Once, not every minute: this message is itself a line in the log.
      if (!told) log.warn({ err }, "the logs of Nexternel's parts could not be read");
      told = true;
    }
  };
  setTimeout(() => void tick(), 15_000).unref?.();
  setInterval(() => void tick(), EVERY_MS).unref?.();
}

export type PartLogEntry = { id: string; part: string; partName: string; level: LogLevel; text: string; meaning: string | null; firstAt: string; lastAt: string; times: number };

export async function listPartLog(opts: { part?: string; before?: string; limit: number }): Promise<PartLogEntry[]> {
  const r = await getPool().query<{ id: string; part: string; level: LogLevel; text: string; first_at: Date; last_at: Date; times: number }>(
    `SELECT id, part, level, text, first_at, last_at, times FROM part_log
      WHERE ($1::text IS NULL OR part = $1) AND ($2::timestamptz IS NULL OR last_at < $2)
      ORDER BY last_at DESC, id DESC LIMIT $3`,
    [opts.part ?? null, opts.before ?? null, opts.limit]
  );
  return r.rows.map((e) => ({
    id: String(e.id), part: e.part, partName: PARTS[e.part] ?? e.part, level: e.level, text: e.text, meaning: meaningOf(e.text),
    firstAt: e.first_at.toISOString(), lastAt: e.last_at.toISOString(), times: e.times,
  }));
}

/** Which parts have anything in the list, for the filter. */
export async function partsWithEntries(): Promise<{ id: string; name: string }[]> {
  const r = await getPool().query<{ part: string }>(`SELECT DISTINCT part FROM part_log`);
  return Object.entries(PARTS).filter(([id]) => r.rows.some((x) => x.part === id)).map(([id, name]) => ({ id, name }));
}

/** The last lines each part wrote, as they are, without passwords (for the download). */
export async function lastLines(perPart = 400): Promise<string> {
  const out: string[] = [];
  for (const { part, id } of await partsHere()) {
    const text = await dockerGet(`/containers/${id}/logs?stdout=1&stderr=1&timestamps=1&tail=${perPart}`).then(dockerText, (e: Error) => `(could not be read: ${e.message})`);
    out.push(`===== ${PARTS[part]} (${part}), last lines =====\n${text.replace(/\x1b\[[0-9;]*m/g, "").split("\n").map((l) => l.slice(0, 1_000)).join("\n").trimEnd()}\n`);
  }
  return cleanText(out.join("\n"));
}
