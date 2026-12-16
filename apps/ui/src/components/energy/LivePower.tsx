/**
 * Live power: the home as a glowing core. Power flows in from the grid and the sun; the ring around it is
 * cut into what uses it now, each with its own colour, named beside it. It turns and glows more the more is used.
 */
import { useCallback, useId, useState } from "react";
import { Box, Typography, useTheme } from "@mui/material";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import { api, type EnergyNow } from "../../api";
import { ICON_SIZE } from "../../lib/appearance/type";
import { DEVICE_COLOURS, deviceIconId, ELSE_COLOUR, SOURCE_COLOURS, wattsText } from "../../lib/energy";
import { ItemIcon } from "../../lib/icons/ItemIcon";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { panelContentRootSx, panelScrollSx } from "../DashboardTileBody";
import { PanelNotice } from "../PanelNotice";
import { NoMeters } from "./NoMeters";

const GRID = SOURCE_COLOURS.electricity;
const SUN = SOURCE_COLOURS.solar;
/** The pylon's wire ends. */
const ORANGE = "#f47230";

type Part = { id: string; name: string; icon: string | null; watts: number | null; colour: string };

/** The devices using most, each with the colour it has on this panel; the others are in Everything else. */
export function ringParts(now: EnergyNow): { parts: Part[]; total: number } {
  const most = DEVICE_COLOURS.length;
  const shown = new Set([...now.devices].sort((a, b) => (b.watts ?? -1) - (a.watts ?? -1)).slice(0, most).map((d) => d.id));
  const taken = new Set<string>();
  const parts: Part[] = now.devices
    .map((d, i) => ({ d, own: DEVICE_COLOURS[i % most] as string }))
    .filter((x) => shown.has(x.d.id))
    .map(({ d, own }) => {
      const colour = taken.has(own) ? DEVICE_COLOURS.find((c) => !taken.has(c))! : own;
      taken.add(colour);
      return { id: d.id, name: d.name, icon: d.icon && d.icon !== "auto" ? d.icon : deviceIconId(d.name), watts: d.watts, colour };
    });
  const named = parts.reduce((a, p) => a + (p.watts ?? 0), 0);
  // Readings come in at different moments: for a second devices can add up to more than the meter shows.
  const rest = Math.max(0, (now.home ?? named) - named);
  if (parts.length && now.home !== null) parts.push({ id: "else", name: "Everything else", icon: null, watts: rest, colour: ELSE_COLOUR });
  return { parts, total: now.home ?? named };
}

export function LivePower() {
  const [again, setAgain] = useState(0);
  const { data, error } = usePanelPoll(() => api.energyNow(), 5_000, [again]);
  useLiveChanges(["energy"], useCallback(() => setAgain((n) => n + 1), []));
  const rows = data ? data.devices.length : 0;
  useReportPanelItems({ ...ITEM_NEEDS.energyLive, count: 1, across: 1, extraPx: rows ? (Math.min(rows, DEVICE_COLOURS.length) + 1) * 44 : 0 });

  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!data.meter) return <NoMeters text="No electricity meter yet" button="Add meter" />;
  const { parts, total } = ringParts(data);
  const problem = data.gridWhy ? `Electricity: ${data.gridWhy}` : data.solarWhy ? `Solar: ${data.solarWhy}` : null;

  return (
    <Box
      sx={panelContentRootSx({
        containerType: "size",
        // Beside each other where the panel is wide; on a phone the names come under the picture.
        "& .en-live": { display: "flex", flexDirection: "column", gap: 1, flex: "1 0 auto", minHeight: "100%", p: 1 },
        "& .en-core": { flex: "1 1 auto", aspectRatio: "382 / 322", minHeight: 0, display: "flex" },
        "& .en-list": { flexShrink: 0 },
        "@container (min-width: 400px) and (min-aspect-ratio: 5/4)": {
          "& .en-live": { flexDirection: "row", alignItems: "stretch", flex: 1, minHeight: 0, height: "100%" },
          "& .en-core": { flex: "1 1 60%", aspectRatio: "auto", minWidth: 0 },
          "& .en-list": { flex: "0 1 auto", maxWidth: "42%", justifyContent: "safe center", ...panelScrollSx },
        },
        // A small panel is the picture alone, as large as it can be.
        "@container (max-width: 399px) and (max-height: 290px)": { "& .en-list": { display: "none" }, "& .en-live": { flex: 1, minHeight: 0 }, "& .en-core": { flex: "1 1 0", aspectRatio: "auto" } },
      })}
    >
      {problem ? <PanelNotice>{problem}</PanelNotice> : null}
      <Box className="en-live">
        <Box className="en-core">
          <Core now={data} parts={parts} total={total} />
        </Box>
        {parts.length ? (
          <Box className="en-list" role="list" sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
            {parts.map((p) => (
              <Box key={p.id} role="listitem" sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0, flexShrink: 0 }}>
                <Box sx={{ width: 5, alignSelf: "stretch", minHeight: 36, borderRadius: 0.4, bgcolor: p.colour, flexShrink: 0 }} />
                {p.icon ? <ItemIcon iconId={p.icon} kind="power" sx={{ fontSize: ICON_SIZE.picker, color: p.colour }} /> : <MoreHorizRoundedIcon aria-hidden sx={{ fontSize: ICON_SIZE.picker, color: p.colour }} />}
                <Box sx={{ minWidth: 0 }}>
                  <Typography component="div" noWrap sx={{ fontWeight: "fontWeightBold", lineHeight: 1.2, fontVariantNumeric: "tabular-nums" }}>
                    {p.watts === null ? "—" : wattsText(p.watts)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div" noWrap title={p.name}>
                    {p.name}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}

const CX = 226;
const CY = 161;
const TAU = 2 * Math.PI;
const at = (r: number, a: number) => `${(CX + r * Math.sin(a)).toFixed(2)} ${(CY - r * Math.cos(a)).toFixed(2)}`;
const arc = (r: number, a: number, b: number) =>
  // A whole ring cannot be one arc: its ends would meet.
  b - a > TAU - 0.01 ? `M${at(r, a)}A${r} ${r} 0 1 1 ${at(r, a + Math.PI)}A${r} ${r} 0 1 1 ${at(r, a)}` : `M${at(r, a)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(r, b)}`;

/** 0 (nothing) to 1 (a car, an oven and a shower at once), in steps so a small change does not make it jump. */
const level = (w: number) => Math.round(Math.min(1, Math.sqrt(Math.max(0, w) / 7400)) * 8) / 8;
/** How long a stretch of dashes takes: faster with more power. */
const seconds = (stretch: number, w: number) => `${(stretch / (12 + 90 * level(w))).toFixed(2)}s`;

function Core({ now, parts, total }: { now: EnergyNow; parts: Part[]; total: number }) {
  const id = useId().replace(/:/g, "");
  const { palette } = useTheme();
  const glow = palette.primary.main;
  const ink = palette.text.primary;
  const soft = palette.text.secondary;
  const size = 50 + level(total) * 38;
  const sunShare = now.solar && total > 0 ? Math.min(1, now.solar / total) : 0;

  const using = parts.filter((p) => (p.watts ?? 0) > 0);
  const ring = using.length ? using : [{ id: "all", colour: GRID, watts: total }];
  // Even the smallest stays wide enough to be seen.
  const shares = ring.map((p) => Math.max(0.045, total > 0 ? (p.watts ?? 0) / total : 1));
  const whole = shares.reduce((a, b) => a + b, 0);
  let from = 0;
  const arcs = ring.map((p, i) => {
    const to = from + (shares[i]! / whole) * TAU;
    const gap = ring.length > 1 ? 0.07 : 0;
    const d = arc(112, from + gap, Math.max(from + gap + 0.02, to - gap));
    from = to;
    return { ...p, d };
  });

  const sources = [
    ...(now.hasSolar ? [{ id: "sun", name: "Solar", watts: now.solar, colour: SUN, up: true, out: false }] : []),
    now.sent > 0
      ? { id: "grid", name: "To the grid", watts: now.sent as number | null, colour: GRID, up: !now.hasSolar, out: true }
      : { id: "grid", name: "Grid", watts: now.grid, colour: GRID, up: !now.hasSolar, out: false },
  ];
  const words = [...sources.map((s) => `${s.name} ${s.watts === null ? "no reading" : wattsText(s.watts)}`), `Home ${now.home === null ? "no reading" : wattsText(now.home)}`].join(", ");

  return (
    <Box
      component="svg"
      className="nx-anim"
      role="img"
      aria-label={words}
      viewBox="0 0 382 322"
      sx={{
        width: "100%",
        height: "100%",
        minHeight: 0,
        display: "block",
        fontFamily: "inherit",
        "& .en-turn": { animation: "en-turn linear infinite", transformOrigin: `${CX}px ${CY}px` },
        "& .en-flow": { animation: "en-flow linear infinite" },
        "& .en-dots": { animation: "en-dots linear infinite" },
        "& .en-breathe": { animation: "en-breathe 3s ease-in-out infinite alternate" },
        "@keyframes en-turn": { to: { transform: "rotate(360deg)" } },
        "@keyframes en-flow": { to: { strokeDashoffset: -60 } },
        "@keyframes en-dots": { to: { strokeDashoffset: -22 } },
        "@keyframes en-breathe": { from: { opacity: 0.35 }, to: { opacity: 1 } },
      }}
    >
      <defs>
        <radialGradient id={`${id}c`}>
          <stop stopColor="#ffffff" stopOpacity=".85" />
          <stop offset=".45" stopColor={glow} />
          <stop offset="1" stopColor={glow} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}s`}>
          <stop stopColor="#ffe9b0" />
          <stop offset=".5" stopColor={SUN} />
          <stop offset="1" stopColor={SUN} stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx={CX} cy={CY} r="152" fill="none" stroke={palette.divider} strokeDasharray="2 9" />
      <path
        className="en-turn"
        style={{ animationDuration: "90s" }}
        stroke={soft}
        strokeOpacity=".6"
        strokeWidth="1.5"
        d={Array.from({ length: 60 }, (_, i) => `M${at(136, (i * TAU) / 60)}L${at(i % 5 ? 140 : 145, (i * TAU) / 60)}`).join("")}
      />
      {arcs.map((a) => (
        <g key={a.id} fill="none" stroke={a.colour}>
          <path d={a.d} strokeWidth="26" strokeOpacity=".2" />
          <path d={a.d} strokeWidth="18" />
          <path className="en-flow" d={a.d} stroke="#ffffff" strokeOpacity=".65" strokeWidth="3" strokeLinecap="round" strokeDasharray="10 50" style={{ animationDuration: seconds(60, a.watts ?? 0) }} />
        </g>
      ))}

      <circle cx={CX} cy={CY} r="88" fill={palette.background.paper} fillOpacity=".55" />
      <g className="en-turn" style={{ animationDuration: `${(16 - 11 * level(total)).toFixed(1)}s` }}>
        <circle cx={CX + 14} cy={CY} r={size} fill={`url(#${id}c)`} opacity=".85" />
        <circle cx={CX - 16} cy={CY + 8} r={size * 0.85} fill={`url(#${id}${sunShare ? "s" : "c"})`} opacity={sunShare ? 0.35 + sunShare * 0.6 : 0.6} />
        <circle cx={CX - 4} cy={CY - 18} r={size * 0.7} fill={`url(#${id}c)`} opacity=".5" />
      </g>
      <circle className="en-breathe" cx={CX} cy={CY} r="90" fill="none" stroke={glow} />
      <rect x={CX - 66} y={CY - 23} width="132" height="46" rx="23" fill={palette.background.paper} fillOpacity=".94" />
      <text x={CX} y={CY + 8.5} textAnchor="middle" fontSize="24" fontWeight="700" fill={ink}>
        {now.home === null ? "—" : wattsText(now.home)}
      </text>

      {sources.map((s) => {
        const y = s.up ? 4 : 214;
        const flow = s.up ? `M66 ${y + 46}Q108 ${y + 58} ${CX - 96} ${CY - 60}` : `M66 ${y + 22}Q108 ${y + 12} ${CX - 96} ${CY + 60}`;
        return (
          <g key={s.id}>
            {s.id === "sun" ? <Sun x={36} y={y + 34} /> : <Pylon x={36} y={y} colour={soft} />}
            <text x="36" y={y + 86} textAnchor="middle" fontSize="15" fontWeight="700" fill={ink}>
              {s.watts === null ? "—" : wattsText(s.watts)}
            </text>
            <text x="36" y={y + 102} textAnchor="middle" fontSize="12" fill={soft}>
              {s.name}
            </text>
            <path d={flow} fill="none" stroke={s.colour} strokeOpacity=".22" strokeWidth="8" strokeLinecap="round" />
            {(s.watts ?? 0) > 0 ? (
              <path
                className="en-dots"
                d={flow}
                fill="none"
                stroke={s.colour}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray="0.1 21.9"
                style={{ animationDuration: seconds(22, s.watts ?? 0), animationDirection: s.out ? "reverse" : undefined }}
              />
            ) : null}
          </g>
        );
      })}
    </Box>
  );
}

/** A tall electricity pylon; where the wires hang it is orange. */
function Pylon({ x, y, colour }: { x: number; y: number; colour: string }) {
  return (
    <g transform={`translate(${x - 30} ${y - 1}) scale(.5)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path stroke={colour} strokeWidth="4.5" d="M42 136 60 2 78 136M47 98 75 120M73 98 45 120M51 70 72 98M69 70 48 98M54 44 69 70M66 44 51 70" />
      <path stroke={ORANGE} strokeWidth="5" d="M34 24H86M40 44H80M34 24 60 12 86 24" />
      <path stroke={ORANGE} strokeWidth="7" d="M34 25v7M86 25v7M41 45v7M79 45v7" />
    </g>
  );
}

function Sun({ x, y }: { x: number; y: number }) {
  return (
    <g stroke={SUN} strokeWidth="3.5" strokeLinecap="round">
      <circle cx={x} cy={y} r="11" fill={SUN} stroke="none" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const p = (r: number) => `${(x + r * Math.sin(a)).toFixed(1)} ${(y - r * Math.cos(a)).toFixed(1)}`;
        return <path key={i} d={`M${p(17)}L${p(23)}`} />;
      })}
    </g>
  );
}
