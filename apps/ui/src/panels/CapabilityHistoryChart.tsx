import { shownUnit, toShown } from "@nexternel/domain";
import { useEffect, useMemo, useState } from "react";
import { Box, CircularProgress, Typography, useTheme } from "@mui/material";
import ReactECharts from "echarts-for-react";
import ShowChartIcon from "@mui/icons-material/ShowChart";
import { ICON_SIZE } from "../lib/appearance/type";
import type { HistoryPoint, HistoryRange, ResolvedPanelCapability } from "../api";
import { echartsInitTheme, echartsPaletteFromTheme } from "../widgets/echarts/chart-theme";
import { applySafeChartTooltip } from "../widgets/echarts/chart-tooltip";
import { shownRangeForKind } from "../widgets/echarts/config";
import { buildFinalOption } from "../widgets/echarts/merge-option";
import { getEchartsPreset } from "../widgets/echarts";
import { EChartsHost, useEChartsHost } from "../widgets/echarts/EChartsHost";
import { capabilityOptionPrimary } from "../lib/capability-picker";
import { asSwitchCapability } from "./panel-capabilities";
import { PanelItemChrome } from "./PanelItemChrome";
import { VisualizationSlot } from "../components/VisualizationSlot";
import { PanelValueSummary } from "./PanelValueSummary";
import { usePanelResponsiveSemanticState } from "./responsive";
import { parseCapabilityReading } from "./parse-capability-reading";
import { shownPoints } from "../widgets/echarts/types";
import { useSkin } from "../skins/SkinProvider";
import { usePanelData } from "../lib/sample-data";

/** History came back empty (no readings in the chart's period). */
export const NO_READINGS = "No data";

const PERIOD_WORDS: Record<HistoryRange, string> = {
  "1h": "the last hour",
  "6h": "the last 6 hours",
  "24h": "the last 24 hours",
  "7d": "the last 7 days",
};

/** "No readings in the last 24 hours" — the empty chart's words. */
export function noReadingsText(range: HistoryRange): string {
  return `No readings in ${PERIOD_WORDS[range] ?? "this period"}`;
}

type PrefetchedHistory = {
  loading: boolean;
  error: string | null;
  points: HistoryPoint[];
};

type Props = {
  capability: ResolvedPanelCapability;
  range: HistoryRange;
  presetId?: string;
  /** The typed range, in the home's own unit. */
  chartMin?: number;
  chartMax?: number;
  /** Parent-loaded history (Charts panel batch request). */
  prefetched?: PrefetchedHistory;
  /** When the section tile already names the series, omit chrome title. */
  hideItemTitle?: boolean;
};

function resolvePanelChartMinMax(
  capability: ResolvedPanelCapability,
  chartMin?: number,
  chartMax?: number
): { min: number; max: number } {
  const fallback = shownRangeForKind(capability.kind, capability);
  let { min, max } = fallback;
  if (chartMin !== undefined) min = chartMin;
  if (chartMax !== undefined) max = chartMax;
  if (min >= max) max = min + 1;
  return { min, max };
}

type ChartCanvasProps = {
  capability: ResolvedPanelCapability;
  range: HistoryRange;
  presetId: string;
  chartMin?: number;
  chartMax?: number;
  loading: boolean;
  error: string | null;
  points: HistoryPoint[];
};

function CapabilityHistoryChartCanvas({
  capability,
  range,
  presetId,
  chartMin,
  chartMax,
  loading,
  error,
  points,
}: ChartCanvasProps) {
  const theme = useTheme();
  const chartPalette = useMemo(() => echartsPaletteFromTheme(theme), [theme]);
  const initTheme = useMemo(() => echartsInitTheme(theme), [theme]);
  const preset = getEchartsPreset(presetId);
  const { rect, chartRef } = useEChartsHost();
  const { textScale } = useSkin();

  const option = useMemo(() => {
    const { min, max } = resolvePanelChartMinMax(capability, chartMin, chartMax);
    const built = preset.buildOption({
      value: 0,
      unit: shownUnit(capability),
      title: capability.name,
      kind: capability.kind,
      min,
      max,
      rangeSet: chartMin !== undefined || chartMax !== undefined,
      palette: chartPalette,
      points: shownPoints(points, capability),
      range,
      textScale,
    });
    const merged = buildFinalOption(built, undefined);
    return applySafeChartTooltip(merged);
  }, [preset, capability, chartMin, chartMax, points, range, chartPalette, textScale]);

  const ready = rect.width > 0 && rect.height > 0;

  if (loading) {
    return (
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          height: "100%",
        }}
      >
        <CircularProgress size={22} />
      </Box>
    );
  }

  if (error && points.length === 0) {
    // In the middle of the chart, in words: what is missing, for which period.
    return (
      <Box
        role="status"
        sx={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 0.5, height: "100%", p: 1.5, textAlign: "center" }}
      >
        <ShowChartIcon sx={{ fontSize: ICON_SIZE.picker, color: "text.disabled" }} />
        <Typography variant="body2" color="text.secondary">
          {error === NO_READINGS ? noReadingsText(range) : error}
        </Typography>
      </Box>
    );
  }

  if (!ready) return null;

  return (
    <ReactECharts
          key={preset.id}
      theme={initTheme}
      option={option}
      style={{ width: "100%", height: "100%", display: "block", flex: 1, minHeight: 0 }}
      opts={{ renderer: "canvas" }}
      onChartReady={(chart) => {
        chartRef.current = chart;
        if (rect.width > 0 && rect.height > 0) {
          chart.resize({ width: rect.width, height: rect.height });
        }
      }}
    />
  );
}

export function CapabilityHistoryChart({
  capability,
  range,
  presetId = "line-basic",
  chartMin,
  chartMax,
  prefetched,
  hideItemTitle = false,
}: Props) {
  const [loading, setLoading] = useState(prefetched?.loading ?? true);
  const [error, setError] = useState<string | null>(prefetched?.error ?? null);
  const [points, setPoints] = useState<HistoryPoint[]>(prefetched?.points ?? []);

  const data = usePanelData();
  useEffect(() => {
    if (prefetched) {
      setLoading(prefetched.loading);
      setError(prefetched.error);
      setPoints(prefetched.points);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void data
      .history(capability.id, range)
      .then((res) => {
        if (cancelled) return;
        setPoints(res.points);
        if (res.points.length === 0) {
          setError(NO_READINGS);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setPoints([]);
        const message = err instanceof Error ? err.message : "Failed";
        setError(message.includes("HTTP 429") ? "Too many chart requests — wait a moment" : message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [capability.id, range, prefetched, data]);

  const { state: responsiveState } = usePanelResponsiveSemanticState();
  const showSummary =
    responsiveState === "summary" || responsiveState === "insufficient";

  const latestPoint = points.length > 0 ? points[points.length - 1] : null;

  if (showSummary) {
    const reading = latestPoint
      ? {
          value: String(toShown(latestPoint.v, capability)),
          unit: shownUnit(capability),
        }
      : parseCapabilityReading(capability);
    return (
      <PanelItemChrome
        cap={capability}
        title={hideItemTitle ? null : capabilityOptionPrimary(asSwitchCapability(capability))}
      >
        <PanelValueSummary
          label={capability.name}
          value={reading.value}
          unit={reading.unit || undefined}
        />
      </PanelItemChrome>
    );
  }

  return (
    <PanelItemChrome
      cap={capability}
      title={hideItemTitle ? null : capabilityOptionPrimary(asSwitchCapability(capability))}
    >
      <VisualizationSlot>
        <EChartsHost>
          <CapabilityHistoryChartCanvas
            capability={capability}
            range={range}
            presetId={presetId}
            chartMin={chartMin}
            chartMax={chartMax}
            loading={loading}
            error={error}
            points={points}
          />
        </EChartsHost>
      </VisualizationSlot>
    </PanelItemChrome>
  );
}

