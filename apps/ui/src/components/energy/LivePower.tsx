/**
 * Live power: each thing that comes into the home in a circle of its own (EnergyDial.tsx), the first two in a
 * triangle, the others small under them. Under a triangle: the device that measures it, and today beside the day
 * before. The devices that use power stand at the bottom.
 */
import { useCallback, useState } from "react";
import { Box, Paper, Typography } from "@mui/material";
import { hourMinute } from "@nexternel/domain";
import { api, type EnergyNow } from "../../api";
import { ICON_SIZE } from "../../lib/appearance/type";
import { DEVICE_COLOURS, deviceIconId, restLook, usedText, wattsText } from "../../lib/energy";
import { BIG_DIALS, dialsOf, type Dial } from "../../lib/energy-dial";
import { ItemIcon } from "../../lib/icons/ItemIcon";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { panelContentRootSx, panelScrollSx } from "../DashboardTileBody";
import { PanelNotice } from "../PanelNotice";
import { BigDial, Cells, SmallDial, usePaint } from "./EnergyDial";
import { NoMeters } from "./NoMeters";

type Part = { id: string; name: string; icon: string; watts: number | null; colour: string };

/** The devices using most, each with the colour it has on this panel, then Everything else. None chosen: nothing. */
export function deviceParts(now: EnergyNow): Part[] {
  if (!now.devices.length) return [];
  const most = DEVICE_COLOURS.length;
  const shown = new Set([...now.devices].sort((a, b) => (b.watts ?? -1) - (a.watts ?? -1)).slice(0, most).map((d) => d.id));
  const taken = new Set(now.devices.flatMap((d) => (shown.has(d.id) && d.colour ? [d.colour] : [])));
  const parts: Part[] = now.devices
    .map((d, i) => ({ d, own: DEVICE_COLOURS[i % most] as string }))
    .filter((x) => shown.has(x.d.id))
    .map(({ d, own }) => {
      const colour = d.colour ?? (taken.has(own) ? (DEVICE_COLOURS.find((c) => !taken.has(c)) ?? own) : own);
      taken.add(colour);
      return { id: d.id, name: d.name, icon: d.icon ?? deviceIconId(d.name), watts: d.watts, colour };
    });
  // Without an electricity meter nobody knows what everything else is.
  if (!now.meter) return parts;
  // Readings come in at different moments: for a second devices can add up to more than the meter shows.
  const named = parts.reduce((a, p) => a + (p.watts ?? 0), 0);
  parts.push({ id: "else", ...restLook(now.rest), watts: now.home === null ? null : Math.max(0, now.home - named) });
  return parts;
}

export function LivePower() {
  const [again, setAgain] = useState(0);
  const { data, error } = usePanelPoll(() => api.energyNow(), 5_000, [again]);
  useLiveChanges(["energy"], useCallback(() => setAgain((n) => n + 1), []));
  const tiles = data?.devices.length ? Math.min(data.devices.length, DEVICE_COLOURS.length) + 1 : 0;
  const dials = data ? dialsOf(data).length : 1;
  useReportPanelItems({ ...ITEM_NEEDS.energyLive, count: Math.max(1, Math.min(dials, BIG_DIALS)), across: 1, extraPx: Math.max(0, dials - BIG_DIALS) * 92 + Math.ceil(tiles / 2) * 64 });

  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!dials) return <NoMeters text="No meters yet" button="Add meter" />;
  return <LivePowerPicture data={data} />;
}

/** The picture itself (also in Settings → Energy, where its devices are chosen). */
export function LivePowerPicture({ data }: { data: EnergyNow }) {
  const parts = deviceParts(data);
  const dials = dialsOf(data);
  const [big, small] = [dials.slice(0, BIG_DIALS), dials.slice(BIG_DIALS)];
  const said: [string, string | null][] = [["Electricity", data.gridWhy], ["Solar", data.solarWhy], ["Battery", data.battery?.why ?? null], ...data.today.filter((t) => t.kind !== "electricity" && t.kind !== "solar").map((t): [string, string | null] => [t.name, t.why])];
  const problem = said.flatMap(([name, why]) => (why ? [`${name}: ${why}`] : []))[0] ?? null;
  const total = Math.max(data.home ?? 0, parts.reduce((a, p) => a + (p.watts ?? 0), 0));
  /** With solar or a battery, what the home uses is none of the circles. */
  const home = (data.hasSolar || data.battery) && data.home !== null ? wattsText(data.home) : null;

  return (
    <Box
      sx={panelContentRootSx({
        containerType: "size",
        "& .en-live": { display: "flex", flexDirection: "column", gap: 1, flex: "1 0 auto", p: 1 },
        "& .en-big": { position: "relative", display: "flex", flexDirection: "column", gap: 1.5 },
        "& .en-source": { flex: "0 0 auto", minWidth: 0, display: "flex", flexDirection: "column", gap: 0.5 },
        "& .en-dial": { aspectRatio: "326 / 306", minHeight: 0 },
        "& .en-between": { display: home ? "block" : "none", textAlign: "center" },
        "& .en-small": { flexShrink: 0, display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" },
        "& .en-list": { flexShrink: 0, display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit, minmax(108px, 1fr))" },
        // Side by side, as large as the panel allows.
        "@container (min-width: 400px)": {
          // Never smaller than can be read: with many sources and devices the panel scrolls.
          "& .en-big": { flex: "1 0 min(270px, 100cqh - 16px)", minHeight: 0, flexDirection: "row", gap: 1 },
          "& .en-source": { flex: "1 1 0", minHeight: 0 },
          "& .en-dial": { flex: "1 1 0", aspectRatio: "auto" },
          "& .en-between": { display: "block", position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)", pointerEvents: "none" },
        },
        "@container (min-width: 400px) and (max-height: 260px)": { "& .en-under": { display: "none" } },
        "@container (max-width: 520px)": { "& .en-time": { display: "none" } },
        "@container (max-width: 399px)": { "& .en-small > *": { justifyContent: "flex-start", pl: "14%" } },
        // A low panel has its room beside the picture.
        "@container (min-width: 560px) and (max-height: 330px)": {
          "& .en-live": { flex: "1 1 0", minHeight: 0, flexDirection: "row", alignItems: "stretch" },
          "& .en-big": { flex: "3 1 0", minWidth: 0 },
          "& .en-small, & .en-list": { flex: "1 1 0", gridTemplateColumns: "minmax(0, 1fr)", alignContent: "safe center", minWidth: 0, ...panelScrollSx },
        },
        // A small panel is the circles alone, as large as they can be.
        "@container (max-width: 399px) and (max-height: 290px)": {
          "& .en-list, & .en-small, & .en-under, & .en-between": { display: "none" },
          "& .en-live, & .en-big, & .en-source, & .en-dial": { flex: "1 1 0", minHeight: 0, aspectRatio: "auto" },
          "& .en-big": { flexDirection: "row", gap: 0.5 },
        },
      })}
    >
      {problem ? <PanelNotice>{problem}</PanelNotice> : null}
      <Box className="en-live">
        <Box className="en-big">
          {big.length > 1 || home ? <Between home={home} hour={data.hour} /> : null}
          {big.map((d) => (
            <Box key={d.id} className="en-source">
              <Box className="en-dial">
                <BigDial dial={d} hour={data.hour} />
              </Box>
              <Under dial={d} hour={data.hour} />
            </Box>
          ))}
        </Box>
        {small.length ? (
          <Box className="en-small" role="list">
            {small.map((d) => (
              <Box key={d.id} role="listitem" sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, justifyContent: "center" }}>
                <Box sx={{ width: 84, height: 84, flexShrink: 0 }}>
                  <SmallDial dial={d} hour={data.hour} />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="div" noWrap sx={{ fontWeight: "fontWeightBold", lineHeight: 1.2, fontVariantNumeric: "tabular-nums" }}>
                    {d.value}
                  </Typography>
                  <Typography variant="body2" component="div" noWrap title={d.name}>
                    {d.name}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div" noWrap>
                    {d.under.join(d.kind === "battery" ? " · " : " ")}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Box>
        ) : null}
        {parts.length ? (
          <Box className="en-list" role="list">
            {parts.map((p) => (
              <Paper key={p.id} variant="inset" role="listitem" sx={{ display: "flex", alignItems: "center", gap: 0.75, minWidth: 0, px: 0.75, py: 0.75 }}>
                <ItemIcon iconId={p.icon} kind="power" sx={{ fontSize: ICON_SIZE.picker, color: p.colour }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography component="div" noWrap sx={{ fontWeight: "fontWeightBold", lineHeight: 1.2, fontVariantNumeric: "tabular-nums" }}>
                    {p.watts === null ? "—" : wattsText(p.watts)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div" title={p.name} sx={{ lineHeight: 1.25, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>
                    {p.name}
                  </Typography>
                  <Box aria-hidden sx={{ height: 4, borderRadius: 0.4, bgcolor: "divider", overflow: "hidden", mt: 0.25 }}>
                    <Box sx={{ height: "100%", width: `${total > 0 ? ((p.watts ?? 0) / total) * 100 : 0}%`, bgcolor: p.colour, transition: "width .5s" }} />
                  </Box>
                </Box>
              </Paper>
            ))}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

const hourText = (hour: number) => hourMinute(Math.floor(hour), Math.round((hour % 1) * 60));

/** Between two triangles: what the home uses, or the time the small triangles stand at. */
function Between({ home, hour }: { home: string | null; hour: number }) {
  const c = usePaint("#888888");
  return (
    <Box className={`en-between${home ? "" : " en-time"}`}>
      <svg width="132" height="13" viewBox="0 0 132 13" fill="none" aria-hidden style={{ display: "block", margin: "0 auto" }}>
        <path d="M12 2H56M76 2H120" stroke={c.dim} strokeWidth="1.2" />
        <path d="M12 2 2 12M120 2l10 10" stroke={c.bar} strokeWidth="2.4" />
        <path d="M59 1h14l-7 10z" fill={c.ink} />
      </svg>
      {home ? (
        <Typography variant="caption" component="div" sx={{ lineHeight: 1.2 }}>
          Home
        </Typography>
      ) : null}
      <Typography component="div" noWrap sx={{ fontWeight: "fontWeightBold", lineHeight: 1.2, fontVariantNumeric: "tabular-nums" }}>
        {home ?? hourText(hour)}
      </Typography>
    </Box>
  );
}

/** Under a triangle: what measures it, and today beside the day before up to this moment. */
function Under({ dial, hour }: { dial: Dial; hour: number }) {
  const c = usePaint(dial.colour);
  const both = dial.compare;
  const most = both ? Math.max(both.today, both.before) : 0;
  const rail = <Box aria-hidden sx={{ flex: 1, minWidth: 12, height: "1px", bgcolor: c.dim }} />;
  const row = (name: string, n: number) => (
    <>
      <Typography variant="caption" noWrap>
        {name}
      </Typography>
      <Cells share={most ? n / most : 0} colour={dial.colour} />
      <Typography variant="caption" noWrap sx={{ fontWeight: "fontWeightBold", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
        {usedText(n, both!.unit)}
      </Typography>
    </>
  );
  return (
    <Box className="en-under" sx={{ flexShrink: 0, width: "100%", maxWidth: 340, mx: "auto", px: 0.5 }}>
      {dial.device ? (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
          {rail}
          <Typography variant="caption" color="text.secondary" noWrap title={dial.device}>
            {dial.device}
          </Typography>
          {rail}
        </Box>
      ) : null}
      {both ? (
        <Box sx={{ display: "grid", gridTemplateColumns: "auto minmax(30px, 1fr) auto", columnGap: 1, rowGap: 0.25, alignItems: "center" }}>
          {row("Today", both.today)}
          {row(`Yesterday by ${hourText(hour)}`, both.before)}
        </Box>
      ) : null}
    </Box>
  );
}
