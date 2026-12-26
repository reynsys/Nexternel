/**
 * What Nexternel keeps for its Matter devices: which device is which "node" of the Matter Server, what the
 * device says about itself, and the things it can do that its owner left out. The devices and their items are
 * ordinary devices, switches, readings and controls. The keys to the devices are the Matter Server's own files
 * (the matter_data volume); they go into the backup from here.
 */
import fs from "node:fs";
import path from "node:path";
import type { MatterBackup } from "../backup/types.js";
import { getPool } from "../db.js";

export const MATTER_DIR = process.env.MATTER_DIR?.trim() || "/matter-data";
export const MATTER_SOCKET = path.join(MATTER_DIR, "matter.sock");

export type MatterDevice = { deviceId: string; nodeId: number; name: string; slug: string; leftOut: string[] };
export type MatterAbout = { maker: string | null; model: string | null; serial: string | null; version: string | null; network: string | null };

export async function ensureMatterSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS matter_devices (
      device_id  UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      node_id    BIGINT NOT NULL UNIQUE,
      maker      TEXT,
      model      TEXT,
      serial     TEXT,
      version    TEXT,
      network    TEXT,
      left_out   TEXT[] NOT NULL DEFAULT '{}',
      added_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    -- Devices connected in the add window but not added (yet): let go again when the window closes or Nexternel restarts.
    CREATE TABLE IF NOT EXISTS matter_unfinished (node_id BIGINT PRIMARY KEY);
  `);
}

export async function listMatterDevices(): Promise<MatterDevice[]> {
  const r = await getPool().query<{ device_id: string; node_id: string; name: string; slug: string; left_out: string[] }>(
    `SELECT m.device_id, m.node_id, d.name, d.slug, m.left_out FROM matter_devices m JOIN devices d ON d.id = m.device_id`
  );
  return r.rows.map((x) => ({ deviceId: x.device_id, nodeId: Number(x.node_id), name: x.name, slug: x.slug, leftOut: x.left_out }));
}

export async function noteUnfinished(nodeId: number): Promise<void> {
  await getPool().query(`INSERT INTO matter_unfinished (node_id) VALUES ($1) ON CONFLICT DO NOTHING`, [nodeId]);
}
export async function forgetUnfinished(nodeId: number): Promise<void> {
  await getPool().query(`DELETE FROM matter_unfinished WHERE node_id = $1`, [nodeId]);
}
export async function listUnfinished(): Promise<number[]> {
  const r = await getPool().query<{ node_id: string }>(`SELECT node_id FROM matter_unfinished`);
  return r.rows.map((x) => Number(x.node_id));
}

/** The connected device becomes a Nexternel device. Gives its id and slug. */
export async function saveMatterDevice(o: { nodeId: number; name: string; roomId: string | null; about: MatterAbout; leftOut: string[]; address: string | null }): Promise<MatterDevice> {
  const client = await getPool().connect();
  // One pairing = one device: the node number is never used again by the Matter Server.
  const slug = `matter-${o.nodeId}`;
  try {
    await client.query("BEGIN");
    const taken = await client.query(`SELECT 1 FROM devices WHERE slug = $1`, [slug]);
    const free = taken.rowCount ? `${slug}-${Date.now().toString(36)}` : slug;
    const d = await client.query<{ id: string }>(
      `INSERT INTO devices (name, slug, room_id, firmware_type, connection, is_enabled, is_online, ip_address)
       VALUES ($1, $2, $3, 'matter', 'matter', TRUE, FALSE, $4::inet) RETURNING id`,
      [o.name, free, o.roomId, o.address]
    );
    const deviceId = d.rows[0]!.id;
    await client.query(
      `INSERT INTO matter_devices (device_id, node_id, maker, model, serial, version, network, left_out) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [deviceId, o.nodeId, o.about.maker, o.about.model, o.about.serial, o.about.version, o.about.network, o.leftOut]
    );
    await client.query(`DELETE FROM matter_unfinished WHERE node_id = $1`, [o.nodeId]);
    await client.query("COMMIT");
    return { deviceId, nodeId: o.nodeId, name: o.name, slug: free, leftOut: o.leftOut };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** A device's own firmware changed (its maker's app updated it). */
export function saveMatterVersion(deviceId: string, version: string): void {
  void getPool()
    .query(`UPDATE matter_devices SET version = $2 WHERE device_id = $1 AND version IS DISTINCT FROM $2`, [deviceId, version])
    .catch(() => undefined);
}

/** The Matter Server's files with this home's keys; its lists of makers and certificates come with the program. */
function keyFolders(): string[] {
  if (!fs.existsSync(MATTER_DIR)) return [];
  return fs.readdirSync(MATTER_DIR, { withFileTypes: true }).filter((e) => e.isDirectory() && (e.name === "config" || e.name.startsWith("server-"))).map((e) => e.name);
}

function filesIn(rel: string): string[] {
  return fs.readdirSync(path.join(MATTER_DIR, rel), { withFileTypes: true }).flatMap((e) => {
    const p = `${rel}/${e.name}`;
    return e.isDirectory() ? filesIn(p) : e.isFile() && !/\.(lock|pid|tmp)$/.test(e.name) ? [p] : [];
  });
}

/** The keys of this home's Matter devices; none when they are lost or cannot be read. */
function keyFiles(): MatterBackup["files"] {
  try {
    // Read in one go, with nothing else running in between: the server only adds lines to these files.
    const files = keyFolders().flatMap(filesIn).map((name) => {
      let data = fs.readFileSync(path.join(MATTER_DIR, name));
      // A line still being written is left out, as after a power cut.
      if (name.endsWith(".jsonl") && data.length && data[data.length - 1] !== 10) data = data.subarray(0, data.lastIndexOf(10) + 1);
      return { name, data: data.toString("base64") };
    });
    return files.some((f) => f.name.startsWith("server-")) ? files : [];
  } catch {
    return [];
  }
}

/** For the backup (null: no Matter device). Without files when the keys could not be read. */
export async function exportMatter(): Promise<MatterBackup | null> {
  const r = await getPool().query<{ device_id: string; node_id: string; maker: string | null; model: string | null; serial: string | null; version: string | null; network: string | null; left_out: string[] }>(
    `SELECT device_id, node_id, maker, model, serial, version, network, left_out FROM matter_devices ORDER BY node_id`
  );
  if (!r.rowCount) return null;
  return {
    devices: r.rows.map((x) => ({ deviceId: x.device_id, nodeId: Number(x.node_id), maker: x.maker, model: x.model, serial: x.serial, version: x.version, network: x.network, leftOut: x.left_out })),
    files: keyFiles(),
  };
}

/** Put a backup's keys and devices back. The Matter Server must not be running. */
export async function restoreMatter(b: MatterBackup): Promise<number> {
  for (const f of b.files) if (!/^(config|server-[\w-]+)(\/[\w.-]+)+$/.test(f.name) || f.name.includes("..")) throw new Error("The backup's Matter files could not be read");
  // A backup made without the keys: those this server has now stay.
  if (b.files.length) for (const folder of keyFolders()) fs.rmSync(path.join(MATTER_DIR, folder), { recursive: true, force: true });
  for (const f of b.files) {
    const to = path.join(MATTER_DIR, f.name);
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    fs.writeFileSync(to, Buffer.from(f.data, "base64"), { mode: 0o600 });
  }
  let kept = 0;
  await getPool().query(`DELETE FROM matter_devices; DELETE FROM matter_unfinished;`);
  for (const d of b.devices) {
    const r = await getPool().query(
      `INSERT INTO matter_devices (device_id, node_id, maker, model, serial, version, network, left_out)
       SELECT $1::uuid, $2, $3, $4, $5, $6, $7, $8 WHERE EXISTS (SELECT 1 FROM devices WHERE id = $1::uuid)`,
      [d.deviceId, d.nodeId, d.maker, d.model, d.serial, d.version, d.network, d.leftOut ?? []]
    );
    kept += r.rowCount ?? 0;
  }
  return kept;
}
