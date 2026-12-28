import type { Capability, HistoryRange, WidgetInstance } from "../../api";
import { isDegrees, shownUnit, toShown, type Measure } from "@nexternel/domain";
import type { EchartsWidgetConfig } from "./types";

const LEGACY_STYLE_TO_PRESET: Record<string, string> = {
  thermometer: "gauge-temperature",
  ring: "gauge",
  dial: "gauge",
  progress: "gauge-progress",
};

export function isEchartsWidgetType(type: string): boolean {
  return (
    type === "echarts" ||
    type === "gauge" ||
    type === "history" ||
    type.startsWith("echarts.")
  );
}

export function catalogTypeForPreset(presetId: string): string {
  return `echarts.${presetId}`;
}

export function presetIdFromCatalogType(catalogType: string): string | null {
  if (catalogType.startsWith("echarts.")) return catalogType.slice("echarts.".length);
  return null;
}

export function parseEchartsConfig(config: Record<string, unknown>): EchartsWidgetConfig {
  const presetId =
    typeof config.presetId === "string" && config.presetId
      ? config.presetId
      : typeof config.gaugeStyle === "string" && LEGACY_STYLE_TO_PRESET[config.gaugeStyle]
        ? LEGACY_STYLE_TO_PRESET[config.gaugeStyle]
        : "gauge";
  const range =
    config.range === "1h" ||
    config.range === "6h" ||
    config.range === "24h" ||
    config.range === "7d"
      ? (config.range as HistoryRange)
      : undefined;
  const min = coerceOptionalNumber(config.min);
  const max = coerceOptionalNumber(config.max);
  const accent = typeof config.accent === "string" ? config.accent : undefined;
  const optionOverride =
    config.optionOverride &&
    typeof config.optionOverride === "object" &&
    !Array.isArray(config.optionOverride)
      ? (config.optionOverride as Record<string, unknown>)
      : undefined;
  return { presetId, range, min, max, accent, optionOverride };
}

function coerceOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value.trim());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

/** Map legacy gauge/history widgets onto echarts + presetId. */
export function migrateWidgetToEcharts(widget: WidgetInstance): WidgetInstance {
  const catalogPreset = presetIdFromCatalogType(widget.type);
  if (catalogPreset) {
    return {
      ...widget,
      type: "echarts",
      config: {
        ...widget.config,
        presetId: catalogPreset,
      },
    };
  }

  if (widget.type === "echarts") {
    const cfg = parseEchartsConfig(widget.config);
    if (!widget.config.presetId) {
      return {
        ...widget,
        config: { ...widget.config, presetId: cfg.presetId },
      };
    }
    return widget;
  }

  if (widget.type === "gauge") {
    const style =
      typeof widget.config.gaugeStyle === "string" ? widget.config.gaugeStyle : "dial";
    const presetId = LEGACY_STYLE_TO_PRESET[style] ?? "gauge";
    const { gaugeStyle: _drop, ...rest } = widget.config;
    return {
      ...widget,
      type: "echarts",
      config: { ...rest, presetId },
    };
  }

  if (widget.type === "history") {
    return {
      ...widget,
      type: "echarts",
      config: {
        ...widget.config,
        presetId: "line-basic",
        range:
          widget.config.range === "1h" ||
          widget.config.range === "6h" ||
          widget.config.range === "24h" ||
          widget.config.range === "7d"
            ? widget.config.range
            : "24h",
      },
    };
  }

  return widget;
}

export function defaultRangeForKind(kind: string | undefined): { min: number; max: number } {
  if (kind === "temperature") return { min: 0, max: 60 };
  if (kind === "humidity" || kind === "battery") return { min: 0, max: 100 };
  if (kind === "pressure") return { min: 950, max: 1050 };
  if (kind === "co2") return { min: 400, max: 2500 };
  if (kind === "power") return { min: 0, max: 5000 };
  if (kind === "energy") return { min: 0, max: 50 };
  return { min: 0, max: 100 };
}

/** A kind's usual range in the home's own unit. In °F on tidy numbers of its own. */
export function shownRangeForKind(kind: string | undefined, measure: Measure): { min: number; max: number } {
  return kind === "temperature" && !measure.difference && shownUnit(measure) === "°F" ? { min: 20, max: 140 } : defaultRangeForKind(kind);
}

/** The range typed for a chart (kept in the reading's own unit), in the home's. */
export function shownBounds(config: { min?: number; max?: number }, measure: Measure): { min?: number; max?: number } {
  const of = (v: number | undefined) => (v === undefined ? undefined : toShown(v, measure));
  return { min: of(config.min), max: of(config.max) };
}

/** A panel's one range belongs to all its readings: it is in degrees only when every one of them is. */
export function measureOfAll(readings: readonly Measure[]): Measure {
  return readings.length && readings.every((r) => isDegrees(r.unit)) ? readings[0]! : {};
}

/** The dial's or chart's range, in the home's own unit. */
export function resolveMinMax(
  typed: EchartsWidgetConfig,
  cap: Capability | undefined
): { min: number; max: number } {
  const measure = cap ?? {};
  const config = shownBounds(typed, measure);
  const fallback = shownRangeForKind(cap?.kind, measure);
  const value = typeof cap?.state?.value === "number" ? toShown(cap.state.value, measure) : 0;
  let { min, max } = fallback;
  if (config.min !== undefined) min = config.min;
  if (config.max !== undefined) max = config.max;
  if (config.min === undefined && config.max === undefined && value > max) {
    max = Math.ceil(value / 10) * 10;
  }
  if (min >= max) max = min + 1;
  return { min, max };
}

export function liveValue(cap: Capability | undefined): number | null {
  if (!cap?.state) return null;
  if (cap.state.quality === "stale" || cap.state.quality === "unknown" || cap.state.quality === "error") return null;
  const v = cap.state.value;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * Default gauge dial style for a newly created Gauge panel.
 * Rule: capability kind → preset id (deterministic; change later in Edit gauge).
 */
export function defaultPresetForKind(kind: string | undefined): string {
  switch (kind) {
    case "temperature":
      return "gauge-temperature";
    case "humidity":
      return "gauge";
    case "pressure":
      return "gauge-barometer";
    case "battery":
      return "gauge-progress";
    case "co2":
    case "pm1":
    case "pm25":
    case "pm10":
    case "number":
    case "voltage":
    case "current":
    case "power":
    case "energy":
      return "gauge";
    default:
      return "gauge";
  }
}

/** @alias defaultPresetForKind */
export const defaultGaugePresetForCapabilityKind = defaultPresetForKind;
