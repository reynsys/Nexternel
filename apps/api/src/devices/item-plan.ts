/**
 * The items of a device that says itself what it is made of (Zherodius, Matter, Zigbee): its connection works out the
 * plan, and this keeps Nexternel's switches, readings and controls (and their items) the same as that plan.
 */
import { syncCapabilitiesFromLegacy } from "../capabilities/sync.js";
import { getPool } from "../db.js";
import type { ControlFeatures, ControlType } from "./controls.js";

/** One item a device gives; its slug is its place on the device and never changes. */
export type ItemPlan =
  | { kind: "relay"; slug: string; name: string }
  | { kind: "control"; slug: string; name: string; controlType: ControlType; features: ControlFeatures }
  | { kind: "sensor"; slug: string; name: string; sensorType: string; unit: string; /** A remote: the presses it can send. */ presses?: string[] };

/** Nexternel's items of one device, by slug: the item (capability) id and what it is. */
export type ItemMap = Map<string, { itemId: string; kind: string }>;

/** The device's items, by slug (relay_1, e1_switch …). */
export async function itemsOf(deviceId: string): Promise<ItemMap> {
  const r = await getPool().query<{ slug: string; id: string; kind: string }>(
    `SELECT r.slug, c.id, c.kind FROM relays r JOIN capabilities c ON c.source_type = 'relay' AND c.source_id = r.id WHERE r.device_id = $1
     UNION ALL
     SELECT s.slug, c.id, c.kind FROM sensors s JOIN capabilities c ON c.source_type = 'sensor' AND c.source_id = s.id WHERE s.device_id = $1
     UNION ALL
     SELECT dc.slug, c.id, c.kind FROM device_controls dc JOIN capabilities c ON c.source_type = 'control' AND c.source_id = dc.id WHERE dc.device_id = $1`,
    [deviceId]
  );
  return new Map(r.rows.map((row) => [row.slug, { itemId: row.id, kind: row.kind }]));
}

/**
 * Make the device's relays, sensors and lights match what it says it is made of: new parts are added,
 * renamed ones renamed, removed ones removed (names a person gave items in Nexternel stay).
 */
export async function syncPlannedItems(deviceId: string, plan: ItemPlan[], opts: { keepNames?: boolean } = {}): Promise<ItemMap> {
  // keepNames: the names were chosen in Nexternel when the device was added, so the device's own do not replace them.
  const name = (table: string) => (opts.keepNames ? `${table}.name` : "EXCLUDED.name");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    for (const item of plan) {
      if (item.kind === "control") {
        await client.query(
          `INSERT INTO device_controls (device_id, name, slug, control_type, features) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (device_id, slug) DO UPDATE SET name = ${name("device_controls")}, control_type = EXCLUDED.control_type, features = EXCLUDED.features,
             command_topic = NULL, state_topic = NULL, updated_at = NOW()`,
          [deviceId, item.name, item.slug, item.controlType, JSON.stringify(item.features)]
        );
      } else if (item.kind === "relay") {
        await client.query(
          `INSERT INTO relays (device_id, name, slug, esphome_entity_id) VALUES ($1, $2, $3, $3)
           ON CONFLICT (device_id, slug) DO UPDATE SET name = ${name("relays")}, updated_at = NOW()`,
          [deviceId, item.name, item.slug]
        );
      } else {
        await client.query(
          `INSERT INTO sensors (device_id, name, slug, sensor_type, unit, esphome_entity_id, value_map) VALUES ($1, $2, $3, $4, $5, $3, $6)
           ON CONFLICT (device_id, slug) DO UPDATE SET name = ${name("sensors")}, sensor_type = EXCLUDED.sensor_type, unit = EXCLUDED.unit, value_map = EXCLUDED.value_map, updated_at = NOW()`,
          [deviceId, item.name, item.slug, item.sensorType, item.unit, item.presses ? { presses: item.presses } : {}]
        );
      }
    }
    const relaySlugs = plan.filter((p) => p.kind === "relay").map((p) => p.slug);
    const sensorSlugs = plan.filter((p) => p.kind === "sensor").map((p) => p.slug);
    const controlSlugs = plan.filter((p) => p.kind === "control").map((p) => p.slug);
    await client.query(
      `DELETE FROM capabilities c USING device_controls dc
       WHERE c.source_type = 'control' AND c.source_id = dc.id AND dc.device_id = $1 AND NOT (dc.slug = ANY($2::text[]))`,
      [deviceId, controlSlugs]
    );
    await client.query(`DELETE FROM device_controls WHERE device_id = $1 AND NOT (slug = ANY($2::text[]))`, [deviceId, controlSlugs]);
    await client.query(
      `DELETE FROM capabilities c USING relays r
       WHERE c.source_type = 'relay' AND c.source_id = r.id AND r.device_id = $1 AND NOT (r.slug = ANY($2::text[]))`,
      [deviceId, relaySlugs]
    );
    await client.query(`DELETE FROM relays WHERE device_id = $1 AND NOT (slug = ANY($2::text[]))`, [deviceId, relaySlugs]);
    await client.query(
      `DELETE FROM capabilities c USING sensors s
       WHERE c.source_type = 'sensor' AND c.source_id = s.id AND s.device_id = $1 AND NOT (s.slug = ANY($2::text[]))`,
      [deviceId, sensorSlugs]
    );
    await client.query(`DELETE FROM sensors WHERE device_id = $1 AND NOT (slug = ANY($2::text[]))`, [deviceId, sensorSlugs]);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  await syncCapabilitiesFromLegacy([deviceId]);
  return itemsOf(deviceId);
}
