import { CALC_OP_WORDS } from "@nexternel/domain";
import type { BoardStatus, Capability, DeviceRecord } from "../../../api";
import { deviceConnectivityState } from "../../../lib/device-utils";
import { controlStateOf, controlSummary } from "../../../widgets/control/control-view";
import { parseCapabilityReading } from "../../../panels/parse-capability-reading";

/**
 * What the Devices page says about a device in a few words — the same for every kind of device:
 * one status word with its tone, and a short live summary (its readings' values, its switches).
 */
export type StatusTone = "ok" | "warn" | "bad" | "off";
export type DeviceStatus = { word: string; tone: StatusTone };

const PROBLEM_LIFECYCLE = new Set(["error", "configuration_missing", "validation_failed"]);

export function deviceStatus(d: DeviceRecord, board?: BoardStatus | null, values?: Map<string, Capability>): DeviceStatus {
  if (!d.isEnabled) return { word: "Switched off", tone: "off" };
  if (PROBLEM_LIFECYCLE.has(d.esphomeLifecycleState ?? "")) return { word: "Needs attention", tone: "warn" };
  if (d.calculated) {
    if (d.calculated.broken) return { word: "Needs attention", tone: "warn" };
    const item = values?.get(d.sensors[0]?.capabilityId ?? "");
    return item && (item.state?.value ?? null) === null ? { word: "No value", tone: "warn" } : { word: "Working", tone: "ok" };
  }
  if (d.connection === "nexternel") return { word: "Working", tone: "ok" };
  const c = deviceConnectivityState(d);
  if (c === "offline") return { word: "Offline", tone: "bad" };
  if (c === "no_recent_data") return { word: "No recent data", tone: "warn" };
  // Online, but a sensor on it does not answer (the board sends "nan").
  if (values && d.sensors.some((s) => s.isEnabled && s.capabilityId && values.get(s.capabilityId)?.state?.quality === "error")) {
    return { word: "Sensor not answering", tone: "warn" };
  }
  if (board?.updateState === "update") return { word: "Update ready", tone: "warn" };
  return { word: "Online", tone: "ok" };
}

/** "21.4 °C" — a reading's live value as the panels show it ("—" when there is none). */
export function readingValue(cap: Pick<Capability, "state" | "unit" | "kind" | "difference"> | undefined): string {
  const r = parseCapabilityReading(cap ?? undefined);
  return r.unit ? `${r.value} ${r.unit}` : r.value;
}

/** A switch's state in words. */
export function switchWord(state: string | null | undefined): string {
  const s = (state ?? "").toUpperCase();
  return s === "ON" || s === "TRUE" || s === "1" ? "On" : s === "OFF" || s === "FALSE" || s === "0" ? "Off" : "—";
}

/** A light's, blind's, fan's or heating's state in words: "60%", "Off", "21°". */
export function controlWord(kind: string, cap: Pick<Capability, "state"> | undefined): string {
  return cap?.state ? controlSummary(kind, controlStateOf(cap.state.value)) : "—";
}

/** "CO2 640 ppm · 20.9 °C" / "4 switches · all off" — at most three readings, then the switches. */
export function deviceSummary(d: DeviceRecord, values: Map<string, Capability>): string {
  if (d.calculated) {
    const s = d.sensors[0];
    return `${CALC_OP_WORDS[d.calculated.op]} · ${readingValue((s?.capabilityId && values.get(s.capabilityId)) || undefined)}`;
  }
  if (d.connection === "nexternel") {
    const on = values.get(d.relays[0]?.capabilityId ?? "")?.state?.value;
    return `Switch · ${typeof on === "boolean" ? (on ? "on" : "off") : switchWord(d.relays[0]?.lastState).toLowerCase()}`;
  }
  const parts: string[] = [];
  const sensors = d.sensors.filter((x) => x.isEnabled);
  const shown = sensors.slice(0, 3).map((s) => readingValue((s.capabilityId && values.get(s.capabilityId)) || { state: null, unit: s.unit, kind: s.sensorType }));
  // No values yet (just added, or not sending): say how many readings instead of a row of dashes.
  if (shown.some((v) => v !== "—")) parts.push(...shown);
  else if (sensors.length) parts.push(sensors.length === 1 ? "1 reading" : `${sensors.length} readings`);
  const relays = d.relays.filter((r) => r.isEnabled);
  if (relays.length) {
    const on = relays.filter((r) => switchWord(r.lastState) === "On").length;
    const word = relays.length === 1 ? "1 switch" : `${relays.length} switches`;
    parts.push(`${word} · ${on === 0 ? "all off" : on === relays.length ? (relays.length === 1 ? "on" : "all on") : `${on} on`}`);
  }
  const controls = d.controls.filter((c) => c.isEnabled);
  const states = controls.slice(0, 2).map((c) => controlWord(c.controlType, (c.capabilityId && values.get(c.capabilityId)) || undefined));
  if (states.some((s) => s !== "—")) parts.push(...states);
  else if (controls.length) parts.push(controls.map((c) => c.customName ?? c.name).slice(0, 2).join(", "));
  if (!parts.length) return d.firmwareType === "shelly" ? "Shelly switch" : "No readings yet";
  return parts.join(" · ");
}
