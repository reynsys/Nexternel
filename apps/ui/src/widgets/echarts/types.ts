import type { WidgetCategoryId } from "@nexternel/plugin-sdk";
import { isDegrees, toShown, type Measure } from "@nexternel/domain";
import type { HistoryRange } from "../../api";
import type { EchartsThemePalette } from "./chart-theme";

export type EchartsDataMode = "live" | "history" | "none";

export type HistoryPoint = { t: string; v: number };

export type EchartsBuildCtx = {
  /** The reading; when there is none yet (noReading) it is the dial's lowest value, only for drawing. */
  value: number;
  /** No reading yet (e.g. just after a restart): the dial shows "—", never a made-up 0. */
  noReading?: boolean;
  unit: string;
  title: string;
  kind: string;
  min: number;
  max: number;
  /**
   * The person chose this chart's range (Edit → From / To). When false, history charts fit their
   * readings instead (min/max are then the kind's outer bounds, e.g. 0–100 % for humidity).
   */
  rangeSet?: boolean;
  accent?: string;
  /** From System → Appearance (accent + readable axis/detail colours). */
  palette?: EchartsThemePalette;
  points: HistoryPoint[];
  range: HistoryRange;
  /** Main tile size in pixels. Dial writing follows the shorter side. */
  tileWidth?: number;
  tileHeight?: number;
  /** A phone or upright tablet: a number too small to read inside its dial goes under it. */
  narrowScreen?: boolean;
  /** Settings → Appearance → Text size as a factor (1 = Normal); chart text follows it. */
  textScale?: number;
};

/** Past values in the home's own unit. */
export const shownPoints = (points: HistoryPoint[], measure: Measure): HistoryPoint[] =>
  isDegrees(measure.unit) ? points.map((p) => ({ ...p, v: toShown(p.v, measure) })) : points;

/** Smallest chart/dial text that stays readable (px at Normal text size). */
export const MIN_CHART_FONT = 11;

/** A chart text size: never below readable, and following the person's text size. */
export function chartFont(ctx: Pick<EchartsBuildCtx, "textScale">, px: number): number {
  return Math.round(Math.max(px, MIN_CHART_FONT) * (ctx.textScale ?? 1));
}

export type EchartsPreset = {
  id: string;
  label: string;
  description: string;
  family: string;
  category: WidgetCategoryId;
  dataMode: EchartsDataMode;
  defaultSize: { w: number; h: number };
  /** Needs a capability binding (false only for blank / system shells). */
  needsCapability: boolean;
  buildOption: (ctx: EchartsBuildCtx) => Record<string, unknown>;
};

export type EchartsWidgetConfig = {
  presetId: string;
  range?: HistoryRange;
  min?: number;
  max?: number;
  accent?: string;
  optionOverride?: Record<string, unknown>;
};
