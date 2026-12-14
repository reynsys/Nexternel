import { getPool } from "../db.js";
import { ensureMqttDeviceLoginsSchema } from "./logins.js";

/**
 * What MQTT devices added by hand need besides an ordinary device (mqtt-devices/values.ts):
 * - sensors.value_map / relays.value_map: where the value sits in the message, and the device's own
 *   on and off words (copied to capability_bindings.value_map when items are synced),
 * - devices.mqtt_presence: the message that says the device is online or offline
 *   ({ topic, online, offline }), when it sends one,
 * - mqtt_device_logins: each device's own login to the message service.
 */
export async function ensureMqttDevicesSchema(): Promise<void> {
  await getPool().query(`
    ALTER TABLE sensors ADD COLUMN IF NOT EXISTS value_map JSONB NOT NULL DEFAULT '{}';
    ALTER TABLE relays ADD COLUMN IF NOT EXISTS value_map JSONB NOT NULL DEFAULT '{}';
    ALTER TABLE devices ADD COLUMN IF NOT EXISTS mqtt_presence JSONB;
  `);
  await ensureMqttDeviceLoginsSchema();
}
