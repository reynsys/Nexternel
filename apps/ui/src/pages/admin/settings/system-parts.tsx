import { Fragment, type ReactNode } from "react";
import { Box, Divider, Paper, Typography, useTheme } from "@mui/material";
import { clockTime, shortDate } from "../../../lib/full-date";
import { ButtonRow } from "../../../components/ButtonRow";

/**
 * The pieces Settings → System is drawn with: tiles (a label, a value, a line under it), a coloured
 * light, a small line of the last 24 hours, and framed rows (name, what it does, what it acts on, buttons).
 */

export type Tone = "good" | "warn" | "bad" | "off";

const TONE_COLOUR: Record<Tone, string> = {
  good: "success.main",
  warn: "warning.main",
  bad: "error.main",
  off: "text.disabled",
};

/** A small round light, coloured by what it means. */
export function Light({ tone }: { tone: Tone }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{ display: "inline-block", flex: "none", width: 10, height: 10, borderRadius: "50%", bgcolor: TONE_COLOUR[tone], mr: 1 }}
    />
  );
}

/** Tiles side by side, as many as fit (each at least `min` wide), sharing the whole width. */
export function TileGrid({ min = 200, children }: { min?: number; children: ReactNode }) {
  return <Box sx={{ display: "grid", gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 1.5 }}>{children}</Box>;
}

/** One tile: the label on top, the value under it (with a light when it has one), then a smaller line. */
export function Tile({
  label,
  value,
  unit,
  tone,
  sub,
  big = false,
  children,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  tone?: Tone;
  sub?: ReactNode;
  big?: boolean;
  children?: ReactNode;
}) {
  return (
    <Paper variant="inset" sx={{ p: 1.5, minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography
        variant={big ? "h5" : "subtitle1"}
        component="div"
        fontWeight="fontWeightBold"
        sx={{ display: "flex", alignItems: "center", overflowWrap: "anywhere" }}
      >
        {tone ? <Light tone={tone} /> : null}
        <span>
          {value}
          {unit ? (
            <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 0.75 }}>
              {unit}
            </Typography>
          ) : null}
        </span>
      </Typography>
      {/* The line under the value always takes its place, so tiles in a row stay the same height. */}
      <Typography variant="body2" color="text.secondary" component="div" sx={{ minHeight: "1.5em", overflowWrap: "anywhere" }}>
        {sub ?? " "}
      </Typography>
      {children}
    </Paper>
  );
}

/**
 * The last 24 hours as a small line with the area under it shaded; empty (same height) until there are readings.
 * The scale is honest: from `low` to `high` when given (0–100 %, 0 to the full size), and never narrower than `minSpan`,
 * so a tiny change does not look like a big one.
 */
export function Spark({
  values,
  colour,
  low,
  high,
  minSpan = 0,
}: {
  values: number[];
  colour: "primary" | "warning" | "secondary" | "success";
  low?: number;
  high?: number;
  minSpan?: number;
}) {
  const theme = useTheme();
  const c = theme.palette[colour].main;
  const W = 300;
  const H = 46;
  if (values.length < 2) return <Box sx={{ height: H, mt: 1 }} />;
  let min = low ?? Math.min(...values);
  let max = high ?? Math.max(...values);
  if (max - min < minSpan) {
    const mid = (max + min) / 2;
    min = low ?? mid - minSpan / 2;
    max = high ?? min + minSpan;
  }
  const span = max - min || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - 3 - ((v - min) / span) * (H - 8)).toFixed(1)}`).join(" ");
  return (
    <Box component="svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden sx={{ display: "block", width: "100%", height: H, mt: 1 }}>
      <polygon points={`0,${H} ${pts} ${W},${H}`} fill={c} fillOpacity={0.14} />
      <polyline points={pts} fill="none" stroke={c} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </Box>
  );
}

/** A heading over a group of tiles. */
export function GroupHeading({ children }: { children: ReactNode }) {
  return (
    <Typography variant="overline" color="text.secondary" component="h3" sx={{ display: "block", mt: 3, mb: 1 }}>
      {children}
    </Typography>
  );
}

export type Row = {
  key: string;
  name: ReactNode;
  /** What it does, in one or two short lines. */
  what?: ReactNode;
  /** What it acts on: shown as small tags. */
  actsOn?: string[];
  buttons?: ReactNode;
  /** Shown under the row (a result, a list), the full width. */
  below?: ReactNode;
};

/**
 * Framed rows with a line between them: name, what it does, what it acts on, buttons on the right.
 * All rows share one set of columns, so names, texts, tags and buttons line up from row to row.
 * The columns follow the frame's own width, not the screen's (the menu beside it takes room):
 * all in one line only when the text still has room; narrower, the tags and buttons go under the text;
 * narrowest (a phone), everything is stacked.
 */
export function Rows({ rows, nameWidth = 220 }: { rows: Row[]; nameWidth?: number }) {
  const withActsOn = rows.some((r) => r.actsOn);
  // One line needs the name, about 260 px of text, the tags and the buttons side by side.
  const oneLine = withActsOn ? 1100 : 880;
  const twoCols = nameWidth + 380;
  const cell = { py: 1.5, minWidth: 0 } as const;
  const under = { [`@container (min-width: ${twoCols}px)`]: { gridColumn: "2 / -1" }, [`@container (min-width: ${oneLine}px)`]: { gridColumn: "auto" } };
  return (
    <Paper variant="inset" sx={{ overflow: "hidden", containerType: "inline-size" }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          [`@container (min-width: ${twoCols}px)`]: { gridTemplateColumns: `${nameWidth}px minmax(0, 1fr)` },
          [`@container (min-width: ${oneLine}px)`]: { gridTemplateColumns: `${nameWidth}px minmax(0, 1fr) ${withActsOn ? "200px " : ""}auto` },
          columnGap: 2,
          alignItems: "center",
          px: 2,
        }}
      >
        {rows.map((r, i) => (
          <Fragment key={r.key}>
            {i > 0 ? <Divider sx={{ gridColumn: "1 / -1", mx: -2 }} /> : null}
            <Typography
              variant="subtitle1"
              fontWeight="fontWeightBold"
              sx={{ ...cell, pb: 0, [`@container (min-width: ${twoCols}px)`]: { pb: 1.5 } }}
            >
              {r.name}
            </Typography>
            <Box sx={{ ...cell, py: 0.5, [`@container (min-width: ${twoCols}px)`]: { py: 1.5 } }}>
              {typeof r.what === "string" ? <Typography variant="body2">{r.what}</Typography> : r.what}
            </Box>
            {withActsOn ? (
              <Box sx={{ ...cell, py: 0.5, ...under, [`@container (min-width: ${oneLine}px)`]: { gridColumn: "auto", py: 1.5 } }}>
                {r.actsOn ? (
                  <>
                    <Typography variant="caption" color="text.secondary" component="div">
                      Acts on
                    </Typography>
                    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
                      {r.actsOn.map((a) => (
                        <Paper key={a} variant="inset" component="span" sx={{ px: 1, py: 0.25, borderRadius: 4 }}>
                          <Typography variant="caption">{a}</Typography>
                        </Paper>
                      ))}
                    </Box>
                  </>
                ) : null}
              </Box>
            ) : null}
            <ButtonRow
              sx={{
                ...cell,
                pt: 0.5,
                justifyContent: "flex-start",
                ...under,
                [`@container (min-width: ${oneLine}px)`]: { gridColumn: "auto", pt: 1.5, justifyContent: "flex-end" },
              }}
            >
              {r.buttons}
            </ButtonRow>
            {r.below ? <Box sx={{ gridColumn: "1 / -1", pb: 2 }}>{r.below}</Box> : null}
          </Fragment>
        ))}
      </Box>
    </Paper>
  );
}

/** Day, month and time, e.g. "13 Dec, 03:00". */
export const when = (iso: string) =>
  `${shortDate(iso, false)}, ${clockTime(iso)}`;

/** How long something took, to the second: "45 s", "2 min 12 s". */
export const took = (sec: number): string => (sec < 60 ? `${sec} s` : sec < 3600 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : duration(sec));

/** "3 min", "4 h 12 min", "50 days 3 h". */
export function duration(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"} ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}
