/**
 * Whether an item's value can be relied on (by an automation, or a calculated reading). A number must be recent. A door, a switch or a
 * light reports only when it changes, so its last report counts for as long as its device is online.
 */
import { automationItemGroup, deviceItemName } from "@nexternel/domain";
import { CONNECTIVITY_SENSOR_ACTIVE_MS } from "../devices/connectivity.js";
import type { LiveCapabilityState } from "../telemetry/state-cache.js";
import type { Known } from "../automations/engine.js";

/** `short`: why its value cannot be used, in a word or two (for a list that already names the item). */
export type KnownItem = Known & { short: string | null };

/** The smart meter is read on its own schedule and its maker publishes late. */
const METER_RECENT_MS = 60 * 60_000;

export function knownValue(
  item: { name: string; kind: string; deviceName: string; connection: string } | null,
  live: LiveCapabilityState | null,
  deviceOnline: boolean,
  now: number
): KnownItem {
  const no = (why: string, short: string): KnownItem => ({ live: null, why, short });
  if (!item) return no("a device is no longer in Nexternel", "Removed");
  const name = deviceItemName(item.deviceName, item.name);
  if (!deviceOnline) return no(`${item.deviceName} is offline`, "Offline");
  if (live?.quality === "error") return no(`${name} is not answering`, "Not answering");
  if (!live || live.value === null || live.value === undefined) return no(`${name} has no reading`, "No reading");
  const at = Date.parse(live.updatedAt);
  if (automationItemGroup(item.kind) === "number" && live.quality !== "good") {
    // A value replayed on connecting carries the time of the replay, not its own.
    const recent = item.connection === "octopus" ? METER_RECENT_MS : CONNECTIVITY_SENSOR_ACTIVE_MS;
    if (live.retained || now - at > recent) return no(`${name} has no recent reading`, "No recent reading");
  }
  return { live: { value: live.value, at, fresh: live.quality === "good" }, why: null, short: null };
}
