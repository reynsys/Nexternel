import { getPool } from "../db.js";
import { kindFromSensorType } from "./kinds.js";
import { alignInstallationMqttTopics, normalizeEsphomeMqttTopics, repairCapabilityBindingsFromSources } from "../migrate/align-mqtt-topics.js";
import { migrateShellyDevicePrefixes } from "../shelly/migrate-prefixes.js";

/**
 * Upsert capabilities + bindings from sensors / relays tables.
 * Safe to run repeatedly (idempotent on source_type + source_id).
 * `changed`: only these devices' items are written again ([] after a device was removed); without it, every device's.
 */
export async function syncCapabilitiesFromLegacy(changed?: readonly string[]): Promise<{
  sensors: number;
  relays: number;
  topicAlignment: Awaited<ReturnType<typeof alignInstallationMqttTopics>>;
  topicNormalization: Awaited<ReturnType<typeof normalizeEsphomeMqttTopics>>;
  shellyPrefixMigration: Awaited<ReturnType<typeof migrateShellyDevicePrefixes>>;
  bindingRepair: Awaited<ReturnType<typeof repairCapabilityBindingsFromSources>>;
}> {
  const topicAlignment = await alignInstallationMqttTopics();
  const topicNormalization = await normalizeEsphomeMqttTopics();
  const shellyPrefixMigration = await migrateShellyDevicePrefixes();
  const bindingRepair = await repairCapabilityBindingsFromSources();
  if (shellyPrefixMigration.devicesUpdated > 0) {
    try {
      const { refreshTelemetrySubscriptions } = await import("../telemetry/mqtt.js");
      await refreshTelemetrySubscriptions();
    } catch {
      /* telemetry may not be started yet during bootstrap */
    }
  }
  const pool = getPool();
  // Message addresses that were put right can belong to any device: then all of them are read again.
  const moved =
    topicAlignment.devicesUpdated + topicAlignment.sensorsUpdated + topicAlignment.relaysUpdated + shellyPrefixMigration.devicesUpdated + shellyPrefixMigration.relaysUpdated > 0;
  const only = changed && !moved ? [...new Set(changed)] : null;
  const ONLY = "($1::uuid[] IS NULL OR device_id = ANY($1::uuid[]))";

  const sensors = await pool.query<{
    id: string;
    device_id: string;
    name: string;
    sensor_type: string;
    unit: string | null;
    mqtt_state_topic: string | null;
    is_enabled: boolean;
    value_map: Record<string, unknown>;
  }>(
    `SELECT id, device_id, name, sensor_type, unit, mqtt_state_topic,
            COALESCE(is_enabled, TRUE) AS is_enabled, value_map
     FROM sensors WHERE ${ONLY}`,
    [only]
  );

  let sensorCount = 0;
  for (const s of sensors.rows) {
    const kind = kindFromSensorType(s.sensor_type);
    const cap = await pool.query<{ id: string }>(
      `INSERT INTO capabilities (device_id, kind, name, unit, source_type, source_id, is_enabled)
       VALUES ($1, $2, $3, $4, 'sensor', $5, $6)
       ON CONFLICT (source_type, source_id) DO UPDATE SET
         device_id = EXCLUDED.device_id,
         kind = EXCLUDED.kind,
         name = EXCLUDED.name,
         unit = EXCLUDED.unit,
         is_enabled = EXCLUDED.is_enabled,
         updated_at = NOW()
       RETURNING id`,
      [s.device_id, kind, s.name, s.unit, s.id, s.is_enabled]
    );
    const capabilityId = cap.rows[0].id;
    // The binding says how the item is reached: its device's connection (mqtt, extension, zherodius, octopus).
    await pool.query(
      `INSERT INTO capability_bindings (capability_id, protocol, state_topic, command_topic, value_map)
       VALUES ($1, (SELECT d.connection FROM capabilities c JOIN devices d ON d.id = c.device_id WHERE c.id = $1), $2, NULL, $3)
       ON CONFLICT (capability_id) DO UPDATE SET
         protocol = EXCLUDED.protocol,
         state_topic = EXCLUDED.state_topic,
         command_topic = NULL,
         value_map = EXCLUDED.value_map,
         updated_at = NOW()`,
      // value_map: how a hand-added MQTT device's message is read (mqtt-devices/values.ts), or a remote's buttons; {} for every other.
      [capabilityId, s.mqtt_state_topic, s.value_map ?? {}]
    );
    sensorCount += 1;
  }

  const relays = await pool.query<{
    id: string;
    device_id: string;
    name: string;
    mqtt_state_topic: string | null;
    mqtt_command_topic: string | null;
    is_enabled: boolean;
    value_map: Record<string, unknown>;
  }>(
    `SELECT id, device_id, name, mqtt_state_topic, mqtt_command_topic,
            COALESCE(is_enabled, TRUE) AS is_enabled, value_map
     FROM relays WHERE ${ONLY}`,
    [only]
  );

  let relayCount = 0;
  for (const r of relays.rows) {
    const cap = await pool.query<{ id: string }>(
      `INSERT INTO capabilities (device_id, kind, name, unit, source_type, source_id, is_enabled)
       VALUES ($1, 'switch', $2, NULL, 'relay', $3, $4)
       ON CONFLICT (source_type, source_id) DO UPDATE SET
         device_id = EXCLUDED.device_id,
         kind = 'switch',
         name = EXCLUDED.name,
         is_enabled = EXCLUDED.is_enabled,
         updated_at = NOW()
       RETURNING id`,
      [r.device_id, r.name, r.id, r.is_enabled]
    );
    const capabilityId = cap.rows[0].id;
    await pool.query(
      `INSERT INTO capability_bindings (capability_id, protocol, state_topic, command_topic, value_map)
       VALUES ($1, (SELECT d.connection FROM capabilities c JOIN devices d ON d.id = c.device_id WHERE c.id = $1), $2, $3, $4)
       ON CONFLICT (capability_id) DO UPDATE SET
         protocol = EXCLUDED.protocol,
         state_topic = EXCLUDED.state_topic,
         command_topic = EXCLUDED.command_topic,
         value_map = EXCLUDED.value_map,
         updated_at = NOW()`,
      [capabilityId, r.mqtt_state_topic, r.mqtt_command_topic, r.value_map ?? {}]
    );
    relayCount += 1;
  }

  const controls = await pool.query<{
    id: string; device_id: string; name: string; control_type: string; state_topic: string; command_topic: string; is_enabled: boolean;
  }>(`SELECT id, device_id, name, control_type, state_topic, command_topic, is_enabled FROM device_controls WHERE ${ONLY}`, [only]);
  for (const c of controls.rows) {
    const cap = await pool.query<{ id: string }>(
      `INSERT INTO capabilities (device_id, kind, name, unit, source_type, source_id, is_enabled)
       VALUES ($1, $2, $3, NULL, 'control', $4, $5)
       ON CONFLICT (source_type, source_id) DO UPDATE SET
         device_id = EXCLUDED.device_id,
         kind = EXCLUDED.kind,
         name = EXCLUDED.name,
         is_enabled = EXCLUDED.is_enabled,
         updated_at = NOW()
       RETURNING id`,
      [c.device_id, c.control_type, c.name, c.id, c.is_enabled]
    );
    await pool.query(
      `INSERT INTO capability_bindings (capability_id, protocol, state_topic, command_topic)
       VALUES ($1, (SELECT d.connection FROM capabilities c JOIN devices d ON d.id = c.device_id WHERE c.id = $1), $2, $3)
       ON CONFLICT (capability_id) DO UPDATE SET
         protocol = EXCLUDED.protocol,
         state_topic = EXCLUDED.state_topic,
         command_topic = EXCLUDED.command_topic,
         updated_at = NOW()`,
      [cap.rows[0].id, c.state_topic, c.command_topic]
    );
  }

  await pool.query(
    `DELETE FROM capabilities c
     WHERE c.source_type = 'sensor'
       AND NOT EXISTS (SELECT 1 FROM sensors s WHERE s.id = c.source_id)`
  );
  await pool.query(
    `DELETE FROM capabilities c
     WHERE c.source_type = 'relay'
       AND NOT EXISTS (SELECT 1 FROM relays r WHERE r.id = c.source_id)`
  );
  await pool.query(
    `DELETE FROM capabilities c
     WHERE c.source_type = 'control'
       AND NOT EXISTS (SELECT 1 FROM device_controls dc WHERE dc.id = c.source_id)`
  );

  const { pruneInternalRelayRows } = await import("./cleanup.js");
  await pruneInternalRelayRows();

  const { assignStarterIcons } = await import("./settings.js");
  await assignStarterIcons();

  const { syncCapabilityAreasFromDevices, classifyAllCapabilities, classifyCapabilitiesForDevice } = await import(
    "./classify.js"
  );
  const { backfillSensorEntityIdsFromMqttTopics } = await import(
    "../history/backfill-entity-ids.js"
  );
  await backfillSensorEntityIdsFromMqttTopics();
  await syncCapabilityAreasFromDevices();
  if (only) for (const id of only) await classifyCapabilitiesForDevice(id);
  else await classifyAllCapabilities();

  try {
    const { refreshTelemetrySubscriptions } = await import("../telemetry/mqtt.js");
    await refreshTelemetrySubscriptions();
  } catch {
    /* telemetry may not be started yet during bootstrap */
  }

  return {
    sensors: sensorCount,
    relays: relayCount,
    topicAlignment,
    topicNormalization,
    shellyPrefixMigration,
    bindingRepair,
  };
}
