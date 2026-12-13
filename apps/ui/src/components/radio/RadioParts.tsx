/** The small parts of the Radio: flags, station logos, the sound bars, a station's row. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, ButtonBase, Typography, useTheme } from "@mui/material";
import "flag-icons/css/flag-icons.min.css";
import { radioLogoUrl, type RadioStation } from "../../api";
import { readBars } from "../../lib/radio/player";

/** A country's flag (nothing when the country is not known). */
export function Flag({ code, size = 16 }: { code: string; size?: number }) {
  if (!/^[A-Z]{2}$/.test(code)) return null;
  return (
    <Box
      component="span"
      aria-hidden
      className={`fi fi-${code.toLowerCase()}`}
      sx={{ fontSize: size * 0.75, flexShrink: 0, boxShadow: "0 0 0 1px rgba(127,127,127,0.25)" }}
    />
  );
}

/** Up to three letters from the station's name, for when it has no logo. */
export function stationLetters(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0]!.slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map((w) => w[0]!)
    .join("")
    .toUpperCase();
}

/** The station's logo, or its letters on a calm colour from the theme. */
export function StationLogo({ station, size, dim = false }: { station: RadioStation; size: number; dim?: boolean }) {
  const [failed, setFailed] = useState(!station.logo);
  useEffect(() => setFailed(!station.logo), [station.uuid, station.logo]);
  return (
    <Box
      aria-hidden
      sx={(t) => ({
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: `${Math.max(6, Math.min(t.nx.radiusUnit * (size > 60 ? 1.5 : 1), size / 4))}px`,
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        bgcolor: failed ? "primary.main" : "#fff",
        color: "primary.contrastText",
        fontWeight: "fontWeightBold",
        fontSize: Math.max(10, size * 0.28),
        letterSpacing: "0.02em",
        opacity: dim ? 0.45 : 1,
        boxShadow: `0 0 0 1px ${t.palette.divider}`,
      })}
    >
      {failed ? (
        stationLetters(station.name)
      ) : (
        <Box
          component="img"
          src={radioLogoUrl(station.uuid)}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          sx={{ width: "100%", height: "100%", objectFit: "contain" }}
        />
      )}
    </Box>
  );
}

/** Kinds of music for people: the list's words without the technical ones ("aac", "128k"…). */
export function musicKinds(tags: string, max = 3): string {
  const skip = /^(aac\+?|mp3|ogg|opus|flac|\d+\s*k(bps)?|hd|hq|stereo|webradio|web radio|internet radio|radio|online|fm|am|dab\+?|live|public radio)$/i;
  return tags
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 24 && !skip.test(t))
    .slice(0, max)
    .map((t) => t.replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()))
    .join(", ");
}

/** Sound quality as people read it: "192 kbps · AAC". */
export function quality(st: RadioStation): string {
  return [st.bitrate ? `${st.bitrate} kbps` : "", st.codec].filter(Boolean).join(" · ");
}

/** "France · Jazz, Soul" for a row. */
export function rowDetails(st: RadioStation): string {
  return [st.country, musicKinds(st.tags, 2)].filter(Boolean).join(" · ");
}

/** The sound bars, moving with the real sound (still and low when nothing plays). */
/** grow: fill the free width of a row instead of a whole line. */
export function SoundBars({ height, active, grow }: { height: number; active: boolean; grow?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useTheme();
  const colour = theme.palette.primary.main;
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let frame = 0;
    const bars: number[] = [];
    const shown: number[] = [];
    const draw = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const ctx = el.getContext("2d");
      if (!ctx) return;
      const count = Math.max(8, Math.min(64, Math.floor(w / 10)));
      readBars(count, bars);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = colour;
      const gap = 3;
      const bw = (w - gap * (count - 1)) / count;
      if (bw <= 0 || h <= 0) {
        frame = requestAnimationFrame(draw);
        return;
      }
      for (let i = 0; i < count; i++) {
        // Rise at once, fall gently: easier to watch.
        const v = Math.max(bars[i] ?? 0, (shown[i] ?? 0) * 0.88);
        shown[i] = v;
        const bh = Math.max(2, v * h);
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.roundRect(i * (bw + gap), h - bh, bw, bh, Math.min(2, bw / 2));
        ctx.fill();
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [colour, active]);
  return <Box component="canvas" ref={canvas} aria-hidden sx={grow ? { display: "block", flex: 1, minWidth: 0, height } : { display: "block", width: "100%", height, flexShrink: 0 }} />;
}

/** One station in a list: logo, name, country and kinds; pressing the row plays it. */
export function StationRow({
  station,
  playing,
  onPress,
  end,
}: {
  station: RadioStation;
  playing?: boolean;
  onPress?: () => void;
  end?: ReactNode;
}) {
  const details = rowDetails(station);
  const body = (
    <>
      <StationLogo station={station} size={36} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body1" noWrap>
          {station.name}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div" sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
          <Flag code={station.countryCode} size={14} />
          <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis" }}>
            {details}
          </Box>
        </Typography>
      </Box>
    </>
  );
  return (
    <Box
      component="li"
      sx={(t) => ({
        display: "flex",
        alignItems: "center",
        gap: 1,
        pr: 1,
        flexShrink: 0,
        bgcolor: playing ? `color-mix(in srgb, ${t.palette.primary.main} 14%, transparent)` : "transparent",
        "&:not(:last-of-type)": { borderBottom: `1px solid ${t.palette.divider}` },
      })}
    >
      {onPress ? (
        <ButtonBase
          onClick={onPress}
          aria-current={playing ? "true" : undefined}
          sx={{ flex: 1, minWidth: 0, justifyContent: "flex-start", gap: 1.25, px: 1.5, py: 0.75, minHeight: 52, textAlign: "left", "@media (hover: hover)": { "&:hover": { bgcolor: "action.hover" } } }}
        >
          {body}
        </ButtonBase>
      ) : (
        <Box sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 1.25, px: 1.5, py: 0.75, minHeight: 52 }}>{body}</Box>
      )}
      {playing ? (
        <Typography variant="caption" color="primary" sx={{ flexShrink: 0 }}>
          Playing
        </Typography>
      ) : null}
      {end}
    </Box>
  );
}
