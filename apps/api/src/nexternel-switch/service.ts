/**
 * Nexternel switches: switches with no device behind them ("Holiday", "Guests here"), for panels and
 * automations. Each one is an ordinary device with one ordinary switch; Nexternel itself gives its answer.
 */
import { logActivity } from "../activity/activity.js";
import { getPool } from "../db.js";
import type { ItemSender } from "../devices/device-path.js";
import { devicePath } from "../devices/device-path-store.js";
import { slugify } from "../devices/slug.js";
import { knownItems } from "../live/known-items.js";
import { getLiveState } from "../telemetry/state-cache.js";

const ITEM_SLUG = "switch";

/** A name that is missing (shown to the person as it is). */
export class SwitchRefusedError extends Error {}

export const nexternelSender: ItemSender = {
  unavailable: () => null,
  send(item, on) {
    devicePath.reportItem(item.id, on, { kind: "switch", retained: false });
    return Promise.resolve();
  },
};

/** Every one has its position: as it was left (the database keeps it), off when new. */
async function givePositions(all: boolean): Promise<void> {
  // A backup brings devices back without saying whether they are there; these always are.
  await getPool().query(`UPDATE devices SET availability = 'online' WHERE connection = 'nexternel' AND availability <> 'online'`);
  const r = await getPool().query<{ id: string; last_state: string | null }>(
    `SELECT c.id, r.last_state
       FROM capabilities c
       JOIN devices d ON d.id = c.device_id
       JOIN relays r ON c.source_type = 'relay' AND r.id = c.source_id
      WHERE d.connection = 'nexternel'`
  );
  for (const row of r.rows) {
    if (all || !getLiveState(row.id)) devicePath.reportItem(row.id, row.last_state === "ON", { kind: "switch", retained: true });
  }
}

export const startNexternelSwitches = (): Promise<void> => givePositions(true);
/** After a backup was put back: the positions it had. */
export const reloadNexternelSwitches = startNexternelSwitches;

function checked(body: unknown): { name: string; roomId: string | null } {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 100) : "";
  if (!name) throw new SwitchRefusedError("Name is missing");
  return { name, roomId: typeof b.roomId === "string" && b.roomId ? b.roomId : null };
}

/** Add one, off. Gives the new device's id. */
export async function addNexternelSwitch(body: unknown, sync: (changed: string[]) => Promise<void>, who: string | null): Promise<string> {
  const { name, roomId } = checked(body);
  const slug = `nexternel-${slugify(name).slice(0, 60)}-${Date.now().toString(36)}`;
  const r = await getPool().query<{ id: string }>(
    `WITH d AS (
       INSERT INTO devices (name, slug, room_id, firmware_type, connection, is_enabled, is_online, availability)
       VALUES ($1, $2, $3, 'nexternel', 'nexternel', TRUE, TRUE, 'online') RETURNING id
     ), r AS (
       INSERT INTO relays (device_id, name, slug, last_state) SELECT id, $1, $4, 'OFF' FROM d
     )
     SELECT id FROM d`,
    [name, slug, roomId, ITEM_SLUG]
  );
  const id = r.rows[0]!.id;
  await sync([id]);
  await givePositions(false);
  await knownItems.load();
  void logActivity({ kind: "device", deviceId: id, text: `${name} added (Nexternel switch)`, who });
  return id;
}

/** Its name and area. False: it is no longer there. */
export async function changeNexternelSwitch(deviceId: string, body: unknown, sync: (changed: string[]) => Promise<void>, who: string | null): Promise<boolean> {
  const { name, roomId } = checked(body);
  const r = await getPool().query(
    `WITH d AS (
       UPDATE devices SET name = $2, room_id = $3, updated_at = NOW() WHERE id = $1 AND connection = 'nexternel' RETURNING id
     ), r AS (
       UPDATE relays SET name = $2, updated_at = NOW() WHERE device_id IN (SELECT id FROM d)
     )
     SELECT id FROM d`,
    [deviceId, name, roomId]
  );
  if (!r.rowCount) return false;
  await sync([deviceId]);
  await knownItems.load();
  void logActivity({ kind: "device", deviceId, text: `${name} changed (Nexternel switch)`, who });
  return true;
}
