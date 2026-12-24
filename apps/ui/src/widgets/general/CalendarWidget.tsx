import { homeFormat } from "@nexternel/domain";
import { useEffect, useMemo, useState } from "react";
import { Box, Button, Typography } from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import WarningAmberRoundedIcon from "@mui/icons-material/WarningAmberRounded";
import type { CalendarEntry, CalendarResponse, WidgetInstance } from "../../api";
import { calendarShortTitleLabel, calendarTitleLabel } from "../../lib/panel-heading";
import { genericTileFitLinesSize, genericTileLinesQuerySx } from "./tile-type";
import { panelContentRootSx } from "../../components/DashboardTileBody";
import { PanelNotice } from "../../components/PanelNotice";
import { useDashboardTileChrome } from "../../lib/dashboard-tile-context";
import { calendarKinds, calendarPlan, DATE_PX, dayKey, dayOf, daysFrom, daysThatFit, entriesByDay, KIND_PX, kindKey, LEGEND_LINE_PX, LINE_PX, monthCells, namesUnderDate, numberDay, ROW_PX, shortDay, type CalendarKind } from "../../lib/calendar-month";
import { ICON_SIZE } from "../../lib/appearance/type";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelSize } from "../../lib/panel-size-context";
import { usePanelData } from "../../lib/sample-data";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { useSkin } from "../../skins/SkinProvider";

const WEEK_DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
/** From the home's first day of the week. */
const weekDays = () => WEEK_DAYS.map((_, i) => WEEK_DAYS[(i + homeFormat().weekStart) % 7]!);
/** A wall screen left on another month goes back to this one. */
const BACK_TO_NOW_MS = 2 * 60_000;
const MAX_DOTS = 4;

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The dates extensions bring, renewed as soon as one changes. */
function useCalendarDates() {
  const panelData = usePanelData();
  const [changed, setChanged] = useState(0);
  useLiveChanges(["calendar", "plugins"], () => setChanged((n) => n + 1));
  return usePanelPoll<CalendarResponse>(() => panelData.calendar(), 300_000, [panelData, changed]);
}

/** One thing on a day. The ring keeps a black or white one visible on any background. */
const Dot = ({ colour, px }: { colour: string | null; px: number | string }) => (
  <Box
    component="span"
    data-nx-calendar-dot
    sx={{ width: px, height: px, borderRadius: "50%", flexShrink: 0, bgcolor: colour ?? "primary.main", boxShadow: (t) => `0 0 0 1px ${t.palette.divider}` }}
  />
);

const Named = ({ colour, label }: { colour: string | null; label: string }) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, minWidth: 0, maxWidth: "100%" }}>
    <Dot colour={colour} px={9} />
    <Typography variant="body2" noWrap title={label}>{label}</Typography>
  </Box>
);

/** The next days as a table: a row for each day, a column for each kind, and under it which is which. */
function DaysTable({ list, kinds, on, textScale }: { list: [string, CalendarEntry[]][]; kinds: CalendarKind[]; on: Set<string>; textScale: number }) {
  const scale = Math.max(1, textScale);
  return (
    <>
      <Box
        component="table"
        data-nx-calendar-table
        sx={{
          width: "100%",
          tableLayout: "fixed",
          borderCollapse: "collapse",
          flexShrink: 0,
          "& td, & tbody th": { height: ROW_PX * scale, p: 0, boxSizing: "border-box", borderBottom: 1, borderColor: "divider" },
          "& td": { borderLeft: 1, borderColor: "divider", textAlign: "center", lineHeight: 0 },
        }}
      >
        <colgroup>
          <col style={{ width: DATE_PX * scale }} />
          {kinds.map((k) => <col key={k.key} style={{ minWidth: KIND_PX * scale }} />)}
        </colgroup>
        <tbody>
          {list.map(([day]) => (
            <tr key={day} data-nx-calendar-line>
              <Typography component="th" scope="row" variant="body2" noWrap sx={{ textAlign: "left", fontWeight: "fontWeightBold" }}>
                {numberDay(day)}
              </Typography>
              {kinds.map((k) => {
                const here = on.has(`${day} ${k.key}`);
                return (
                  <Box component="td" key={k.key} title={here ? k.label : undefined} aria-label={here ? k.label : undefined}>
                    {here ? <Box component="span" sx={{ display: "inline-flex" }}><Dot colour={k.colour} px={11} /></Box> : null}
                  </Box>
                );
              })}
            </tr>
          ))}
        </tbody>
      </Box>
      <Box data-nx-calendar-legend sx={{ display: "flex", flexWrap: "wrap", columnGap: 1.25, pt: "6px", px: "1px", flexShrink: 0, "& .MuiTypography-root": { lineHeight: `${LEGEND_LINE_PX * scale}px` } }}>
        {kinds.map((k) => <Named key={k.key} colour={k.colour} label={k.label} />)}
      </Box>
    </>
  );
}

function MonthButtons({ onMove }: { onMove: (by: number) => void }) {
  return (
    <>
      {([["Previous month", -1, ChevronLeftIcon], ["Next month", 1, ChevronRightIcon]] as const).map(([label, by, Icon]) => (
        <Button
          key={label}
          variant="outlined"
          size="small"
          aria-label={label}
          onClick={() => onMove(by)}
          // The title line is low; a finger gets a taller place to press than the button drawn in it.
          sx={{ minWidth: 34, width: 34, minHeight: 28, height: 28, p: 0, overflow: "visible", "&::after": { content: '""', position: "absolute", inset: "-8px -3px" } }}
        >
          <Icon fontSize="small" />
        </Button>
      ))}
    </>
  );
}

export function CalendarWidget({ widget: _widget }: { widget: WidgetInstance }) {
  const now = useNow();
  const [offset, setOffset] = useState(0);
  const { data, error } = useCalendarDates();
  const { showBodyHeading, setTitleExtras } = useDashboardTileChrome();
  const size = usePanelSize();
  const { textScale } = useSkin();

  const shown = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const today = dayOf(now);
  const monthName = calendarTitleLabel(shown);
  const monthShort = calendarShortTitleLabel(shown);
  const cells = monthCells(year, month);
  const weeks = Math.ceil(cells.length / 7);

  useEffect(() => {
    if (!offset) return;
    const id = window.setTimeout(() => setOffset(0), BACK_TO_NOW_MS);
    return () => window.clearTimeout(id);
  }, [offset]);

  useEffect(() => {
    if (!setTitleExtras) return;
    setTitleExtras({ title: offset ? monthName : null, tools: <MonthButtons onMove={(by) => setOffset((o) => o + by)} />, short: { of: monthName, is: monthShort } });
    return () => setTitleExtras(null);
  }, [setTitleExtras, offset, monthName, monthShort]);

  const days = useMemo(() => entriesByDay(data?.sources ?? []), [data]);
  const problems = (data?.sources ?? []).filter((s) => s.problem);
  const hasDates = days.size > 0;
  const kinds = useMemo(() => calendarKinds(data?.sources ?? []), [data]);
  const on = useMemo(() => new Set((data?.sources ?? []).flatMap((s) => s.entries.map((e) => `${e.date} ${kindKey(s.id, e.label)}`))), [data]);
  const layout = calendarPlan({ width: size.width, height: size.height, weeks, kinds, problems: problems.map((s) => s.problem ?? ""), textScale });
  const next = daysFrom(days, offset ? dayKey(year, month, 1) : today, layout.lines);
  const daysPx = (layout.side ? layout.sidePx : size.width) - 20;
  const datePx = DATE_PX * Math.max(1, textScale);
  const under = namesUnderDate(next, daysPx - datePx, textScale);
  const list = layout.table ? next : daysThatFit(next, layout.lines, under ? daysPx : daysPx - datePx, textScale, under ? 1 : 0);
  // On a narrow screen: room for the month with its dots and the next days under it.
  // Always said, so a narrow screen gives the month the whole row: its title and month buttons need it.
  useReportPanelItems({ ...(hasDates || problems.length ? (kinds ? ITEM_NEEDS.calendarTable : ITEM_NEEDS.calendar) : ITEM_NEEDS.calendarMonth), count: 1, across: 1, extraPx: problems.length * 48 }, true);

  return (
    <Box sx={{ height: "100%", display: "flex", flexDirection: "column", overflow: "hidden", minHeight: 0 }}>
      {showBodyHeading && (
        <Typography variant="subtitle2" color="text.primary" noWrap sx={{ mb: 1, flexShrink: 0 }}>
          {monthName}
        </Typography>
      )}
      {error ? <PanelNotice>{error}</PanelNotice> : null}
      <Box sx={{ flex: 1, minHeight: 0, display: "flex", flexDirection: layout.side && (list.length || problems.length) ? "row" : "column" }}>
        <Box
          sx={panelContentRootSx({
            p: 1,
            minWidth: 0,
            // The month fits its tile: day names plus the weeks, sized by width and height.
            ...genericTileLinesQuerySx,
            height: "auto",
            // Smaller text rather than a month that runs out of its panel (short panels, large text).
            "--nx-cal-font": genericTileFitLinesSize(1 + weeks, { reservedPx: weeks * (hasDates ? 10 : 2) + 16, widthCqi: hasDates ? 4.6 : 3.6, max: "2.25rem", min: "0.5rem" }),
            "--nx-cal-dot": "clamp(4px, 1.9cqi, 9px)",
            display: "grid",
            gridTemplateColumns: "repeat(7, 1fr)",
            // Every row gets an equal share of the height and never more, so the month never scrolls or moves.
            gridTemplateRows: `repeat(${1 + weeks}, minmax(0, 1fr))`,
            overflow: "hidden",
            gap: 0.25,
            textAlign: "center",
          })}
        >
          {weekDays().map((d) => (
            <Typography
              key={d}
              variant="caption"
              color="primary.main"
              sx={{ fontSize: "var(--nx-cal-font)", fontWeight: "fontWeightBold", lineHeight: 1.2, minHeight: 0, alignSelf: "center" }}
            >
              {d}
            </Typography>
          ))}
          {cells.map((day, i) => {
            const key = day ? dayKey(year, month, day) : "";
            const on = days.get(key);
            const isToday = key === today;
            return (
              <Box
                key={i}
                title={on?.map((e) => e.label).join(", ")}
                aria-label={on ? `${shortDay(key)}: ${on.map((e) => e.label).join(", ")}` : undefined}
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 0,
                  overflow: "hidden",
                  borderRadius: 0.5,
                  fontSize: "var(--nx-cal-font)",
                  // The same line height as the day names, so the size from genericTileFitLinesSize
                  // (which counts 1.25 lines per row) always fits: a six-week month does not scroll.
                  lineHeight: 1.2,
                  fontWeight: isToday ? 700 : 400,
                  bgcolor: isToday ? "primary.main" : "transparent",
                  color: isToday ? "primary.contrastText" : "text.primary",
                }}
              >
                {day ?? ""}
                {hasDates && day ? (
                  // Every day keeps the dots' line, so the numbers stay in line.
                  <Box sx={{ display: "flex", gap: "3px", height: "var(--nx-cal-dot)", flexShrink: 0 }}>
                    {on?.slice(0, MAX_DOTS).map((e) => <Dot key={e.label} colour={e.colour} px="var(--nx-cal-dot)" />)}
                  </Box>
                ) : null}
              </Box>
            );
          })}
        </Box>
        {list.length || problems.length ? (
          <Box
            sx={{
              flexShrink: 0,
              display: "flex",
              flexDirection: "column",
              justifyContent: layout.side ? "center" : undefined,
              minWidth: 0,
              boxSizing: "border-box",
              overflow: "hidden",
              ...(layout.side ? { width: layout.sidePx, p: 1, borderLeft: 1 } : { mx: 1, py: 0.75, borderTop: 1 }),
              borderColor: "divider",
            }}
          >
            {layout.table && kinds ? (
              <DaysTable list={list} kinds={kinds} on={on} textScale={textScale} />
            ) : (
              list.map(([day, entries], i) => (
                <Box
                  key={day}
                  data-nx-calendar-line
                  // The line keeps names on a second row with their own day.
                  sx={{ display: "flex", flexDirection: under ? "column" : "row", alignItems: "flex-start", minWidth: 0, boxShadow: (t) => (i ? `inset 0 1px 0 ${t.palette.divider}` : "none"), "& .MuiTypography-root": { lineHeight: `${LINE_PX * Math.max(1, textScale)}px` } }}
                >
                  <Typography variant="body2" noWrap sx={{ flexShrink: 0, width: datePx, fontWeight: "fontWeightBold" }}>
                    {numberDay(day)}
                  </Typography>
                  <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1, minWidth: 0, maxWidth: "100%", px: "1px" }}>
                    {entries.map((e) => (
                      <Named key={e.label} colour={e.colour} label={e.label} />
                    ))}
                  </Box>
                </Box>
              ))
            )}
            {problems.map((s) => (
              <Box key={s.id} role="status" sx={{ display: "flex", gap: 0.75, color: "warning.main" }}>
                <WarningAmberRoundedIcon sx={{ fontSize: ICON_SIZE.title, flexShrink: 0 }} />
                <Typography variant="body2" sx={{ lineHeight: 1.3 }}>{s.problem}</Typography>
              </Box>
            ))}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}
