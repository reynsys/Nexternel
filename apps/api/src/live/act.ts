/** Switching something nobody is waiting for on a screen (automations, timers, a message's button). */
import type { AutomationAction } from "@nexternel/domain";
import { reportConfirms, type ControlState } from "../devices/controls.js";
import { NotConfirmedError } from "../devices/device-path.js";
import { devicePath } from "../devices/device-path-store.js";
import { getLiveState } from "../telemetry/state-cache.js";
import { knownItems } from "./known-items.js";

export type SwitchAction = Exclude<AutomationAction, { type: "notify" }>;

/** Switch one item through the device path: done only when the device confirms it. */
export async function act(action: SwitchAction, who: string): Promise<void> {
  if (!knownItems.item(action.itemId)) throw new Error("no longer in Nexternel");
  const k = knownItems.known(action.itemId);
  const value = getLiveState(action.itemId)?.value;
  const already = action.type === "switch" ? value === action.on : reportConfirms((value ?? {}) as ControlState, action.change as ControlState);
  // The device path takes "already so" as done; from an offline device that says nothing.
  if (!k.live && already) throw new Error(k.why);
  try {
    if (action.type === "switch") await devicePath.switchItem(action.itemId, action.on ? "on" : "off", who);
    else await devicePath.setControl(action.itemId, action.change, who);
  } catch (err) {
    // The device path speaks to the person who pressed; here nobody did.
    throw err instanceof NotConfirmedError ? new Error(`No answer from ${knownItems.item(action.itemId)?.device_name ?? "the device"}`) : err;
  }
}
