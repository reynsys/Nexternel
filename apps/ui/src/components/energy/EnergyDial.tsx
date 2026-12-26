/**
 * One source of the Live power picture: a whole circle of its own (Rey 17/12: a kWh of gas is not a kWh of
 * electricity, so they never share one). 24 blocks, one for each hour of today with midnight at the top, filled by
 * what was used in that hour; the small triangle outside goes round with the time. The large one stands in a
 * frame of three cut corners, the shape of the Tiberius picture.
 */
import { memo, useEffect, useId, useState, type ReactNode } from "react";
import { Box, useTheme } from "@mui/material";
import { alpha, darken, lighten } from "@mui/material/styles";
import { hourMinute, type EnergyKind } from "@nexternel/domain";
import { SOURCE_COLOURS, usedText } from "../../lib/energy";
import { dialHours, type Dial } from "../../lib/energy-dial";

const TAU = 2 * Math.PI;
const COS30 = Math.sqrt(3) / 2;
/** The pylon's wire ends. */
const ORANGE = "#f47230";
const n2 = (n: number) => String(Math.round(n * 100) / 100);

type Paint = { ink: string; soft: string; bar: string; dim: string; track: string; well: string; colour: string; light: string; dark: boolean };
export function usePaint(colour: string): Paint {
  const { palette } = useTheme();
  const dark = palette.mode === "dark";
  const ink = palette.text.primary;
  return { ink, soft: palette.text.secondary, bar: alpha(ink, dark ? 0.88 : 0.78), dim: alpha(ink, 0.28), track: alpha(ink, dark ? 0.1 : 0.11), well: palette.background.paper, colour, light: dark ? lighten(colour, 0.5) : darken(colour, 0.28), dark };
}

/** Circles, ticks and triangles round one middle; angles from the top, clockwise. */
function round(cx: number, cy: number) {
  const at = (r: number, a: number) => `${n2(cx + r * Math.sin(a))} ${n2(cy - r * Math.cos(a))}`;
  const long = (a: number, b: number) => (b - a > Math.PI ? 1 : 0);
  return {
    at,
    arc: (r: number, a: number, b: number) => `M${at(r, a)}A${n2(r)} ${n2(r)} 0 ${long(a, b)} 1 ${at(r, b)}`,
    band: (r0: number, r1: number, a: number, b: number) => `M${at(r1, a)}A${n2(r1)} ${n2(r1)} 0 ${long(a, b)} 1 ${at(r1, b)}L${at(r0, b)}A${n2(r0)} ${n2(r0)} 0 ${long(a, b)} 0 ${at(r0, a)}Z`,
    ticks: (r: number, count: number, short: number, tall: number, from = 0, to = TAU, whole = false) =>
      Array.from({ length: count }, (_, i) => {
        const a = from + (i * (to - from)) / (whole ? count - 1 : count);
        return `M${at(r, a)}L${at(r + (i % 5 ? short : tall), a)}`;
      }).join(""),
    /** Its tip touches `r`; a size above zero stands outside and points in. */
    pointer: (r: number, a: number, size: number) => {
      const [ux, uy] = [Math.sin(a), -Math.cos(a)];
      const back = r + size * 1.25;
      const half = Math.abs(size) * 0.75;
      const p = (x: number, y: number) => `${n2(x)} ${n2(y)}`;
      return `M${at(r, a)}L${p(cx + back * ux - uy * half, cy + back * uy + ux * half)}L${p(cx + back * ux + uy * half, cy + back * uy - ux * half)}Z`;
    },
  };
}

/** 0 (nothing) to 1 (a car, an oven and a shower at once), in steps so a small change does not make it jump. */
const level = (w: number) => Math.round(Math.min(1, Math.sqrt(Math.max(0, w) / 7400)) * 8) / 8;

export const dialSx = {
  "& .en-turn": { animation: "en-turn linear infinite" },
  "& .en-orbit": { animation: "en-orbit 2s linear infinite" },
  "& .en-breathe": { animation: "en-breathe 3s ease-in-out infinite alternate" },
  "@keyframes en-turn": { to: { transform: "rotate(360deg)" } },
  "@keyframes en-orbit": { to: { strokeDashoffset: "var(--en-step)" } },
  "@keyframes en-breathe": { from: { opacity: 0.35 }, to: { opacity: 1 } },
} as const;

function Turn({ cx, cy, seconds, back, children }: { cx: number; cy: number; seconds: number; back?: boolean; children: ReactNode }) {
  return (
    <g className="en-turn" style={{ transformOrigin: `${cx}px ${cy}px`, animationDuration: `${seconds.toFixed(1)}s`, animationDirection: back ? "reverse" : undefined }}>
      {children}
    </g>
  );
}

type Pick = (hour: number | null) => void;

/** The circle itself, round (cx, cy). */
const Circle = memo(function Circle({ cx, cy, r: R, dial, hour, paint: c, small = false, picked, onPick }: { cx: number; cy: number; r: number; dial: Dial; hour: number; paint: Paint; small?: boolean; picked?: number | null; onPick?: Pick }) {
  const id = useId().replace(/:/g, "");
  const o = round(cx, cy);
  const speed = dial.watts === null ? (dial.recent ? 0.4 : 0.1) : level(dial.watts);
  const [inner, outer] = [R * 0.66, R * 0.865];
  const step = (TAU * R) / 72;
  const now = Math.floor(hour);
  return (
    <>
      <circle cx={cx} cy={cy} r={R * 0.97} fill={c.well} fillOpacity={0.6} />
      {small ? null : (
        <>
          <circle className="en-orbit" cx={cx} cy={cy} r={R} fill="none" stroke={c.colour} strokeOpacity=".8" strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`0.1 ${(step - 0.1).toFixed(3)}`} style={{ ["--en-step" as string]: `-${step}px` }} />
          <Turn cx={cx} cy={cy} seconds={60}>
            {Array.from({ length: 6 }, (_, i) => {
              const [x, y] = o.at(R, (i * TAU) / 6 + 0.3).split(" ");
              return <circle key={i} cx={x} cy={y} r="3" fill={c.light} />;
            })}
          </Turn>
        </>
      )}
      <Turn cx={cx} cy={cy} seconds={120} back>
        <path d={o.ticks(R * 0.895, small ? 60 : 120, R * 0.025, R * 0.055)} stroke={c.soft} strokeOpacity=".75" strokeWidth={small ? 0.8 : 1.1} />
      </Turn>

      {dial.blocks.map((full, i) => {
        const gap = 0.022;
        const [a, b] = [(i / 24) * TAU + gap, ((i + 1) / 24) * TAU - gap];
        const top = inner + (outer - inner) * full;
        const current = dial.hours !== null && i === now;
        return (
          <g key={i} onPointerEnter={onPick && dial.hours ? (e) => e.pointerType === "mouse" && onPick(i) : undefined} onClick={onPick && dial.hours ? () => onPick(i) : undefined}>
            <path d={o.band(inner, outer, a, b)} fill={c.track} stroke={picked === i ? c.ink : c.colour} strokeWidth={picked === i || current ? 1.6 : 0.7} strokeOpacity={picked === i || current ? 1 : dial.hours && i > now ? 0.25 : 0.5} />
            {full > 0 ? (
              <>
                <path d={o.band(inner, top, a, b)} fill={c.colour} fillOpacity={current ? 1 : 0.82} />
                <path d={o.arc(top - 0.6, a, b)} fill="none" stroke={c.light} strokeWidth="1.6" />
              </>
            ) : null}
          </g>
        );
      })}
      {dial.hours ? <path d={o.pointer(R * 0.875, (hour / 24) * TAU, small ? 6 : 10)} fill={c.ink} stroke={c.well} strokeWidth="1" /> : null}

      <g fill="none" strokeWidth={R * 0.035}>
        <Turn cx={cx} cy={cy} seconds={26 - 18 * speed} back>
          <path d={o.arc(R * 0.62, -0.6, 0.55) + o.arc(R * 0.62, 1.7, 1.95)} stroke={c.light} />
          <path d={o.arc(R * 0.62, 3.2, 3.35)} stroke={c.ink} />
          <path d={o.arc(R * 0.62, 3.9, 4.6)} stroke={c.colour} />
        </Turn>
      </g>
      <Turn cx={cx} cy={cy} seconds={40 - 26 * speed}>
        <path d={[0, 1, 2, 3].map((k) => o.arc(R * 0.57, (k * TAU) / 4 + 0.1, ((k + 1) * TAU) / 4 - 0.1)).join("")} fill="none" stroke={c.colour} strokeWidth={R * 0.028} />
        <path d={[0, 1, 2, 3].map((k) => o.pointer(R * 0.55, ((k + 0.5) * TAU) / 4, small ? -3 : -5)).join("")} fill={c.light} />
      </Turn>

      <circle cx={cx} cy={cy} r={R * 0.52} fill={c.well} />
      <defs>
        <radialGradient id={id}>
          <stop stopColor="#ffffff" stopOpacity={c.dark ? 0.5 : 0.9} />
          <stop offset=".4" stopColor={c.colour} stopOpacity={c.dark ? 0.75 : 0.4} />
          <stop offset="1" stopColor={c.colour} stopOpacity="0" />
        </radialGradient>
      </defs>
      <Turn cx={cx} cy={cy} seconds={15 - 10 * speed}>
        {[[0.1, 0, 0.37], [-0.12, 0.07, 0.31], [-0.02, -0.14, 0.26]].map(([x, y, k]) => (
          <circle key={k} cx={cx + x! * R} cy={cy + y! * R} r={R * k!} fill={`url(#${id})`} opacity={c.dark ? 0.42 : 0.5} />
        ))}
      </Turn>
      <circle className="en-breathe" cx={cx} cy={cy} r={R * 0.52} fill="none" stroke={c.light} strokeWidth="1.2" />
    </>
  );
});

/** One cut corner with its stepped bars, blocks, thin line and arrowhead; drawn for the top, then turned. */
const CORNER = 0.5;
function Corner({ cx, cy, r, turn, paint: c, arrow }: { cx: number; cy: number; r: number; turn: number; paint: Paint; arrow: boolean }) {
  const top = cy - r;
  /** A point `s` along an arm (side -1 or 1), `off` outward. */
  const p = (side: number, s: number, off = 0) => `${n2(cx + side * (s * 0.5 + off * COS30) * CORNER)} ${n2(top + (s * COS30 - off * 0.5) * CORNER)}`;
  const heavy = `M${p(-1, 110)}L${p(-1, 70)}L${p(1, 70)}L${p(1, 110)}`;
  const both = (d: (side: number) => string) => d(-1) + d(1);
  const tip = top + 82.6 * CORNER;
  return (
    <g transform={`rotate(${turn} ${cx} ${cy})`} fill="none">
      <path d={heavy} stroke={c.colour} strokeOpacity=".18" strokeWidth={26 * CORNER} />
      <path d={heavy} stroke={c.bar} strokeWidth={12 * CORNER} />
      <path d={both((s) => `M${p(s, 117, 3)}L${p(s, 154, 3)}`)} stroke={c.bar} strokeWidth={6 * CORNER} />
      <path d={both((s) => `M${p(s, 160, 4)}L${p(s, 167, 4)}M${p(s, 171, 4)}L${p(s, 178, 4)}`)} stroke={c.bar} strokeWidth={4.6 * CORNER} />
      <path d={both((s) => `M${p(s, 182, 4)}L${p(s, 189, 4)}`)} stroke={c.colour} strokeWidth={5 * CORNER} />
      <path d={both((s) => `M${p(s, 195, 5)}L${p(s, 214, 5)}L${p(s, 214, -5)}`)} stroke={c.bar} strokeWidth="1.1" />
      {arrow ? <path d={`M${n2(cx - 14.5)} ${n2(tip + 25)}L${cx} ${n2(tip - 3)}L${n2(cx + 14.5)} ${n2(tip + 25)}L${cx} ${n2(tip + 6)}Z`} fill={c.colour} /> : null}
    </g>
  );
}

const W = 326;
const H = 306;
const CX = 163;
const CY = 175;
const R = 100;

/** A source in its triangle. */
export function BigDial({ dial, hour }: { dial: Dial; hour: number }) {
  const paint = usePaint(dial.colour);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    if (picked === null) return undefined;
    const t = setTimeout(() => setPicked(null), 5_000);
    return () => clearTimeout(t);
  }, [picked]);
  const o = round(CX, CY);
  const shown = picked === null ? null : dial.hours?.[picked];
  const [name, value, under] = shown ? [`${hourMinute(picked!, 0)} – ${hourMinute((picked! + 1) % 24, 0)}`, usedText(shown.used, shown.unit), []] : [dial.name.length > 14 ? `${dial.name.slice(0, 13)}…` : dial.name, dial.value, dial.under];
  const numbers = dialHours();
  return (
    <Box component="svg" className="nx-anim" role="img" aria-label={[dial.name, dial.value, ...dial.under].join(" ")} viewBox={`0 0 ${W} ${H}`} onPointerLeave={() => setPicked(null)} sx={{ width: "100%", height: "100%", display: "block", minHeight: 0, fontFamily: "inherit", ...dialSx }}>
      {[0, 120, 240].map((turn) => (
        <Corner key={turn} cx={CX} cy={CY} r={200} turn={turn} paint={paint} arrow={turn > 0} />
      ))}
      <Circle cx={CX} cy={CY} r={R} dial={dial} hour={hour} paint={paint} picked={picked} onPick={setPicked} />

      <g fill="none">
        <path d={o.arc(107.5, 1.02, 1.42) + o.arc(107.5, -1.42, -1.02)} stroke={paint.bar} strokeWidth="2" />
        <Turn cx={CX} cy={CY} seconds={34} back>
          <path d={o.arc(103, 0.2, 0.42) + o.arc(103, 3.3, 3.42)} stroke={paint.light} strokeWidth="1.8" />
        </Turn>
        {/* The same fine scale in the middle of each corner. */}
        {[0, TAU / 3, (2 * TAU) / 3].map((a) => (
          <g key={a}>
            <path d={o.arc(117, a - 0.2, a + 0.2)} stroke={paint.colour} strokeWidth="1" />
            <path d={o.ticks(119, 21, 3, 5.5, a - 0.2, a + 0.2, true)} stroke={paint.soft} strokeOpacity=".8" strokeWidth="1" />
          </g>
        ))}
        <path d={`M${CX - 54} ${CY + 104}h14l15 14h50l15-14h14`} stroke={paint.bar} strokeWidth="3.4" />
        <path d={`M${CX - 20} ${CY + 123}h40l-4 4h-32z`} fill={paint.colour} />
      </g>
      {dial.hours ? (
        <g textAnchor="middle" fontSize="10.5" fontWeight="600" fill={paint.soft}>
          <text x={CX} y={CY - 105}>{numbers[0]}</text>
          <text x={CX + 106} y={CY + 4} textAnchor="start">{numbers[1]}</text>
          <text x={CX} y={CY + 114.5}>{numbers[2]}</text>
          <text x={CX - 106} y={CY + 4} textAnchor="end">{numbers[3]}</text>
        </g>
      ) : null}
      <SourceMark kind={dial.kind} x={CX} y={CY - 146} size={32} colour={dial.colour} line={paint.bar} />
      <g textAnchor="middle" fill={paint.ink}>
        <text x={CX} y={CY - 17} fontSize="13">{name}</text>
        <text x={CX} y={CY + 9} fontSize={Math.min(24, 160 / value.length)} fontWeight="700">{value}</text>
        {under[0] ? <text x={CX} y={CY + 26} fontSize="12.5">{under[0]}</text> : null}
        {under[1] ? <text x={CX} y={CY + 39} fontSize="11" fill={paint.soft}>{under[1]}</text> : null}
      </g>
    </Box>
  );
}

/** A source in a small circle, its sign in the middle. */
export function SmallDial({ dial, hour }: { dial: Dial; hour: number }) {
  const paint = usePaint(dial.colour);
  return (
    <Box component="svg" className="nx-anim" aria-hidden viewBox="0 0 108 108" sx={{ width: "100%", height: "100%", display: "block", ...dialSx }}>
      <Circle cx={54} cy={54} r={52} dial={dial} hour={hour} paint={paint} small />
      <SourceMark kind={dial.kind} x={54} y={54} size={28} colour={dial.colour} line={paint.bar} />
    </Box>
  );
}

/** The source's mark alone, for a tile. */
export function SourceIcon({ kind, colour, size }: { kind: EnergyKind; colour: string; size: number }) {
  const paint = usePaint(colour);
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden style={{ display: "block", flexShrink: 0 }}>
      <SourceMark kind={kind} x={14} y={14} size={26} colour={colour} line={paint.bar} />
    </svg>
  );
}

/** How much, as slanted cells: the fullest of a pair fills them all. */
export function Cells({ share, colour }: { share: number; colour: string }) {
  const c = usePaint(colour);
  const count = 24;
  const lit = share > 0 ? Math.max(1, Math.round(share * count)) : 0;
  return (
    <svg viewBox={`0 0 ${count * 7 + 3} 10`} preserveAspectRatio="none" width="100%" height="10" aria-hidden style={{ display: "block" }}>
      {Array.from({ length: count }, (_, i) => (
        <path key={i} d={`M${i * 7 + 3} 0h4.4l-3 10H${i * 7}Z`} fill={i === lit - 1 ? c.light : i < lit ? c.colour : c.track} />
      ))}
    </svg>
  );
}

/** Drawn at 24 × 24. */
const MARKS: Partial<Record<EnergyKind, string[]>> = {
  battery: ["M15.67 4H14V3c0-.55-.45-1-1-1h-2c-.55 0-1 .45-1 1v1H8.33C7.6 4 7 4.6 7 5.33v15.33C7 21.4 7.6 22 8.34 22h7.32c.74 0 1.34-.6 1.34-1.33V5.33C17 4.6 16.4 4 15.67 4m-1.06 9.24-2.67 5c-.24.45-.94.28-.94-.24v-3.5H9.83c-.38 0-.62-.4-.44-.74l2.67-5c.24-.45.94-.28.94.24v3.5h1.17c.37 0 .62.4.44.74"],
  gas: ["m12 12.9-2.03 2c-.46.46-.82 1.03-.93 1.67C8.74 18.41 10.18 20 12 20s3.26-1.59 2.96-3.42c-.11-.64-.46-1.22-.93-1.67z", "M15.56 6.55C14.38 8.02 12 7.19 12 5.3V3.77c0-.8-.89-1.28-1.55-.84C8.12 4.49 4 7.97 4 13c0 2.92 1.56 5.47 3.89 6.86-.71-1.02-1.06-2.31-.81-3.68.19-1.04.75-1.98 1.51-2.72l2.71-2.67c.39-.38 1.01-.38 1.4 0l2.73 2.69c.74.73 1.3 1.65 1.48 2.68.25 1.36-.07 2.64-.77 3.66 1.89-1.15 3.29-3.06 3.71-5.3.61-3.27-.81-6.37-3.22-8.1-.33-.25-.8-.2-1.07.13"],
  water: ["M12.66 2.58c-.38-.33-.95-.33-1.33 0C6.45 6.88 4 10.62 4 13.8c0 4.98 3.8 8.2 8 8.2s8-3.22 8-8.2c0-3.18-2.45-6.92-7.34-11.22M7.83 14c.37 0 .67.26.74.62.41 2.22 2.28 2.98 3.64 2.87.43-.02.79.32.79.75 0 .4-.32.73-.72.75-2.13.13-4.62-1.09-5.19-4.12-.08-.45.28-.87.74-.87"],
  heating: ["M17.09 4.56c-.7-1.03-1.5-1.99-2.4-2.85-.35-.34-.94-.02-.84.46.19.94.39 2.18.39 3.29 0 2.06-1.35 3.73-3.41 3.73-1.54 0-2.8-.93-3.35-2.26-.1-.2-.14-.32-.2-.54-.11-.42-.66-.55-.9-.18-.18.27-.35.54-.51.83C4.68 9.08 4 11.46 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8c0-3.49-1.08-6.73-2.91-9.44M11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.47-.3 2.98-.93 4.03-1.92.28-.26.74-.14.82.23.23 1.02.35 2.08.35 3.15.01 2.65-2.14 4.8-4.79 4.8"],
};
const OTHER = ["M10.67 21c-.35 0-.62-.31-.57-.66L11 14H7.5c-.88 0-.33-.75-.31-.78 1.26-2.23 3.15-5.53 5.65-9.93.1-.18.3-.29.5-.29.35 0 .62.31.57.66l-.9 6.34h3.51c.4 0 .62.19.4.66-3.29 5.74-5.2 9.09-5.75 10.05-.1.18-.29.29-.5.29"];

function SourceMark({ kind, x, y, size, colour, line }: { kind: EnergyKind; x: number; y: number; size: number; colour: string; line: string }) {
  if (kind === "electricity") return <Pylon x={x} y={y} size={size * 1.12} colour={line} />;
  if (kind === "solar") return <Sun x={x} y={y} r={size / 4.4} />;
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`} fill={colour}>
      {(MARKS[kind] ?? OTHER).map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

/** A tall electricity pylon; where the wires hang it is orange. */
function Pylon({ x, y, size, colour }: { x: number; y: number; size: number; colour: string }) {
  const s = size / 138;
  return (
    <g transform={`translate(${x - 60 * s} ${y - 69 * s}) scale(${s})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path stroke={colour} strokeWidth="5" d="M42 136 60 2 78 136M47 98 75 120M73 98 45 120M51 70 72 98M69 70 48 98M54 44 69 70M66 44 51 70" />
      <path stroke={ORANGE} strokeWidth="6" d="M34 24H86M40 44H80M34 24 60 12 86 24" />
      <path stroke={ORANGE} strokeWidth="8" d="M34 25v7M86 25v7M41 45v7M79 45v7" />
    </g>
  );
}

function Sun({ x, y, r }: { x: number; y: number; r: number }) {
  const o = round(x, y);
  return (
    <g stroke={SOURCE_COLOURS.solar} strokeWidth={r * 0.3} strokeLinecap="round">
      <circle cx={x} cy={y} r={r} fill={SOURCE_COLOURS.solar} stroke="none" />
      <path d={Array.from({ length: 8 }, (_, i) => `M${o.at(r * 1.5, (i * TAU) / 8)}L${o.at(r * 2.05, (i * TAU) / 8)}`).join("")} />
    </g>
  );
}
