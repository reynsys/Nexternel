import { pressWord, shownUnit, toShown } from "@nexternel/domain";
import type { ResolvedPanelCapability } from "../api";
import { controlSummary, type ControlState } from "../widgets/control/control-view";

export type ParsedCapabilityReading = {
  value: string;
  unit: string;
};

/** What a reading shows while its board cannot read the sensor. */
export const SENSOR_NOT_ANSWERING = "Sensor not answering";

/** The words of a yes/no reading, by what it is: [yes, no] (Rey 10/12/2026). */
const YES_NO_WORDS: Record<string, readonly [string, string]> = {
  door: ["Open", "Closed"],
  motion: ["Motion", "No motion"],
  // The presence radar: the only yes/no reading of this kind.
  binary_sensor: ["Person", "No person"],
  // A leak, smoke, freezing.
  alarm: ["Detected", "Not detected"],
  switch: ["On", "Off"],
};

export function yesNoWord(kind: string | null | undefined, yes: boolean): string {
  const [yesWord, noWord] = YES_NO_WORDS[kind ?? ""] ?? ["Yes", "No"];
  return yes ? yesWord : noWord;
}

/** Split live capability state into a display value and unit for panel tiles. */
export function parseCapabilityReading(
  cap: Pick<ResolvedPanelCapability, "state" | "unit" | "kind" | "difference"> | undefined
): ParsedCapabilityReading {
  if (!cap?.state) return { value: "—", unit: "" };
  if (cap.state.quality === "stale" || cap.state.quality === "unknown") {
    return { value: "—", unit: "" };
  }
  // The board is online but cannot read this sensor (it sends "nan").
  if (cap.state.quality === "error") return { value: SENSOR_NOT_ANSWERING, unit: "" };
  const v = cap.state.value;
  if (typeof v === "boolean") return { value: yesNoWord(cap.kind, v), unit: "" };
  if (typeof v === "number") {
    const n = toShown(v, cap);
    return { value: Number.isInteger(n) ? String(n) : n.toFixed(1), unit: shownUnit(cap) };
  }
  // Heating, lights, blinds, fans, air conditioning report several values at once: the same short
  // words as a panel's compact list ("21°", "60%", "Medium", "Off").
  if (v !== null && typeof v === "object" && !Array.isArray(v)) return { value: controlSummary(cap.kind ?? "", v as ControlState), unit: "" };
  if (cap.kind === "remote") return { value: pressWord(String(v)), unit: "" };
  return { value: String(v), unit: "" };
}
