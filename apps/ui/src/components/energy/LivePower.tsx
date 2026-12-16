/**
 * Live power: the home as a glowing core. The ring shows where today's energy came from, each source in its own
 * colour; the dots outside and the glow inside have the same colours, and they move faster the more is used now.
 * Every source has its own place around it (solar top left, grid bottom left, battery top right, gas bottom right,
 * the others between them) and a line of one shape (Rey 16/12: the Corners layout; the ring by source).
 * The devices stand under the picture.
 */
import { useCallback, useId, useState } from "react";
import { Box, Paper, Typography, useTheme } from "@mui/material";
import { api, type EnergyNow } from "../../api";
import { ICON_SIZE } from "../../lib/appearance/type";
import { DEVICE_COLOURS, deviceIconId, energyToday, restLook, SOURCE_COLOURS, usedText, wattsText } from "../../lib/energy";
import { ItemIcon } from "../../lib/icons/ItemIcon";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { panelContentRootSx, panelScrollSx } from "../DashboardTileBody";
import { PanelNotice } from "../PanelNotice";
import { NoMeters } from "./NoMeters";

/** The pylon's wire ends. */
const ORANGE = "#f47230";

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
  useReportPanelItems({ ...ITEM_NEEDS.energyLive, count: 1, across: 1, extraPx: Math.ceil(tiles / 2) * 64 });

  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!data.meter) return <NoMeters text="No electricity meter yet" button="Add meter" />;
  return <LivePowerPicture data={data} />;
}

/** The picture itself (also in Settings → Energy, where its devices are chosen). */
export function LivePowerPicture({ data }: { data: EnergyNow }) {
  const parts = deviceParts(data);
  const said: [string, string | null][] = [["Electricity", data.gridWhy], ["Solar", data.solarWhy], ["Battery", data.battery?.why ?? null], ...placedToday(data).map((t): [string, string | null] => [t.name, t.why])];
  const problem = said.flatMap(([name, why]) => (why ? [`${name}: ${why}`] : []))[0] ?? null;
  const total = Math.max(data.home ?? 0, parts.reduce((a, p) => a + (p.watts ?? 0), 0));

  return (
    <Box
      sx={panelContentRootSx({
        containerType: "size",
        "& .en-live": { display: "flex", flexDirection: "column", gap: 1, flex: "1 0 auto", p: 1 },
        "& .en-core": { flex: "1 1 auto", aspectRatio: "656 / 460", minHeight: 0, display: "flex" },
        "& .en-list": { flexShrink: 0, display: "grid", gap: 1, gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" },
        "@container (min-width: 400px)": {
          "& .en-live": { flex: "1 1 0", minHeight: 0 },
          "& .en-core": { aspectRatio: "auto" },
        },
        // A low panel has its room beside the picture.
        "@container (min-width: 400px) and (min-aspect-ratio: 5/4) and (max-height: 380px)": {
          "& .en-live": { flexDirection: "row", alignItems: "stretch" },
          "& .en-core": { flex: "1 1 68%", minWidth: 0 },
          "& .en-list": { flex: "1 1 32%", alignContent: "safe center", minWidth: 0, ...panelScrollSx },
        },
        // A small panel is the picture alone, as large as it can be.
        "@container (max-width: 399px) and (max-height: 290px)": { "& .en-list": { display: "none" }, "& .en-live": { flex: "1 1 0", minHeight: 0 }, "& .en-core": { flex: "1 1 0", aspectRatio: "auto" } },
        // Words stay readable where the picture is small.
        "@container (max-width: 399px)": { "& .en-big, & .en-name, & .en-mid": { transform: "scale(1.25)", transformBox: "fill-box", transformOrigin: "center" }, "& .en-name": { transform: "scale(1.12)" }, "& .en-more": { display: "none" } },
      })}
    >
      {problem ? <PanelNotice>{problem}</PanelNotice> : null}
      <Box className="en-live">
        <Box className="en-core">
          <Core now={data} />
        </Box>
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

const CX = 320;
const CY = 190;
/** The middle of what stands on the left and on the right. */
const LEFT = 66;
const RIGHT = 574;
const RING = 128;
const ORBIT = 160;
const TAU = 2 * Math.PI;
const at = (r: number, a: number) => `${(CX + r * Math.sin(a)).toFixed(2)} ${(CY - r * Math.cos(a)).toFixed(2)}`;
const arc = (r: number, a: number, b: number) =>
  // A whole ring cannot be one arc: its ends would meet.
  b - a > TAU - 0.01 ? `M${at(r, a)}A${r} ${r} 0 1 1 ${at(r, a + Math.PI)}A${r} ${r} 0 1 1 ${at(r, a)}` : `M${at(r, a)}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(r, b)}`;

/** 0 (nothing) to 1 (a car, an oven and a shower at once), in steps so a small change does not make it jump. */
const level = (w: number) => Math.round(Math.min(1, Math.sqrt(Math.max(0, w) / 7400)) * 8) / 8;
/** How long a stretch of dashes takes: faster with more power. */
const seconds = (stretch: number, w: number) => `${(stretch / (12 + 90 * level(w))).toFixed(2)}s`;

function Core({ now }: { now: EnergyNow }) {
  const id = useId().replace(/:/g, "");
  const { palette } = useTheme();
  const ink = palette.text.primary;
  const soft = palette.text.secondary;
  const dash = palette.mode === "dark" ? 0.8 : 0.9;
  const { parts, total } = energyToday(now);

  // Nothing used yet today (just after midnight): the ring is whole, in the colour of electricity.
  const cut = total > 0 ? parts : [{ id: "all", kind: "electricity" as const, used: 1 }];
  // Even the smallest stays wide enough to be seen.
  const shares = cut.map((p) => Math.max(0.03, p.used / (total || 1)));
  const whole = shares.reduce((a, b) => a + b, 0);
  let from = 0;
  const arcs = cut.map((p, i) => {
    const share = shares[i]! / whole;
    const to = from + share * TAU;
    const gap = cut.length > 1 ? 0.035 : 0;
    const middle = (from + to) / 2;
    // The glow of one source alone sits in the middle.
    const away = cut.length > 1 ? 34 : 0;
    const out = {
      id: p.id,
      colour: SOURCE_COLOURS[p.kind],
      d: arc(RING, from + gap, to - gap),
      orbit: arc(ORBIT, from + gap, to - gap),
      glow: { x: CX + away * Math.sin(middle), y: CY - away * Math.cos(middle), r: 46 + 48 * share },
    };
    from = to;
    return out;
  });

  const using = now.home ?? 0;
  const places = placesOf(now);
  // With something between solar and grid on the left, the bottom row makes room.
  const low = places.some((p) => p.at === "left middle") ? 30 : 0;
  // Room only for what is there; the ring stays in the middle.
  const top = places.some((p) => p.at.endsWith("top")) ? -24 : 20;
  const words = [`Electricity now ${now.home === null ? "no reading" : wattsText(now.home)}`, `${usedText(total, "kWh")} today`, ...places.map((p) => `${p.name} ${p.value}`)].join(", ");

  return (
    <Box
      component="svg"
      className="nx-anim"
      role="img"
      aria-label={words}
      viewBox={`-8 ${top} 656 ${452 + low - top}`}
      sx={{
        width: "100%",
        height: "100%",
        minHeight: 0,
        display: "block",
        fontFamily: "inherit",
        "& .en-flow": { animation: "en-flow linear infinite" },
        "& .en-orbit": { animation: "en-orbit linear infinite" },
        "& .en-dots": { animation: "en-dots linear infinite" },
        "& .en-breathe": { animation: "en-breathe 3s ease-in-out infinite alternate" },
        "@keyframes en-flow": { to: { strokeDashoffset: -60 } },
        "@keyframes en-orbit": { to: { strokeDashoffset: -80 } },
        "@keyframes en-dots": { to: { strokeDashoffset: -26 } },
        "@keyframes en-breathe": { from: { opacity: 0.7 }, to: { opacity: 1 } },
      }}
    >
      <defs>
        {arcs.map((a, i) => (
          <radialGradient key={a.id} id={`${id}g${i}`}>
            <stop stopColor="#ffffff" stopOpacity=".7" />
            <stop offset=".4" stopColor={a.colour} />
            <stop offset="1" stopColor={a.colour} stopOpacity="0" />
          </radialGradient>
        ))}
      </defs>

      {arcs.map((a) => (
        <g key={a.id} fill="none" stroke={a.colour} strokeLinecap="round">
          <path className="en-orbit" d={a.orbit} strokeWidth="4.5" strokeDasharray="0.1 15.9" style={{ animationDuration: seconds(240, using) }} />
          <path className="en-orbit" d={a.orbit} strokeWidth="8" strokeDasharray="0.1 79.9" style={{ animationDuration: seconds(240, using) }} />
        </g>
      ))}
      {arcs.map((a) => (
        <g key={a.id} fill="none" stroke={a.colour}>
          <path d={a.d} strokeWidth="32" strokeOpacity=".2" />
          <path d={a.d} strokeWidth="22" />
          <path className="en-flow" d={a.d} stroke="#ffffff" strokeOpacity={dash} strokeWidth="4" strokeLinecap="round" strokeDasharray="12 48" style={{ animationDuration: seconds(60, using) }} />
        </g>
      ))}

      <circle cx={CX} cy={CY} r="104" fill={palette.background.paper} fillOpacity=".6" />
      <g className="en-breathe">
        {arcs.map((a, i) => (
          <circle key={a.id} cx={a.glow.x} cy={a.glow.y} r={a.glow.r} fill={`url(#${id}g${i})`} opacity=".85" />
        ))}
      </g>
      <rect x={CX - 86} y={CY - 48} width="172" height="96" rx="30" fill={palette.background.paper} fillOpacity=".92" />
      <g textAnchor="middle">
        <text className="en-mid" x={CX} y={CY - 22} fontSize="15" fill={soft}>
          Electricity now
        </text>
        <text x={CX} y={CY + 10} fontSize="32" fontWeight="700" fill={ink}>
          {now.home === null ? "—" : wattsText(now.home)}
        </text>
        <text className="en-mid" x={CX} y={CY + 34} fontSize="16" fill={soft}>
          {usedText(total, "kWh")} today
        </text>
      </g>

      {places.map((p) => {
        const x = p.at.startsWith("left") ? LEFT : RIGHT;
        const bottom = p.at.endsWith("bottom");
        const line = LINES[p.at](bottom ? low : 0);
        const base = bottom ? 398 + low : p.at.endsWith("top") ? 84 : 244;
        const y = bottom ? 330 + low : p.at.endsWith("top") ? 22 : CY;
        return (
          <g key={p.id}>
            {p.id === "sun" ? <Sun x={x} y={18} /> : p.id === "grid" ? <Pylon x={x} y={368 + low} colour={soft} /> : <Mark paths={MARKS[p.mark]} x={x} y={y} size={p.at.endsWith("middle") ? 60 : 74} colour={p.colour} />}
            <g textAnchor="middle">
              <text className="en-big" x={x} y={base} fontSize="23" fontWeight="700" fill={ink}>
                {p.value}
              </text>
              <text className="en-name" x={x} y={base + 23} fontSize="17.5" fill={soft}>
                {p.name.length > 15 ? `${p.name.slice(0, 14)}…` : p.name}
              </text>
              {p.more ? (
                <text className="en-more" x={x} y={base + 43} fontSize="16" fill={soft}>
                  {p.more}
                </text>
              ) : null}
            </g>
            <path d={line} fill="none" stroke={p.colour} strokeOpacity=".28" strokeWidth="12" strokeLinecap="round" />
            {p.speed ? (
              <path
                className="en-dots"
                d={line}
                fill="none"
                stroke={p.colour}
                strokeWidth="9"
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
/** From each place into the ring, so the dots run to the home. `low`: how much lower the bottom row is. */
const LINES: Record<At, (low: number) => string> = {
  "left top": () => "M114 18H270Q292 18 292 40V56",
  "right top": () => "M526 18H370Q348 18 348 40V56",
  "left bottom": (low) => `M114 ${362 + low}H270Q292 ${362 + low} 292 ${340 + low}V324`,
  "right bottom": (low) => `M526 ${362 + low}H370Q348 ${362 + low} 348 ${340 + low}V324`,
  "left middle": () => "M108 190H152",
  "right middle": () => "M532 190H488",
};

type Place = { id: string; at: At; mark: keyof typeof MARKS; name: string; value: string; /** A third line: today's amount beside the power now. */ more?: string; colour: string; /** Seconds per dot; null: nothing flows. */ speed: string | null; out: boolean };

/** Gas, water …: their meters only say how much was used, so that is what stands there. */
const placedToday = (now: EnergyNow) => now.today.filter((t) => t.kind !== "electricity" && t.kind !== "solar");

function placesOf(now: EnergyNow): Place[] {
  const said = (w: number | null) => (w === null ? "—" : wattsText(Math.abs(w)));
  const speed = (w: number | null) => (w ? seconds(26, Math.abs(w)) : null);
  const amount = (kind: "electricity" | "solar") => {
    const t = now.today.find((x) => x.kind === kind);
    return t ? `${usedText(t.used, t.unit)} today` : undefined;
  };
  const out: Place[] = [];
  if (now.hasSolar) out.push({ id: "sun", at: "left top", mark: "other", name: "Solar", value: said(now.solar), more: amount("solar"), colour: SOURCE_COLOURS.solar, speed: speed(now.solar), out: false });
  const sends = now.sent > 0;
  out.push({ id: "grid", at: "left bottom", mark: "other", name: sends ? "To the grid" : "Grid", value: said(sends ? now.sent : now.grid), more: sends ? undefined : amount("electricity"), colour: SOURCE_COLOURS.electricity, speed: speed(sends ? now.sent : now.grid), out: sends });
  if (now.battery) {
    const { watts, charge } = now.battery;
    const what = !watts ? "Battery" : watts > 0 ? "Emptying" : "Filling";
    out.push({ id: "battery", at: "right top", mark: "battery", name: charge === null ? what : `${what} · ${Math.round(charge)}%`, value: said(watts), colour: SOURCE_COLOURS.battery, speed: speed(watts), out: (watts ?? 0) < 0 });
  }
  // Gas and water have their own places; the others take what is free.
  const own: Partial<Record<string, At>> = { gas: "right bottom", water: "right middle" };
  const all = placedToday(now).sort((a, b) => Number(Boolean(own[b.kind])) - Number(Boolean(own[a.kind])));
  for (const t of all) {
    const free = (Object.keys(LINES) as At[]).filter((p) => !out.some((o) => o.at === p) && !all.some((o) => o !== t && own[o.kind] === p));
    const place = own[t.kind] ?? (["right bottom", "right middle", "left middle", "right top", "left top"] as At[]).find((p) => free.includes(p));
    if (!place) continue;
    out.push({ id: t.id, at: place, mark: t.kind === "gas" || t.kind === "water" || t.kind === "heating" ? t.kind : "other", name: t.kind === "heating" ? "Heating today" : t.name.length > 9 ? t.name : `${t.name} today`, value: usedText(t.used, t.unit), colour: SOURCE_COLOURS[t.kind], speed: t.recent ? "1.2s" : null, out: false });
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

function Mark({ paths, x, y, size, colour }: { paths: string[]; x: number; y: number; size: number; colour: string }) {
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`} fill={colour}>
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

/** A tall electricity pylon, standing on `y`; where the wires hang it is orange. */
function Pylon({ x, y, colour }: { x: number; y: number; colour: string }) {
  return (
    <g transform={`translate(${x - 48} ${y - 109}) scale(.8)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path stroke={colour} strokeWidth="4.5" d="M42 136 60 2 78 136M47 98 75 120M73 98 45 120M51 70 72 98M69 70 48 98M54 44 69 70M66 44 51 70" />
      <path stroke={ORANGE} strokeWidth="5" d="M34 24H86M40 44H80M34 24 60 12 86 24" />
      <path stroke={ORANGE} strokeWidth="7" d="M34 25v7M86 25v7M41 45v7M79 45v7" />
    </g>
  );
}

function Sun({ x, y }: { x: number; y: number }) {
  return (
    <g stroke={SOURCE_COLOURS.solar} strokeWidth="5" strokeLinecap="round">
      <circle cx={x} cy={y} r="17" fill={SOURCE_COLOURS.solar} stroke="none" />
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4;
        const p = (r: number) => `${(x + r * Math.sin(a)).toFixed(1)} ${(y - r * Math.cos(a)).toFixed(1)}`;
        return <path key={i} d={`M${p(26)}L${p(35)}`} />;
      })}
    </g>
  );
}
