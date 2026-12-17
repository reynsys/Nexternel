/** The sums behind the Live power picture: which sources it shows, how full each hour is. The drawing is in EnergyDial.tsx. */
import { homeFormat, type EnergyKind } from "@nexternel/domain";
import type { EnergyNow } from "../api";
import { SOURCE_COLOURS, usedText, wattsText } from "./energy.ts";

export type Dial = {
  id: string;
  kind: EnergyKind;
  name: string;
  colour: string;
  /** The large number, and what stands under it. */
  value: string;
  under: string[];
  /** How far each of the 24 blocks is filled (0–1): the hours of the day, or how full a battery is. */
  blocks: number[];
  /** What was used in each hour; null for a battery. */
  hours: { used: number; unit: string }[] | null;
  /** The power now (W), for how fast it turns; null when only amounts are known. */
  watts: number | null;
  recent: boolean;
  /** Today and the day before up to this moment. */
  compare: { today: number; before: number; unit: string } | null;
  device: string | null;
};

/** In this order; the first two get a triangle of their own. */
const ORDER: EnergyKind[] = ["electricity", "gas", "solar", "battery", "water", "heating", "other"];
export const BIG_DIALS = 2;
export const SMALL_DIALS = 5;

/** Each hour against the fullest one; an hour with a little use is still seen. */
export function hourBlocks(hours: readonly number[]): number[] {
  const most = Math.max(0, ...hours);
  return hours.map((n) => (n > 0 && most > 0 ? Math.max(0.07, n / most) : 0));
}

/** 24 blocks for a battery: 50% fills twelve. */
export function chargeBlocks(charge: number | null): number[] {
  const full = (Math.min(100, Math.max(0, charge ?? 0)) / 100) * 24;
  return Array.from({ length: 24 }, (_, i) => Math.min(1, Math.max(0, full - i)));
}

export function dialsOf(now: EnergyNow): Dial[] {
  const out = now.today.map((t): Dial => {
    const watts = t.kind === "solar" ? now.solar : t.kind === "electricity" ? (now.sent > 0 ? now.sent : now.grid) : null;
    const live = t.kind === "solar" || t.kind === "electricity";
    const sends = t.kind === "electricity" && now.sent > 0;
    const day = usedText(t.used, t.unit);
    return {
      id: t.id,
      kind: t.kind,
      name: sends ? "To the grid" : t.kind === "heating" ? "Heating" : t.name,
      colour: SOURCE_COLOURS[t.kind],
      value: live ? (watts === null ? "—" : wattsText(watts)) : day,
      under: live ? [day, "today"] : ["today"],
      blocks: hourBlocks(t.hours),
      hours: t.hours.map((used) => ({ used, unit: t.unit })),
      watts,
      recent: t.recent,
      compare: t.before !== null && Math.max(t.before, t.used) > 0 ? { today: t.used, before: t.before, unit: t.unit } : null,
      device: t.device,
    };
  });
  if (now.battery) {
    const { watts, charge, device } = now.battery;
    out.push({
      id: "battery",
      kind: "battery",
      name: "Battery",
      colour: SOURCE_COLOURS.battery,
      value: watts === null ? "—" : wattsText(Math.abs(watts)),
      under: [...(charge === null ? [] : [`${Math.round(charge)}%`]), ...(watts ? [watts > 0 ? "Emptying" : "Filling"] : [])],
      blocks: chargeBlocks(charge),
      hours: null,
      watts: watts === null ? null : Math.abs(watts),
      recent: Boolean(watts),
      compare: null,
      device,
    });
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)).slice(0, BIG_DIALS + SMALL_DIALS);
}

/** The numbers round a circle, at midnight, six, noon and six, as the home writes times. */
export const dialHours = (): [string, string, string, string] => (homeFormat().clock === "24" ? ["00", "6", "12", "18"] : ["12am", "6am", "12pm", "6pm"]);
