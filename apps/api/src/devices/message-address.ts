/**
 * The one message address (MQTT) all of a device's readings and switches hang under, after a change of its
 * settings. Boards and Shellys have one and must keep it. A device added by hand (firmware "mqtt") has none:
 * each of its items has its own address, so it is never given one (that would rewrite them all).
 */
export function messageAddressAfter(
  device: { connection: string; firmwareType: string; address: string | null },
  change: string | undefined
): string | null {
  const shared = device.connection === "mqtt" && device.firmwareType !== "mqtt";
  if (!shared) {
    if (change !== undefined) throw new Error("This device has no message address of its own");
    return device.address;
  }
  const address = change !== undefined ? change.trim().replace(/\/+$/, "") : device.address;
  if (!address) throw new Error("MQTT topic prefix is required");
  return address;
}
