/**
 * What was used and what it cost in a day, week, month or year: the totals, the same moment of the period
 * before, and a bar for each hour, day or month.
 */
import { useCallback, useMemo, useState } from "react";
import { Box, IconButton, Typography, useTheme } from "@mui/material";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ReactECharts from "echarts-for-react";
import { currencyOf, ENERGY_PERIODS, moneyText, type Currency, type EnergyPeriod } from "@nexternel/domain";
import { api, type EnergyUse } from "../../api";
import { axisMoney, barLabels, PERIOD_WORDS, periodTitle, previousTitle, SOURCE_COLOURS, stackOrder, usedText } from "../../lib/energy";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { useSkin } from "../../skins/SkinProvider";
import { insetSx } from "../../skins/surfaceStyles";
import { echartsInitTheme, echartsPaletteFromTheme } from "../../widgets/echarts/chart-theme";
import { applySafeChartTooltip } from "../../widgets/echarts/chart-tooltip";
import { EChartsHost, useEChartsHost } from "../../widgets/echarts/EChartsHost";
import { ButtonRow } from "../ButtonRow";
import { panelContentRootSx } from "../DashboardTileBody";
import { PanelNotice } from "../PanelNotice";
import { Segmented } from "../Segmented";
import { VisualizationSlot } from "../VisualizationSlot";
import { NoMeters } from "./NoMeters";

/** Money, or one of the units something is measured in. */
const MONEY = "money";

export function UseAndCost({ startWith }: { startWith: EnergyPeriod }) {
  const [period, setPeriod] = useState<EnergyPeriod>(startWith);
  const [date, setDate] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const { data, error } = usePanelPoll(() => api.energyUse(period, date), 60_000, [period, date, again]);
  useLiveChanges(["energy"], useCallback(() => setAgain((n) => n + 1), []));
  useReportPanelItems({ ...ITEM_NEEDS.energyUse, count: 1, across: 1 }, true);

  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!data.sources.length) return <NoMeters text="No meters yet" button="Add meter" />;

  const money = currencyOf(data.currency);
  const priced = data.sources.some((s) => s.cost !== null);
  const units = [...new Set(data.sources.map((s) => s.unit))];
  const choices = [...units.map((u) => ({ value: u, label: u })), ...(priced ? [{ value: MONEY, label: money.symbol }] : [])];
  const shown = choices.some((c) => c.value === chosen) ? chosen! : choices[0]!.value;

  return (
    <Box sx={panelContentRootSx({ containerType: "size", p: 1, gap: 1, // A small panel keeps the period it is set to, with its name and arrows.
        "@container (max-height: 190px)": { "& .en-choice": { display: "none" } }, "@container (max-width: 290px)": { "& .en-choice": { width: "100%" }, "& .en-choice .MuiButton-root": { flex: "1 1 0", px: 0.25, typography: "caption", fontWeight: "fontWeightBold" } }, "@container (max-width: 290px) and (max-height: 400px)": { "& .en-choice": { display: "none" } }, "@container (max-width: 200px)": { "& .en-choice": { display: "none" } }, "@container (max-height: 260px)": { "& .en-chart": { display: "none" } } })}>
      <Box className="en-choices" sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between", flexShrink: 0, "& .MuiButton-root": { minWidth: 0, px: 1.25, py: 0.5 }, "@container (max-width: 560px)": { justifyContent: "center" } }}>
        <Box className="en-choice">
          <Segmented
            label="Period"
            value={period}
            options={ENERGY_PERIODS.map((p) => ({ value: p, label: PERIOD_WORDS[p] }))}
            onChange={(p) => {
              setPeriod(p);
              setDate(null);
            }}
          />
        </Box>
        <ButtonRow flexWrap="nowrap" sx={{ gap: 0 }}>
          <IconButton aria-label="Earlier" size="small" disabled={!data.before} onClick={() => setDate(data.before)}>
            <ChevronLeftRoundedIcon />
          </IconButton>
          <Typography variant="subtitle2" component="span" noWrap sx={{ minWidth: 80, px: 0.5, textAlign: "center" }}>
            {periodTitle(data.period, data.start)}
          </Typography>
          <IconButton aria-label="Later" size="small" disabled={!data.after} onClick={() => setDate(data.after)}>
            <ChevronRightRoundedIcon />
          </IconButton>
        </ButtonRow>
        {choices.length > 1 ? (
          <Box className="en-choice">
            <Segmented label="Show" value={shown} options={choices} onChange={setChosen} />
          </Box>
        ) : null}
      </Box>
      <Totals use={data} shown={shown} money={money} />
      <Box className="en-chart" sx={{ flex: 1, minHeight: 120, display: "flex" }}>
        <VisualizationSlot>
          <EChartsHost>
            <Bars use={data} shown={shown} money={money} />
          </EChartsHost>
        </VisualizationSlot>
      </Box>
    </Box>
  );
}

function Totals({ use, shown, money }: { use: EnergyUse; shown: string; money: Currency }) {
  const inMoney = shown === MONEY;
  const counted = use.sources.filter((s) => (inMoney ? s.cost !== null : s.unit === shown));
  const sum = (list: { id: string; used: number; cost: number | null }[]) =>
    list.filter((s) => counted.some((c) => c.id === s.id)).reduce((a, s) => a + (inMoney ? (s.cost ?? 0) : s.used), 0);
  // What went to the grid was not used here.
  const total = sum(use.sources) - (shown === "kWh" ? use.sent : 0);
  const text = (n: number) => (inMoney ? moneyText(n, money) : usedText(n, shown));
  const standing = inMoney ? counted.reduce((a, s) => a + (s.standing ?? 0), 0) : 0;

  const extra: [string, string][] = [];
  // The period before does not say how much went to the grid.
  if (use.previous && (inMoney || !use.sent)) extra.push([previousTitle({ ...use, previous: use.previous }), text(sum(use.previous.sources))]);
  if (standing > 0) extra.push(["Standing charge", text(standing)]);

  const tiles = use.sources.map((s) => {
    const cost = s.cost === null ? null : moneyText(s.cost, money);
    const used = usedText(s.used, s.unit);
    const first = inMoney && cost !== null ? cost : used;
    return { id: s.id, name: s.name, colour: SOURCE_COLOURS[s.kind] as string | null, main: first, lines: [first === used ? cost : used, s.why].filter((x): x is string => Boolean(x)), extra: [] as [string, string][] };
  });
  if (use.sent > 0) tiles.push({ id: "sent", name: "Sent to the grid", colour: null, main: usedText(use.sent, "kWh"), lines: [], extra: [] });
  if (counted.length > 1) tiles.unshift({ id: "total", name: "Total", colour: null, main: text(total), lines: [], extra });
  else (tiles.find((t) => t.id === counted[0]?.id) ?? tiles[0]!).extra = extra;

  return (
    <Box sx={{ display: "grid", gap: 1, flexShrink: 0, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 112px), 1fr))" }}>
      {tiles.map((t) => (
        <Box key={t.id} sx={[insetSx(), { bgcolor: "background.paper", px: 1.25, py: 0.75, minWidth: 0 }]}>
          <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
            {t.colour ? <Box component="span" sx={{ width: 10, height: 10, borderRadius: 0.4, bgcolor: t.colour, flexShrink: 0 }} /> : null}
            <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
              {t.name}
            </Box>
          </Typography>
          <Typography variant="h5" component="div" noWrap sx={{ fontVariantNumeric: "tabular-nums" }}>
            {t.main}
          </Typography>
          {t.lines.map((l) => (
            <Typography key={l} variant="caption" color="text.secondary" component="div" noWrap>
              {l}
            </Typography>
          ))}
          {t.extra.map(([label, value]) => (
            <Typography key={label} variant="caption" color="text.secondary" component="div">
              {label}{" "}
              <Box component="span" sx={{ color: "text.primary", fontWeight: "fontWeightBold", whiteSpace: "nowrap" }}>
                {value}
              </Box>
            </Typography>
          ))}
        </Box>
      ))}
    </Box>
  );
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function Bars({ use, shown, money }: { use: EnergyUse; shown: string; money: Currency }) {
  const theme = useTheme();
  const palette = useMemo(() => echartsPaletteFromTheme(theme), [theme]);
  const initTheme = useMemo(() => echartsInitTheme(theme), [theme]);
  const { textScale } = useSkin();
  const { rect, chartRef } = useEChartsHost();

  const option = useMemo(() => {
    const inMoney = shown === MONEY;
    const series = use.sources
      .filter((s) => (inMoney ? s.cost !== null : s.unit === shown))
      .sort(stackOrder)
      .map((s) => ({ s, values: inMoney ? s.costBars.map((v) => v ?? 0) : s.bars }));
    const totals = use.bars.map((_, i) => series.reduce((a, x) => a + x.values[i]!, 0));
    const top = use.bars.map((_, i) => series.reduce((last, x, at) => (x.values[i]! > 0 ? at : last), -1));
    const labels = barLabels(use);
    const axis = inMoney ? axisMoney(Math.max(...totals), money) : (v: number) => v.toLocaleString();
    const value = (v: number) => (inMoney ? moneyText(v, money) : usedText(v, shown));
    const fontSize = Math.round(11 * textScale);
    return applySafeChartTooltip({
      animationDuration: 300,
      textStyle: { fontFamily: palette.fontFamily },
      grid: { left: 4, right: 8, top: 10, bottom: 2, containLabel: true },
      xAxis: { type: "category", data: labels.short, axisTick: { show: false }, axisLine: { lineStyle: { color: palette.splitLine } }, axisLabel: { color: palette.textSecondary, fontSize, hideOverlap: true, ...(use.period === "month" ? { interval: (i: number) => i === 0 || (i + 1) % 5 === 0 } : {}) } },
      yAxis: { type: "value", splitNumber: 4, axisLabel: { color: palette.textSecondary, fontSize, formatter: axis }, splitLine: { lineStyle: { color: palette.splitLine } } },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number; seriesIndex: number; marker: string }[]) => {
          const i = params[0]?.dataIndex ?? 0;
          const lines = params.map((p) => `${p.marker}${escape(series[p.seriesIndex]!.s.name)} <b>${escape(value(series[p.seriesIndex]!.values[i]!))}</b>`);
          if (series.length > 1) lines.push(`Total <b>${escape(value(totals[i]!))}</b>`);
          return `<div>${escape(labels.long[i]!)}</div>${lines.join("<br/>")}`;
        },
      },
      series: series.map(({ s, values }, at) => ({
        name: s.name,
        type: "bar",
        stack: "use",
        barMaxWidth: 28,
        barCategoryGap: "30%",
        itemStyle: { color: SOURCE_COLOURS[s.kind], borderColor: palette.background, borderWidth: series.length > 1 ? 1 : 0 },
        data: values.map((v, i) => ({ value: v, itemStyle: { borderRadius: top[i] === at ? [4, 4, 0, 0] : 0, ...(v > 0 ? {} : { borderWidth: 0 }) } })),
      })),
    });
  }, [use, shown, money, palette, textScale]);

  if (rect.width <= 0 || rect.height <= 0) return null;
  return (
    <ReactECharts
      theme={initTheme}
      option={option}
      notMerge
      style={{ width: "100%", height: "100%", display: "block", flex: 1, minHeight: 0 }}
      opts={{ renderer: "canvas" }}
      onChartReady={(chart) => {
        chartRef.current = chart;
        chart.resize({ width: rect.width, height: rect.height });
      }}
    />
  );
}
