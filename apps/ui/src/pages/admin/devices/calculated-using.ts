import type { DeviceRecord } from "../../../api";

/** "Used in the calculated reading Plugs." — for the Remove windows; null when none is made from these items. */
export function calculatedUsing(devices: readonly Pick<DeviceRecord, "name" | "calculated">[], itemIds: readonly (string | null | undefined)[]): string | null {
  const names = devices.filter((d) => d.calculated?.sources.some((id) => itemIds.includes(id))).map((d) => d.name);
  return usedInText("calculated reading", names);
}

/** Everything the owner should know of before these items go: calculated readings, then automations and Security. */
export function itemsUsedIn(
  devices: Parameters<typeof calculatedUsing>[0],
  itemIds: Parameters<typeof calculatedUsing>[1],
  automationNames: readonly string[],
  security = false
): string | null {
  return [calculatedUsing(devices, itemIds), usedInText("automation", automationNames), security ? "Used in Security." : null].filter(Boolean).join(" ") || null;
}

/** "Used in the automations Morning heating and Porch light."; null when there are none. */
export function usedInText(what: string, names: readonly string[]): string | null {
  if (!names.length) return null;
  return `Used in the ${what}${names.length > 1 ? "s" : ""} ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}.`;
}
