/**
 * Add an MQTT device by hand: an ordinary device (devices, sensors, relays → items), reached over MQTT
 * at the addresses its owner picked from what Nexternel heard. Nothing else in Nexternel treats it
 * differently, except that its addresses are never "tidied" like an ESPHome board's (firmware_type 'mqtt').
 */
import { getPool } from "../db.js";
import { slugify } from "../devices/slug.js";
import { giveLoginToDevice } from "./logins.js";
import { cleanPresence } from "./presence.js";
import { cleanValueMap, ON_OFF_KINDS, type ValueMap } from "./values.js";

/** The kinds of reading an owner can choose (switch = something Nexternel can turn on and off). */
export const MQTT_ITEM_KINDS = [
  "temperature",
  "humidity",
  "pressure",
  "illuminance",
  "co2",
  "pm1",
  "pm25",
  "pm10",
  "power",
  "energy",
  "voltage",
  "current",
  "battery",
  "motion",
  "door",
  "binary_sensor",
  "number",
  "switch",
] as const;

export class MqttDeviceInputError extends Error {}

type ItemInput = {
  kind: string;
  name: string;
  unit: string | null;
  stateTopic: string;
  commandTopic: string | null;
  map: ValueMap;
};

function plainTopic(raw: unknown, what: string): string {
  const t = typeof raw === "string" ? raw.trim() : "";
  if (!t) throw new MqttDeviceInputError(`${what} is missing`);
  if (t.includes("#") || t.includes("+")) throw new MqttDeviceInputError(`${what} cannot contain # or +`);
  if (t.length > 300) throw new MqttDeviceInputError(`${what} is too long`);
  return t;
}

/** Check and clean what the add window sent. */
export function cleanMqttDeviceInput(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 100) : "";
  if (!name) throw new MqttDeviceInputError("Name is missing");
  const roomId = typeof b.roomId === "string" && b.roomId ? b.roomId : null;
  const login = typeof b.login === "string" && b.login.trim() ? b.login.trim() : null;
  const presence = b.presence ? cleanPresence(b.presence) : null;
  const rawItems = Array.isArray(b.items) ? b.items : [];
  if (!rawItems.length) throw new MqttDeviceInputError("Choose at least one reading or switch");
  if (rawItems.length > 60) throw new MqttDeviceInputError("Too many readings for one device");
  const items: ItemInput[] = rawItems.map((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const kind = typeof r.kind === "string" ? r.kind : "";
    if (!(MQTT_ITEM_KINDS as readonly string[]).includes(kind)) throw new MqttDeviceInputError(`Unknown kind: ${kind}`);
    const itemName = typeof r.name === "string" ? r.name.trim().slice(0, 100) : "";
    if (!itemName) throw new MqttDeviceInputError("Every reading needs a name");
    const unit = typeof r.unit === "string" && r.unit.trim() && !ON_OFF_KINDS.has(kind) ? r.unit.trim().slice(0, 20) : null;
    const stateTopic = plainTopic(r.stateTopic, "Message address");
    let commandTopic: string | null = null;
    if (kind === "switch") {
      commandTopic = plainTopic(r.commandTopic, "Send to");
      // Nexternel ignores messages on an address it sends to (its own words coming back): the switch
      // would never be seen to change.
      if (commandTopic === stateTopic) throw new MqttDeviceInputError(`${itemName}: Send to must differ from its message address`);
    }
    const map = cleanValueMap({ path: r.path, on: r.on, off: r.off });
    if (kind === "switch" && (!map.on || !map.off)) throw new MqttDeviceInputError(`${itemName}: On and Off are needed`);
    return { kind, name: itemName, unit, stateTopic, commandTopic, map };
  });
  return { name, roomId, login, presence, items };
}

async function freeSlug(base: string, taken: (slug: string) => Promise<boolean> | boolean): Promise<string> {
  const start = base || "device";
  let slug = start;
  for (let n = 2; await taken(slug); n++) slug = `${start}-${n}`;
  return slug;
}

/** Make the device and its readings and switches. Returns the new device's id. */
export async function createMqttDevice(input: ReturnType<typeof cleanMqttDeviceInput>): Promise<string> {
  const pool = getPool();
  const slug = await freeSlug(slugify(input.name), async (s) => {
    const r = await pool.query(`SELECT 1 FROM devices WHERE slug = $1`, [s]);
    return (r.rowCount ?? 0) > 0;
  });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO devices (name, slug, room_id, mqtt_topic_prefix, esphome_name, firmware_type, connection, mqtt_presence)
       VALUES ($1, $2, $3, NULL, NULL, 'mqtt', 'mqtt', $4)
       RETURNING id`,
      [input.name, slug, input.roomId, input.presence]
    );
    const deviceId = inserted.rows[0]!.id;
    const used = new Set<string>();
    for (const item of input.items) {
      const itemSlug = await freeSlug(slugify(item.name), (s) => used.has(s));
      used.add(itemSlug);
      if (item.kind === "switch") {
        await client.query(
          `INSERT INTO relays (device_id, name, slug, mqtt_command_topic, mqtt_state_topic, value_map)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [deviceId, item.name, itemSlug, item.commandTopic, item.stateTopic, item.map]
        );
      } else {
        await client.query(
          `INSERT INTO sensors (device_id, name, slug, sensor_type, unit, mqtt_state_topic, value_map)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [deviceId, item.name, itemSlug, item.kind, item.unit, item.stateTopic, item.map]
        );
      }
    }
    await client.query("COMMIT");
    if (input.login) await giveLoginToDevice(input.login, deviceId);
    return deviceId;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Each reading's place in history: the device and the reading's own short name, given once when the
 * device is added (its addresses say nothing Nexternel could work a place out from).
 */
export async function giveHistoryPlaces(deviceId: string): Promise<void> {
  await getPool().query(
    `UPDATE capabilities c
        SET history_device = COALESCE(c.history_device, d.slug),
            history_entity = COALESCE(c.history_entity, s.slug)
       FROM sensors s, devices d
      WHERE c.source_type = 'sensor' AND c.source_id = s.id AND d.id = s.device_id AND d.id = $1`,
    [deviceId]
  );
}
