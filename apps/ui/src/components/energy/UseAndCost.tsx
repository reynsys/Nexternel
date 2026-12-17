/**
 * What was used and what it cost in a day, week, month or year. Each source has its own chart on its own scale
 * (Rey 17/12: on one scale electricity cannot be seen beside gas), with its total and the same moment of the
 * period before; Compare puts the bars of the period before beside its own.
 */
import { useCallback, useMemo, useState } from "react";
import { Box, Button, IconButton, Typography, useTheme } from "@mui/material";
import ChevronLeftRoundedIcon from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRoundedIcon from "@mui/icons-material/ChevronRightRounded";
import ReactECharts from "echarts-for-react";
import { currencyOf, ENERGY_PERIODS, moneyText, type Currency, type EnergyPeriod } from "@nexternel/domain";
import { api, type EnergyUse } from "../../api";
import { axisMoney, barLabels, compareTitles, PERIOD_WORDS, periodTitle, previousTitle, SOURCE_COLOURS, sourceOrder, usedText } from "../../lib/energy";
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

/** What was used, in the unit of each source, or money. */
type Shown = "used" | "money";
type Source = EnergyUse["sources"][number];

export function UseAndCost({ startWith }: { startWith: EnergyPeriod }) {
  const [period, setPeriod] = useState<EnergyPeriod>(startWith);
  const [date, setDate] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Shown>("used");
  const [compare, setCompare] = useState(false);
  const [again, setAgain] = useState(0);
  const { data, error } = usePanelPoll(() => api.energyUse(period, date, compare), 60_000, [period, date, compare, again]);
  useLiveChanges(["energy"], useCallback(() => setAgain((n) => n + 1), []));
  useReportPanelItems({ ...ITEM_NEEDS.energyUse, count: Math.max(1, data?.sources.length ?? 1), across: 1 }, true);

  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!data.sources.length) return <NoMeters text="No meters yet" button="Add meter" />;

  const money = currencyOf(data.currency);
  const priced = data.sources.some((s) => s.cost !== null);
  const units = [...new Set(data.sources.map((s) => s.unit))];
  const shown: Shown = priced ? chosen : "used";
  const sources = [...data.sources].sort(sourceOrder);

  return (
    <Box
      sx={panelContentRootSx({
        containerType: "size",
        p: 1,
        gap: 1,
        "& .en-cards": { flex: "1 0 auto", display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))", gridAutoRows: "minmax(230px, 1fr)" },
        // A small panel keeps the period it is set to, with its name and arrows.
        "@container (max-height: 190px)": { "& .en-choice": { display: "none" } },
        "@container (max-width: 290px)": { "& .en-periods": { width: "100%" }, "& .en-periods .MuiButton-root": { flex: "1 1 0", px: 0.25, typography: "caption", fontWeight: "fontWeightBold" } },
        "@container (max-width: 290px) and (max-height: 400px)": { "& .en-choice": { display: "none" } },
        "@container (max-width: 200px)": { "& .en-choice": { display: "none" } },
        // No room for bars: the totals alone, as small boxes.
        "@container (max-height: 260px)": { "& .en-chart, & .en-compare": { display: "none" }, "& .en-cards": { flex: "0 0 auto", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 112px), 1fr))", gridAutoRows: "auto" } },
      })}
    >
      <Box className="en-choices" sx={{ display: "flex", flexWrap: "wrap", gap: 1, alignItems: "center", justifyContent: "space-between", flexShrink: 0, "& .MuiButton-root": { minWidth: 0, px: 1.25, py: 0.5 }, "@container (max-width: 560px)": { justifyContent: "center" } }}>
        <Box className="en-choice en-periods">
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
        <ButtonRow className="en-choice">
          {priced ? <Segmented label="Show" value={shown} options={[{ value: "used" as Shown, label: units.length === 1 ? units[0] : "Used" }, { value: "money" as Shown, label: money.symbol }]} onChange={setChosen} /> : null}
          <Button className="en-compare" variant={compare ? "contained" : "outlined"} aria-pressed={compare} disabled={!data.before && !compare} onClick={() => setCompare(!compare)}>
            Compare
          </Button>
        </ButtonRow>
      </Box>
      <Whole use={data} inMoney={shown === "money"} money={money} />
      <Box className="en-cards">
        {sources.map((s) => (
          <SourceCard key={s.id} source={s} use={data} inMoney={shown === "money" && s.cost !== null} money={money} />
        ))}
      </Box>
    </Box>
  );
}

/** What belongs to no single source: the bill of them together, and what went to the grid. */
function Whole({ use, inMoney, money }: { use: EnergyUse; inMoney: boolean; money: Currency }) {
  const priced = use.sources.filter((s) => s.cost !== null);
  const sum = (list: { id: string; cost: number | null }[]) => list.filter((s) => priced.some((p) => p.id === s.id)).reduce((a, s) => a + (s.cost ?? 0), 0);
  const items: [string, string, string | null][] = [];
  if (inMoney && priced.length > 1) items.push(["Total", moneyText(sum(use.sources), money), use.previous ? `${previousTitle({ ...use, previous: use.previous })} ${moneyText(sum(use.previous.sources), money)}` : null]);
  if (use.sent > 0) items.push(["Sent to the grid", usedText(use.sent, "kWh"), null]);
  if (!items.length) return null;
  return (
    <Box sx={[insetSx(), { bgcolor: "background.paper", px: 1.25, py: 0.75, flexShrink: 0, display: "flex", flexWrap: "wrap", columnGap: 3, rowGap: 0.5 }]}>
      {items.map(([label, value, more]) => (
        <Box key={label} sx={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {label}
          </Typography>
          <Typography variant="subtitle1" component="span" noWrap sx={{ fontVariantNumeric: "tabular-nums" }}>
            {value}
          </Typography>
          {more ? (
            <Typography variant="caption" color="text.secondary">
              {more}
            </Typography>
          ) : null}
        </Box>
      ))}
    </Box>
  );
}

const Colour = ({ colour, pale }: { colour: string; pale?: boolean }) => <Box component="span" sx={{ width: 10, height: 10, borderRadius: 0.4, bgcolor: colour, opacity: pale ? PALE : 1, flexShrink: 0 }} />;

/** One source: its total, the same moment of the period before, and its bars. */
function SourceCard({ source: s, use, inMoney, money }: { source: Source; use: EnergyUse; inMoney: boolean; money: Currency }) {
  const used = usedText(s.used, s.unit);
  const cost = s.cost === null ? null : moneyText(s.cost, money);
  const before = use.previous?.sources.find((x) => x.id === s.id);
  const lines: [string, string | null][] = [];
  if (inMoney) lines.push([used, null]);
  else if (cost) lines.push([cost, null]);
  if (use.previous && before && (!inMoney || before.cost !== null)) lines.push([previousTitle({ ...use, previous: use.previous }), inMoney ? moneyText(before.cost ?? 0, money) : usedText(before.used, s.unit)]);
  if (inMoney && s.standing) lines.push(["Standing charge", moneyText(s.standing, money)]);
  if (s.why) lines.push([s.why, null]);
  const colour = SOURCE_COLOURS[s.kind];
  const titles = use.beside ? compareTitles(use) : null;
  return (
    <Box sx={[insetSx(), { bgcolor: "background.paper", px: 1.25, py: 0.75, minWidth: 0, display: "flex", flexDirection: "column" }]}>
      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
        <Colour colour={colour} />
        <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
          {s.name}
        </Box>
      </Typography>
      <Typography variant="h5" component="div" noWrap sx={{ fontVariantNumeric: "tabular-nums" }}>
        {inMoney ? cost : used}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 2 }}>
        {lines.map(([label, value]) => (
          <Typography key={label} variant="caption" color="text.secondary" component="div">
            {label}
            {value === null ? null : (
              <>
                {" "}
                <Box component="span" sx={{ color: "text.primary", fontWeight: "fontWeightBold", whiteSpace: "nowrap" }}>
                  {value}
                </Box>
              </>
            )}
          </Typography>
        ))}
      </Box>
      <Box className="en-chart" sx={{ position: "relative", flex: 1, minHeight: 110, mt: 0.75 }}>
        {/* Out of the flow: a drawn chart would keep its card from getting lower again. */}
        <Box sx={{ position: "absolute", inset: 0, display: "flex" }}>
          <VisualizationSlot>
            <EChartsHost>
              <Bars source={s} use={use} inMoney={inMoney} money={money} />
            </EChartsHost>
          </VisualizationSlot>
        </Box>
      </Box>
      {titles ? (
        <Typography className="en-chart" variant="caption" color="text.secondary" component="div" sx={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 2, flexShrink: 0 }}>
          {[titles.before, titles.now].map((t, i) => (
            <Box key={t} component="span" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
              <Colour colour={colour} pale={i === 0} />
              {t}
            </Box>
          ))}
        </Typography>
      ) : null}
    </Box>
  );
}

/** How strong the bars of the period before are. */
const PALE = 0.4;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function Bars({ source, use, inMoney, money }: { source: Source; use: EnergyUse; inMoney: boolean; money: Currency }) {
  const theme = useTheme();
  const palette = useMemo(() => echartsPaletteFromTheme(theme), [theme]);
  const initTheme = useMemo(() => echartsInitTheme(theme), [theme]);
  const { textScale } = useSkin();
  const { rect, chartRef } = useEChartsHost();

  const option = useMemo(() => {
    const values: (number | null)[] = inMoney ? source.costBars : source.bars;
    const other = use.beside?.sources.find((s) => s.id === source.id);
    const before = other ? (inMoney ? other.costBars : other.bars) : null;
    const now = barLabels(use);
    const then = use.beside && use.before ? barLabels({ period: use.period, start: use.before, bars: use.beside.bars }) : null;
    // January has days that February has not: their bars stand at the end.
    const under = before && then && before.length > values.length ? [...now.short, ...then.short.slice(values.length)] : now.short;
    const axis = inMoney ? axisMoney(Math.max(0, ...values.map((v) => v ?? 0), ...(before ?? []).map((v) => v ?? 0)), money) : (v: number) => v.toLocaleString();
    const value = (v: number) => (inMoney ? moneyText(v, money) : usedText(v, source.unit));
    const colour = SOURCE_COLOURS[source.kind];
    const titles = compareTitles(use);
    const bar = (name: string, data: (number | null)[], opacity: number) => ({ name, type: "bar", barMaxWidth: 28, barGap: "10%", barCategoryGap: before ? "20%" : "30%", itemStyle: { color: colour, opacity, borderRadius: [3, 3, 0, 0] }, data });
    const fontSize = Math.round(11 * textScale);
    return applySafeChartTooltip({
      animationDuration: 300,
      textStyle: { fontFamily: palette.fontFamily },
      grid: { left: 4, right: 8, top: 10, bottom: 2, containLabel: true },
      xAxis: { type: "category", data: under, axisTick: { show: false }, axisLine: { lineStyle: { color: palette.splitLine } }, axisLabel: { color: palette.textSecondary, fontSize, hideOverlap: true, ...(use.period === "month" ? { interval: (i: number) => i === 0 || (i + 1) % 5 === 0 } : {}) } },
      yAxis: { type: "value", splitNumber: 4, axisLabel: { color: palette.textSecondary, fontSize, formatter: axis }, splitLine: { lineStyle: { color: palette.splitLine } } },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number }[]) => {
          const i = params[0]?.dataIndex ?? 0;
          const dot = (o: number) => `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${colour};opacity:${o}"></span>`;
          if (!before || !then) return `<div>${escape(now.long[i]!)}</div>${dot(1)}${escape(source.name)} <b>${escape(value(values[i] ?? 0))}</b>`;
          // The hours are the same in both; days and months have their own names.
          const day = use.period === "day";
          const line = (o: number, label: string | undefined, v: number | null | undefined) => (label === undefined || v === null || v === undefined ? [] : [`${dot(o)}${escape(label)} <b>${escape(value(v))}</b>`]);
          const lines = [...line(PALE, day ? titles.before : then.long[i], before[i]), ...line(1, day ? titles.now : now.long[i], use.bars[i]! > use.now ? null : values[i])];
          return `<div>${escape(day ? now.long[i]! : source.name)}</div>${lines.join("<br/>")}`;
        },
      },
      series: [...(before ? [bar(titles.before, before, PALE)] : []), bar(titles.now, values, 1)],
    });
  }, [source, use, inMoney, money, palette, textScale]);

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
