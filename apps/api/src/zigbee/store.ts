/**
 * What Nexternel keeps for its Zigbee devices: which device is which in the Zigbee network, what the device says
 * about itself, the things it can do that its owner left out, and which stick this home uses. The devices and their
 * items are ordinary devices, switches, readings and controls. The network itself (its keys and members) is in
 * Zigbee2MQTT's own files (the zigbee_data volume); they go into the backup from here.
 */
import fs from "node:fs";
import path from "node:path";
import type { ZigbeeBackup } from "../backup/types.js";
import { config } from "../config.js";
import { getPool } from "../db.js";
import type { Stick } from "./sticks.js";

const DIR = process.env.ZIGBEE_DIR?.trim() || "/zigbee-data";

export type ZigbeeDevice = { deviceId: string; ieee: string; name: string; slug: string; leftOut: string[] };
export type ZigbeeAbout = { maker: string | null; model: string | null; description: string | null; version: string | null; battery: boolean };

export async function ensureZigbeeSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS zigbee_devices (
      device_id   UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      ieee        TEXT NOT NULL UNIQUE,
      maker       TEXT,
      model       TEXT,
      description TEXT,
      version     TEXT,
      battery     BOOLEAN NOT NULL DEFAULT FALSE,
      left_out    TEXT[] NOT NULL DEFAULT '{}',
      added_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    -- Devices that joined in the add window but were not added (yet): let go again when it closes or Nexternel restarts.
    CREATE TABLE IF NOT EXISTS zigbee_unfinished (ieee TEXT PRIMARY KEY);
    -- The stick this home uses (one row).
    CREATE TABLE IF NOT EXISTS zigbee_stick (only_one BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (only_one), stick JSONB NOT NULL);
  `);
}

export async function listZigbeeDevices(): Promise<ZigbeeDevice[]> {
  const r = await getPool().query<{ device_id: string; ieee: string; name: string; slug: string; left_out: string[] }>(
    `SELECT z.device_id, z.ieee, d.name, d.slug, z.left_out FROM zigbee_devices z JOIN devices d ON d.id = z.device_id`
  );
  return r.rows.map((x) => ({ deviceId: x.device_id, ieee: x.ieee, name: x.name, slug: x.slug, leftOut: x.left_out }));
}

export async function noteUnfinished(ieee: string): Promise<void> {
  await getPool().query(`INSERT INTO zigbee_unfinished (ieee) VALUES ($1) ON CONFLICT DO NOTHING`, [ieee]);
}
export async function forgetUnfinished(ieee: string): Promise<void> {
  await getPool().query(`DELETE FROM zigbee_unfinished WHERE ieee = $1`, [ieee]);
}
export async function listUnfinished(): Promise<string[]> {
  return (await getPool().query<{ ieee: string }>(`SELECT ieee FROM zigbee_unfinished`)).rows.map((x) => x.ieee);
}

export async function readStick(): Promise<Stick | null> {
  return (await getPool().query<{ stick: Stick }>(`SELECT stick FROM zigbee_stick`)).rows[0]?.stick ?? null;
}
export async function saveStick(s: Stick): Promise<void> {
  await getPool().query(`INSERT INTO zigbee_stick (stick) VALUES ($1) ON CONFLICT (only_one) DO UPDATE SET stick = EXCLUDED.stick`, [JSON.stringify(s)]);
}

/** The joined device becomes a Nexternel device. */
export async function saveZigbeeDevice(o: { ieee: string; name: string; roomId: string | null; about: ZigbeeAbout; leftOut: string[] }): Promise<ZigbeeDevice> {
  const client = await getPool().connect();
  const base = `zigbee-${o.ieee.slice(2)}`;
  try {
    await client.query("BEGIN");
    // A device removed and added again starts a history of its own.
    const taken = await client.query(`SELECT 1 FROM devices WHERE slug = $1`, [base]);
    const slug = taken.rowCount ? `${base}-${Date.now().toString(36)}` : base;
    const d = await client.query<{ id: string }>(
      `INSERT INTO devices (name, slug, room_id, firmware_type, connection, is_enabled, is_online)
       VALUES ($1, $2, $3, 'zigbee', 'zigbee', TRUE, FALSE) RETURNING id`,
      [o.name, slug, o.roomId]
    );
    const deviceId = d.rows[0]!.id;
    await client.query(
      `INSERT INTO zigbee_devices (device_id, ieee, maker, model, description, version, battery, left_out) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [deviceId, o.ieee, o.about.maker, o.about.model, o.about.description, o.about.version, o.about.battery, o.leftOut]
    );
    await client.query(`DELETE FROM zigbee_unfinished WHERE ieee = $1`, [o.ieee]);
    await client.query("COMMIT");
    return { deviceId, ieee: o.ieee, name: o.name, slug, leftOut: o.leftOut };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** For zigbee/start.sh: which stick, and Nexternel's login to the message service. True when it changed. */
export function writeStartSettings(s: Stick): boolean {
  const quoted = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;
  const next =
    Object.entries({
      STICK_ID: s.id, STICK_ADAPTER: s.adapter, STICK_BAUD: String(s.baud), STICK_FLOW: String(s.flow),
      MQTT_SERVER: config.mqttBroker(), MQTT_USER: config.mqttUsername(), MQTT_PASSWORD: config.mqttPassword(),
    }).map(([k, v]) => `${k}=${quoted(v)}`).join("\n") + "\n";
  const file = path.join(DIR, "nexternel.env");
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === next) return false;
  fs.writeFileSync(`${file}.new`, next, { mode: 0o600 });
  fs.renameSync(`${file}.new`, file);
  return true;
}

/** Zigbee2MQTT's files that are this home's network: its keys, its members, and the stick's own copy. */
const FILES = ["configuration.yaml", "database.db", "coordinator_backup.json", "state.json"];

/** This home's network files; none when one that is needed is lost or cannot be read (half a network is no network). */
function networkFiles(): ZigbeeBackup["files"] {
  try {
    const files = FILES.filter((n) => fs.existsSync(path.join(DIR, n))).map((name) => ({ name, data: fs.readFileSync(path.join(DIR, name)).toString("base64") }));
    return ["configuration.yaml", "database.db"].every((need) => files.some((f) => f.name === need && f.data)) ? files : [];
  } catch {
    return [];
  }
}

/** For the backup (null: no Zigbee device). Without files when the network could not be read. */
export async function exportZigbee(): Promise<ZigbeeBackup | null> {
  const r = await getPool().query(`SELECT device_id, ieee, maker, model, description, version, battery, left_out FROM zigbee_devices ORDER BY added_at`);
  if (!r.rowCount) return null;
  return {
    stick: await readStick(),
    devices: r.rows.map((x) => ({ deviceId: x.device_id, ieee: x.ieee, maker: x.maker, model: x.model, description: x.description, version: x.version, battery: x.battery, leftOut: x.left_out })),
    files: networkFiles(),
  };
}

/** Put a backup's network and devices back. Zigbee2MQTT must not be running. */
export async function restoreZigbee(b: ZigbeeBackup): Promise<number> {
  if (b.files.some((f) => !FILES.includes(f.name))) throw new Error("The backup's Zigbee files could not be read");
  fs.mkdirSync(DIR, { recursive: true });
  // A backup made without the network's files: the network this server has now stays.
  if (b.files.length) for (const name of [...FILES, "database.db.backup"]) fs.rmSync(path.join(DIR, name), { force: true });
  for (const f of b.files) fs.writeFileSync(path.join(DIR, f.name), Buffer.from(f.data, "base64"), { mode: 0o600 });
  await getPool().query(`DELETE FROM zigbee_devices; DELETE FROM zigbee_unfinished;`);
  if (b.stick) await saveStick(b.stick);
  let kept = 0;
  for (const d of b.devices) {
    const r = await getPool().query(
      `INSERT INTO zigbee_devices (device_id, ieee, maker, model, description, version, battery, left_out)
       SELECT $1::uuid, $2, $3, $4, $5, $6, $7, $8 WHERE EXISTS (SELECT 1 FROM devices WHERE id = $1::uuid)`,
      [d.deviceId, d.ieee, d.maker, d.model, d.description, d.version, d.battery, d.leftOut ?? []]
    );
    kept += r.rowCount ?? 0;
  }
  return kept;
}
