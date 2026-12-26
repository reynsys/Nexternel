/**
 * How the Live power panel fits its room (components/energy/LivePower.tsx): the height everything needs at a
 * width, and whether a low panel shows the smaller sources as tiles in one row with the devices.
 * The numbers are the sizes the panel draws at Normal text size.
 */
export type LiveParts = {
  /** Sources with a triangle of their own. */
  big: number;
  /** The other sources, a small circle each. */
  small: number;
  /** Devices, with Everything else. */
  tiles: number;
  /** What the home uses stands above the circles. */
  home: boolean;
  /** A line above the picture says a source is not answering. */
  notice?: boolean;
  textScale?: number;
};

/** From this width the triangles stand side by side. */
export const LIVE_SIDE_BY_SIDE_PX = 400;
/** A panel this wide and this low has its tiles beside the triangles. */
export const LIVE_BESIDE = { minWidth: 560, maxHeight: 330 } as const;
/** The triangles side by side, with the lines under them. */
export const LIVE_BIG_PX = 270;
/** The least height of the triangles above a row of tiles. */
export const LIVE_LOW_BIG_PX = 130;
const LIVE_LOW_MIN_WIDTH = 320;

const GAP = 8;
const PADDING = 16;
const TILE_MIN = 108;
const TILE_PX = 68;
const SMALL_MIN = 150;
const SMALL_PX = 84;
const DIAL_SHAPE = 326 / 306;

const rows = (count: number, width: number, min: number) => Math.ceil(count / Math.max(1, Math.floor((width + GAP) / (min + GAP))));
const noticePx = (p: LiveParts) => (p.notice ? 32 * Math.max(1, p.textScale ?? 1) : 0);
const rowsPx = (n: number, px: number) => n * (px + GAP);

/** The height everything needs, with nothing cut off. */
export function liveNeedsPx(width: number, p: LiveParts): number {
  const inner = Math.max(0, width - PADDING);
  const text = Math.max(1, p.textScale ?? 1);
  const big =
    width >= LIVE_SIDE_BY_SIDE_PX
      ? LIVE_BIG_PX
      : p.big * (inner / DIAL_SHAPE + 62 * text) + Math.max(0, p.big - 1) * 12 + (p.home ? 12 + 48 * text : 0);
  return Math.ceil(PADDING + noticePx(p) + big + rowsPx(rows(p.small, inner, SMALL_MIN), Math.max(SMALL_PX, 60 * text)) + rowsPx(rows(p.tiles, inner, TILE_MIN), TILE_PX * text));
}

/** True when the panel is too low for everything: the lines under the triangles go and all the rest is one row of tiles. */
export function liveIsLow(width: number, height: number, p: LiveParts): boolean {
  if (width < LIVE_LOW_MIN_WIDTH || !(p.small + p.tiles)) return false;
  if (width >= LIVE_BESIDE.minWidth && height <= LIVE_BESIDE.maxHeight) return false;
  // A tall, narrow panel keeps its triangles under each other.
  if (width < LIVE_SIDE_BY_SIDE_PX && height > width * 1.2) return false;
  if (height >= liveNeedsPx(width, p)) return false;
  // Without room for one row of tiles it is the circles alone.
  return height >= lowNeedsPx(1, p);
}

const lowNeedsPx = (tileRows: number, p: LiveParts) => PADDING + noticePx(p) + LIVE_LOW_BIG_PX + rowsPx(tileRows, TILE_PX * Math.max(1, p.textScale ?? 1));

/** In a low panel the devices are shown when all of them fit; otherwise only the sources, so no row is cut in half. */
export function liveLowShowsDevices(width: number, height: number, p: LiveParts): boolean {
  return height >= lowNeedsPx(rows(p.small + p.tiles, width - PADDING, TILE_MIN), p);
}
