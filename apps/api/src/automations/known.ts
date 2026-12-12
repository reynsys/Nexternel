/**
 * Whether an automation may rely on an item's value. A number must be recent. A door, a switch or a
 * light reports only when it changes, so its last report counts for as long as its device is online.
 */
import { automationItemGroup } from "@nexternel/domain";
import { CONNECTIVITY_SENSOR_ACTIVE_MS } from "../devices/connectivity.js";
import type { LiveCapabilityState } from "../telemetry/state-cache.js";
import type { Known } from "./engine.js";

/** The smart meter is read on its own schedule and its maker publishes late. */
const METER_RECENT_MS = 60 * 60_000;

export function knownValue(
  item: { name: string; kind: string; deviceName: string; connection: string } | null,
  live: LiveCapabilityState | null,
  deviceOnline: boolean,
  now: number
): Known {
  const no = (why: string): Known => ({ live: null, why });
  if (!item) return no("a device is no longer in Nexternel");
  if (!deviceOnline) return no(`${item.deviceName} is offline`);
  if (live?.quality === "error") return no(`${item.deviceName} ${item.name} is not answering`);
  if (!live || live.value === null || live.value === undefined) return no(`${item.deviceName} ${item.name} has no reading`);
  const at = Date.parse(live.updatedAt);
  if (automationItemGroup(item.kind) === "number" && live.quality !== "good") {
    // A value replayed on connecting carries the time of the replay, not its own.
    const recent = item.connection === "octopus" ? METER_RECENT_MS : CONNECTIVITY_SENSOR_ACTIVE_MS;
    if (live.retained || now - at > recent) return no(`${item.deviceName} ${item.name} has no recent reading`);
  }
  return { live: { value: live.value, at, fresh: live.quality === "good" }, why: null };
}
