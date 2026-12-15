import type { DeviceRecord } from "../../../api";

/** "Used in the calculated reading Plugs." — for the Remove windows; null when none is made from these items. */
export function calculatedUsing(devices: readonly Pick<DeviceRecord, "name" | "calculated">[], itemIds: readonly (string | null | undefined)[]): string | null {
  const names = devices.filter((d) => d.calculated?.sources.some((id) => itemIds.includes(id))).map((d) => d.name);
  if (!names.length) return null;
  return `Used in the calculated reading${names.length > 1 ? "s" : ""} ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}.`;
}
