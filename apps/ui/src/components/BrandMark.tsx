import { useId } from "react";
import Box from "@mui/material/Box";
import { useTheme } from "@mui/material/styles";

/*
 * The Nexternel logo: a hexagon planet (the Reynsys hexagon, its core with an N) with a tilted Saturn ring:
 * a flat ring seen at a tilt, the same width all round (Rey's pick, 18/12/2026). Drawn on a 64×64 grid.
 * The same drawing is in public/favicon.svg and the app icons (made by design/logos/make-logos.mjs).
 */
const RING =
  "M1 32A31 10.5 0 1 0 63 32A31 10.5 0 1 0 1 32Z M6.5 32A25.5 8.64 0 1 0 57.5 32A25.5 8.64 0 1 0 6.5 32Z";
const OUTER = "32,15.5 46.29,23.75 46.29,40.25 32,48.5 17.71,40.25 17.71,23.75";
/** The planet's body: the ring's back half is hidden inside it. */
const BODY = "32,11.8 49.49,21.9 49.49,42.1 32,52.2 14.51,42.1 14.51,21.9";
const CORE = "32,23 39.79,27.5 39.79,36.5 32,41 24.21,36.5 24.21,27.5";
/** The "N": the letter of the font Orbitron Black (SIL Open Font License), kept here as a shape. */
const N = "M56 0V720H216L619 240V720H776V0H616L211 482V0Z";
const N_PLACE = "translate(26.684 36.6) scale(0.01278 -0.01278)";
/** Nexternel Anywhere's logo (Rey's pick, 21/11/2026): the ring is a thin orbit with a satellite on it. */
const ORBIT = "M1.6 30.8A30.4 9.15 0 1 0 62.4 30.8A30.4 9.15 0 1 0 1.6 30.8Z";
const SATELLITE = { cx: 58.6, cy: 21.2, r: 4.1, gap: 6.4 };

/** Red to violet in 13 steps (hue 0 to 280): bright for dark backgrounds, deeper for light ones. */
const rainbow = (s: number, l: number) =>
  Array.from({ length: 13 }, (_, i) => `hsl(${(280 * i) / 12} ${s}% ${l}%)`);
const LOGO = {
  dark: { stops: rainbow(95, 58), middle: "#E4E4E7" },
  light: { stops: rainbow(90, 42), middle: "#27272A" },
};

/**
 * The Nexternel logo at the top of the menu, the phone bar and the sign-in page. Its own fixed colours
 * (Rey's pick, 01/12/2026), the same in every theme: the ring and the outer hexagon run through the
 * rainbow from red to violet, left to right; the middle is light. In Light mode the rainbow is deeper
 * and the middle dark, so it stays clear on white. The same colours are in public/favicon.svg and the
 * app icons (made by design/logos/make-logos.mjs).
 * With `colour` the whole logo is drawn in that one colour. `anywhere`: Nexternel Anywhere's logo
 * (the same planet with a thin orbit and a satellite).
 */
export function BrandMark({ size = 28, colour, anywhere = false }: { size?: number; colour?: string; anywhere?: boolean }) {
  const t = useTheme();
  // Two logos on one page need their own mask names (and no ":" in a url(#…) reference).
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const own = LOGO[t.palette.mode];
  // One colour when asked; otherwise the rainbow gradients (ring: along the ring; hexagon: across it).
  const ring = colour ?? `url(#nx-ring-${id})`;
  const outer = colour ?? `url(#nx-hex-${id})`;
  const middle = colour ?? own.middle;
  const stops = own.stops.map((c, i) => <stop key={i} offset={i / (own.stops.length - 1)} stopColor={c} />);
  return (
    <Box component="svg" viewBox="0 0 64 64" width={size} height={size} aria-hidden sx={{ flexShrink: 0, display: "block" }}>
      <defs>
        <linearGradient id={`nx-ring-${id}`} gradientUnits="userSpaceOnUse" x1="1" y1="32" x2="63" y2="32">
          {stops}
        </linearGradient>
        <linearGradient id={`nx-hex-${id}`} gradientUnits="userSpaceOnUse" x1="15.6" y1="32" x2="48.4" y2="32">
          {stops}
        </linearGradient>
        <mask id={`nx-front-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          <g transform="rotate(-20 32 32)">
            {/* Where the ring passes in front, a thin gap in the hexagons behind it. */}
            {anywhere ? (
              <path d={ORBIT} fill="none" stroke="#000" strokeWidth="4.4" />
            ) : (
              <path d={RING} fill="#000" fillRule="evenodd" stroke="#000" strokeWidth="3.2" />
            )}
            <rect x="-10" y="-10" width="84" height="41.99" fill="#fff" />
          </g>
          <path d={N} transform={N_PLACE} fill="#000" />
          {anywhere ? <circle cx={SATELLITE.cx} cy={SATELLITE.cy} r={SATELLITE.gap} fill="#000" /> : null}
        </mask>
        <mask id={`nx-back-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <rect width="64" height="64" fill="#fff" />
          <polygon points={BODY} fill="#000" stroke="#000" strokeWidth="1" strokeLinejoin="round" />
          <g transform="rotate(-20 32 32)">
            <rect x="-10" y="32" width="84" height="42" fill="#fff" />
          </g>
          {anywhere ? <circle cx={SATELLITE.cx} cy={SATELLITE.cy} r={SATELLITE.gap} fill="#000" /> : null}
        </mask>
      </defs>
      <g mask={`url(#nx-front-${id})`}>
        <polygon points={OUTER} fill="none" stroke={outer} strokeWidth="4.2" strokeLinejoin="round" />
        <polygon points={CORE} fill={middle} />
      </g>
      <g mask={`url(#nx-back-${id})`}>
        <g transform="rotate(-20 32 32)">
          {anywhere ? <path d={ORBIT} fill="none" stroke={ring} strokeWidth="1.6" /> : <path d={RING} fill={ring} fillRule="evenodd" />}
        </g>
      </g>
      {anywhere ? <circle cx={SATELLITE.cx} cy={SATELLITE.cy} r={SATELLITE.r} fill={ring} /> : null}
    </Box>
  );
}
