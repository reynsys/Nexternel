/** A backup's Zigbee devices put back: Zigbee2MQTT is stopped, its files replaced, and started again. */
import type { ZigbeeBackup } from "../backup/types.js";
import { removeServiceContainer } from "../system/optional-services.js";
import { pauseZigbee, startZigbee } from "./service.js";
import { restoreZigbee } from "./store.js";

export async function restoreZigbeeHome(b: ZigbeeBackup): Promise<number> {
  pauseZigbee();
  await removeServiceContainer("zigbee");
  const kept = await restoreZigbee(b);
  // Started in the background: on a new computer Zigbee2MQTT is downloaded first.
  void startZigbee().catch((err) => console.error("Zigbee devices not started after the restore", err));
  return kept;
}
