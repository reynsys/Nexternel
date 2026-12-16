/**
 * Live power: the home as a glowing core. Everything that comes in has its own place around it (solar top left,
 * grid bottom left, battery top right, gas bottom right, the others between them) and a line of one shape
 * (Rey 16/12: the Corners layout). The ring is cut into what uses the power now, each with its own colour, named
 * beside it. It turns and glows more the more is used.
 */
import { useCallback, useId, useState } from "react";
import { Box, Typography, useTheme } from "@mui/material";
import MoreHorizRoundedIcon from "@mui/icons-material/MoreHorizRounded";
import { api, type EnergyNow } from "../../api";
import { ICON_SIZE } from "../../lib/appearance/type";
import { DEVICE_COLOURS, deviceIconId, restLook, SOURCE_COLOURS, usedText, wattsText } from "../../lib/energy";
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

/**
 * The devices using most, each with the colour it has on this panel; the others are in Everything else.
 * Without devices that is the whole home, in the main colour.
 */
export function ringParts(now: EnergyNow, main: string): { parts: Part[]; total: number } {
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
  const named = parts.reduce((a, p) => a + (p.watts ?? 0), 0);
  // Readings come in at different moments: for a second devices can add up to more than the meter shows.
  if (now.home !== null) parts.push({ id: "else", ...restLook(now.rest, parts.length > 0, main), watts: Math.max(0, now.home - named) });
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
  return <LivePowerPicture data={data} />;
}

/** The picture itself (also in Settings → Energy, where its devices are chosen). */
export function LivePowerPicture({ data }: { data: EnergyNow }) {
  const { palette } = useTheme();
  const { parts, total } = ringParts(data, palette.primary.main);
  const said: [string, string | null][] = [["Electricity", data.gridWhy], ["Solar", data.solarWhy], ["Battery", data.battery?.why ?? null], ...data.today.map((t): [string, string | null] => [t.name, t.why])];
  const problem = said.flatMap(([name, why]) => (why ? [`${name}: ${why}`] : []))[0] ?? null;

  return (
    <Box
      sx={panelContentRootSx({
        containerType: "size",
        // Beside each other where the panel is wide; on a phone the names come under the picture.
        "& .en-live": { display: "flex", flexDirection: "column", gap: 1, flex: "1 0 auto", minHeight: "100%", p: 1 },
        "& .en-core": { flex: "1 1 auto", aspectRatio: "558 / 430", minHeight: 0, display: "flex" },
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

const CX = 265;
const CY = 222;
/** The middle of what stands on the left and on the right. */
const LEFT = 54;
const RIGHT = 476;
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

  const places = placesOf(now);
  const words = [...places.map((p) => `${p.name} ${p.value}`), `Home ${now.home === null ? "no reading" : wattsText(now.home)}`].join(", ");
  // Room only for what is there.
  const top = places.some((p) => p.at.endsWith("top")) ? 0 : 84;
  const width = places.some((p) => p.at.startsWith("right")) ? 558 : 422;

  return (
    <Box
      component="svg"
      className="nx-anim"
      role="img"
      aria-label={words}
      viewBox={`-14 ${top} ${width} ${456 - top}`}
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
        "@keyframes en-dots": { to: { strokeDashoffset: -26 } },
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

      {places.map((p) => {
        const x = p.at.startsWith("left") ? LEFT : RIGHT;
        const line = LINES[p.at];
        const base = p.at.endsWith("top") ? 100 : p.at.endsWith("middle") ? 270 : 424;
        return (
          <g key={p.id}>
            {p.id === "sun" ? <Sun x={x} y={46} /> : p.id === "grid" ? <Pylon x={x} y={402} colour={soft} /> : <Mark paths={MARKS[p.mark]} x={x} y={p.at.endsWith("top") ? 44 : p.at.endsWith("middle") ? 218 : 370} colour={p.colour} />}
            <text x={x} y={base} textAnchor="middle" fontSize="23" fontWeight="700" fill={ink}>
              {p.value}
            </text>
            <text x={x} y={base + 22} textAnchor="middle" fontSize="18.5" fill={soft}>
              {p.name.length > 15 ? `${p.name.slice(0, 14)}…` : p.name}
            </text>
            <path d={line} fill="none" stroke={p.colour} strokeOpacity=".25" strokeWidth="10" strokeLinecap="round" />
            {p.speed ? (
              <path
                className="en-dots"
                d={line}
                fill="none"
                stroke={p.colour}
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray="0.1 25.9"
                style={{ animationDuration: p.speed, animationDirection: p.out ? "reverse" : undefined }}
              />
            ) : null}
          </g>
        );
      })}
    </Box>
  );
}

type At = "left top" | "left middle" | "left bottom" | "right top" | "right middle" | "right bottom";
/** From each place into the ring, so the dots run to the home. */
const LINES: Record<At, string> = {
  "left top": "M98 46H215Q235 46 235 66V94",
  "right top": "M432 46H315Q295 46 295 66V94",
  "left bottom": "M86 398H215Q235 398 235 378V350",
  "right bottom": "M440 398H315Q295 398 295 378V350",
  "left middle": "M86 222H132",
  "right middle": "M444 222H398",
};

type Place = { id: string; at: At; mark: keyof typeof MARKS; name: string; value: string; colour: string; /** Seconds per dot; null: nothing flows. */ speed: string | null; out: boolean };

function placesOf(now: EnergyNow): Place[] {
  const said = (w: number | null) => (w === null ? "—" : wattsText(Math.abs(w)));
  const speed = (w: number | null) => (w ? seconds(26, Math.abs(w)) : null);
  const out: Place[] = [];
  if (now.hasSolar) out.push({ id: "sun", at: "left top", mark: "other", name: "Solar", value: said(now.solar), colour: SUN, speed: speed(now.solar), out: false });
  const sends = now.sent > 0;
  out.push({ id: "grid", at: "left bottom", mark: "other", name: sends ? "To the grid" : "Grid", value: said(sends ? now.sent : now.grid), colour: GRID, speed: speed(sends ? now.sent : now.grid), out: sends });
  if (now.battery) {
    const { watts, charge } = now.battery;
    const what = !watts ? "Battery" : watts > 0 ? "Emptying" : "Filling";
    out.push({ id: "battery", at: "right top", mark: "battery", name: charge === null ? what : `${what} · ${Math.round(charge)}%`, value: said(watts), colour: SOURCE_COLOURS.battery, speed: speed(watts), out: (watts ?? 0) < 0 });
  }
  // Gas and water have their own places; the others take what is free.
  const own: Partial<Record<string, At>> = { gas: "right bottom", water: "right middle" };
  const all = [...now.today].sort((a, b) => Number(Boolean(own[b.kind])) - Number(Boolean(own[a.kind])));
  for (const t of all) {
    const free = (Object.keys(LINES) as At[]).filter((p) => !out.some((o) => o.at === p) && !all.some((o) => o !== t && own[o.kind] === p));
    const at = own[t.kind] ?? (["right bottom", "right middle", "left middle", "right top", "left top"] as At[]).find((p) => free.includes(p));
    if (!at) continue;
    out.push({ id: t.id, at, mark: t.kind === "gas" || t.kind === "water" || t.kind === "heating" ? t.kind : "other", name: t.kind === "heating" ? "Heating today" : t.name.length > 9 ? t.name : `${t.name} today`, value: usedText(t.used, t.unit), colour: SOURCE_COLOURS[t.kind], speed: t.recent ? "1.2s" : null, out: false });
  }
  return out;
}

/** Drawn at 24 × 24. */
const MARKS = {
  battery: ["M15.67 4H14V3c0-.55-.45-1-1-1h-2c-.55 0-1 .45-1 1v1H8.33C7.6 4 7 4.6 7 5.33v15.33C7 21.4 7.6 22 8.34 22h7.32c.74 0 1.34-.6 1.34-1.33V5.33C17 4.6 16.4 4 15.67 4m-1.06 9.24-2.67 5c-.24.45-.94.28-.94-.24v-3.5H9.83c-.38 0-.62-.4-.44-.74l2.67-5c.24-.45.94-.28.94.24v3.5h1.17c.37 0 .62.4.44.74"],
  gas: ["m12 12.9-2.03 2c-.46.46-.82 1.03-.93 1.67C8.74 18.41 10.18 20 12 20s3.26-1.59 2.96-3.42c-.11-.64-.46-1.22-.93-1.67z", "M15.56 6.55C14.38 8.02 12 7.19 12 5.3V3.77c0-.8-.89-1.28-1.55-.84C8.12 4.49 4 7.97 4 13c0 2.92 1.56 5.47 3.89 6.86-.71-1.02-1.06-2.31-.81-3.68.19-1.04.75-1.98 1.51-2.72l2.71-2.67c.39-.38 1.01-.38 1.4 0l2.73 2.69c.74.73 1.3 1.65 1.48 2.68.25 1.36-.07 2.64-.77 3.66 1.89-1.15 3.29-3.06 3.71-5.3.61-3.27-.81-6.37-3.22-8.1-.33-.25-.8-.2-1.07.13"],
  water: ["M12.66 2.58c-.38-.33-.95-.33-1.33 0C6.45 6.88 4 10.62 4 13.8c0 4.98 3.8 8.2 8 8.2s8-3.22 8-8.2c0-3.18-2.45-6.92-7.34-11.22M7.83 14c.37 0 .67.26.74.62.41 2.22 2.28 2.98 3.64 2.87.43-.02.79.32.79.75 0 .4-.32.73-.72.75-2.13.13-4.62-1.09-5.19-4.12-.08-.45.28-.87.74-.87"],
  heating: ["M17.09 4.56c-.7-1.03-1.5-1.99-2.4-2.85-.35-.34-.94-.02-.84.46.19.94.39 2.18.39 3.29 0 2.06-1.35 3.73-3.41 3.73-1.54 0-2.8-.93-3.35-2.26-.1-.2-.14-.32-.2-.54-.11-.42-.66-.55-.9-.18-.18.27-.35.54-.51.83C4.68 9.08 4 11.46 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8c0-3.49-1.08-6.73-2.91-9.44M11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.47-.3 2.98-.93 4.03-1.92.28-.26.74-.14.82.23.23 1.02.35 2.08.35 3.15.01 2.65-2.14 4.8-4.79 4.8"],
  other: ["M10.67 21c-.35 0-.62-.31-.57-.66L11 14H7.5c-.88 0-.33-.75-.31-.78 1.26-2.23 3.15-5.53 5.65-9.93.1-.18.3-.29.5-.29.35 0 .62.31.57.66l-.9 6.34h3.51c.4 0 .62.19.4.66-3.29 5.74-5.2 9.09-5.75 10.05-.1.18-.29.29-.5.29"],
};

function Mark({ paths, x, y, colour }: { paths: string[]; x: number; y: number; colour: string }) {
  return (
    <g transform={`translate(${x - 32} ${y - 32}) scale(2.67)`} fill={colour}>
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

/** A tall electricity pylon, standing on `y`; where the wires hang it is orange. */
function Pylon({ x, y, colour }: { x: number; y: number; colour: string }) {
  return (
    <g transform={`translate(${x - 39} ${y - 89}) scale(.65)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path stroke={colour} strokeWidth="4.5" d="M42 136 60 2 78 136M47 98 75 120M73 98 45 120M51 70 72 98M69 70 48 98M54 44 69 70M66 44 51 70" />
      <path stroke={ORANGE} strokeWidth="5" d="M34 24H86M40 44H80M34 24 60 12 86 24" />
      <path stroke={ORANGE} strokeWidth="7" d="M34 25v7M86 25v7M41 45v7M79 45v7" />
    </g>
  );
}

function Sun({ x, y }: { x: number; y: number }) {
  return (
    <g stroke={SUN} strokeWidth="4.5" strokeLinecap="round">
      <circle cx={x} cy={y} r="15" fill={SUN} stroke="none" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const p = (r: number) => `${(x + r * Math.sin(a)).toFixed(1)} ${(y - r * Math.cos(a)).toFixed(1)}`;
        return <path key={i} d={`M${p(23)}L${p(31)}`} />;
      })}
    </g>
  );
}
