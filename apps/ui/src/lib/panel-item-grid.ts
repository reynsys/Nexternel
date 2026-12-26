import type { SxProps, Theme } from "@mui/material/styles";
import type { PanelAppearanceLayout, PanelItemDirection } from "./panel-appearance";

export type { PanelAppearanceLayout };

/** Row height policy for multi-item panel grids. */
export type PanelItemGridRowSize = "fluid" | "compact" | "standard" | "tall";

const MIN_COL: Record<PanelAppearanceLayout, string> = {
  compact: "7rem",
  grid: "8rem",
  card: "9rem",
};

const MAX_COLS: Record<PanelAppearanceLayout, number> = {
  compact: 2,
  card: 3,
  grid: 4,
};

const ROW_MIN: Record<PanelItemGridRowSize, string> = {
  fluid: "0",
  compact: "4rem",
  standard: "4.5rem",
  tall: "5rem",
};

/**
 * Column count follows how many items exist (capped by layout), not how wide the tile is.
 * One switch → one full-width column; four switches → up to layout max columns.
 */
export function panelItemGridColumns(
  layout: PanelAppearanceLayout = "card",
  itemCount: number,
  direction: PanelItemDirection = "across",
  maxAcross?: number
): string {
  const cols = panelItemGridColumnCount(layout, itemCount, direction, maxAcross);
  return cols <= 1 ? "minmax(0, 1fr)" : `repeat(${cols}, minmax(0, 1fr))`;
}

/** Items side by side: by count (capped by layout), or fewer when the screen allows fewer (`maxAcross`). */
export function panelItemGridColumnCount(
  layout: PanelAppearanceLayout = "card",
  itemCount: number,
  direction: PanelItemDirection = "across",
  maxAcross?: number
): number {
  if (itemCount <= 0 || direction === "down") return 1;
  const cols = Math.min(Math.max(1, itemCount), MAX_COLS[layout]);
  return maxAcross ? Math.max(1, Math.min(cols, maxAcross)) : cols;
}

/** Gap between item tiles — the same 8px as between the title strip and the tiles. */
export function panelItemGridGap(_layout: PanelAppearanceLayout = "card"): string {
  return "8px";
}

export function panelItemGridSx(opts: {
  layout?: PanelAppearanceLayout;
  direction?: PanelItemDirection;
  rowSize?: PanelItemGridRowSize;
  itemCount: number;
  /** Fewer side by side on this screen (a narrow one). */
  maxAcross?: number;
}): SxProps<Theme> {
  const layout = opts.layout ?? "card";
  const direction = opts.direction ?? "across";
  const rowSize = opts.rowSize ?? "standard";
  const cols = panelItemGridColumnCount(layout, opts.itemCount, direction, opts.maxAcross);
  // One row of items fills the panel at whatever height the panel has (half-height panels too);
  // the row minimum only matters when several rows share the panel and may need to scroll.
  const rowMin = Math.ceil(Math.max(1, opts.itemCount) / cols) <= 1 ? "0" : ROW_MIN[rowSize];
  const base: SxProps<Theme> = {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
    display: "grid",
    gridTemplateColumns: panelItemGridColumns(layout, opts.itemCount, direction, opts.maxAcross),
    gridAutoRows: rowMin === "0" ? "minmax(0, 1fr)" : `minmax(${rowMin}, 1fr)`,
    gap: panelItemGridGap(layout),
    overflow: "auto",
    alignContent: "stretch",
    alignItems: "stretch",
    "& > *": {
      minWidth: 0,
      minHeight: 0,
      width: "100%",
      height: "100%",
    },
  };
  if (cols >= 3) {
    (base as Record<string, unknown>)["@container (max-width: 20rem)"] = {
      gridTemplateColumns: `repeat(${Math.min(2, cols)}, minmax(0, 1fr))`,
    };
  }
  if (cols >= 2) {
    (base as Record<string, unknown>)["@container (max-width: 11rem)"] = {
      gridTemplateColumns: "minmax(0, 1fr)",
    };
  }
  return base;
}

/** @deprecated used only for docs — min column width reference */
export const PANEL_ITEM_MIN_COL = MIN_COL;

/** Smallest readable reading/switch tile, including its name line (px). */
export const ITEM_TILE_MIN_WIDTH_PX = 112;
export const ITEM_TILE_MIN_HEIGHT_PX = 84;
/**
 * A compact tile: name on the left, value on the right, one line high. Used when tiles do not have the
 * height for name above value (PanelItemChrome switches by itself below ITEM_TILE_MIN_HEIGHT_PX).
 */
export const ITEM_TILE_COMPACT_MIN_WIDTH_PX = 150;
export const ITEM_TILE_COMPACT_MIN_HEIGHT_PX = 34;
const ITEM_TILE_GAP_PX = 8;
const ITEM_GRID_PADDING_PX = 0;

/**
 * Whether `count` tiles fit the panel's content box at a readable size.
 * When they do not, the panel shows a list instead of shrinking or dropping items.
 */
/** How the readings of a multi-reading panel are shown: tiles, compact tiles (one line each), or a list. */
export function itemTilesLayout(opts: {
  count: number;
  width: number;
  height: number;
  direction?: PanelItemDirection;
}): "tiles" | "compact" | "list" {
  if (itemTilesFit(opts)) return "tiles";
  const { count, width, height, direction = "across" } = opts;
  const maxCols =
    direction === "down"
      ? 1
      : Math.max(1, Math.floor((width + ITEM_TILE_GAP_PX) / (ITEM_TILE_COMPACT_MIN_WIDTH_PX + ITEM_TILE_GAP_PX)));
  const cols = Math.min(count, maxCols);
  const rows = Math.ceil(count / cols);
  const needH = rows * ITEM_TILE_COMPACT_MIN_HEIGHT_PX + (rows - 1) * ITEM_TILE_GAP_PX;
  return needH <= height ? "compact" : "list";
}

/** The least room one item needs on a narrow screen (PanelItems in panels/flow-layout.ts). */
export const ITEM_NEEDS = {
  camera: { minPx: 260, aspect: 16 / 9 },
  /** Several charts: each with its own name line. */
  chart: { minPx: 240, itemPx: 190 },
  onlyChart: { minPx: 240, itemPx: 150 },
  /** A light, blinds, fan or heating with its level to drag, under its name. */
  control: { minPx: 260, itemPx: 140 },
  onlyControl: { minPx: 260, itemPx: 104 },
  /** A reading or switch; two side by side before the panel stays narrow. */
  tile: { minPx: ITEM_TILE_MIN_WIDTH_PX, minAcross: 2, itemPx: 112 },
  listRow: { minPx: 240, itemPx: 45, gapPx: 0, extraPx: 12 },
  /** A device with its state, under the line of totals. */
  deviceRow: { minPx: 240, itemPx: 48, gapPx: 4, extraPx: 52 },
  /** A dashboard's button. */
  menuButton: { minPx: 158, itemPx: 42, gapPx: 8, extraPx: 20 },
  /** A digital clock: its date is readable from this width; as tall as its drawing, without empty space. */
  digitalClock: { minPx: 220, itemPx: 112, noTaller: true },
  weather: { minPx: 260, itemPx: 185 },
  /** A month with dates on it, and the next days under it: names, or a table with its legend. */
  calendar: { minPx: 280, itemPx: 330 },
  /** A month without dates on it: wide enough for its title beside the month buttons. */
  calendarMonth: { minPx: 280, itemPx: 220 },
  calendarTable: { minPx: 280, itemPx: 400 },
  /** Energy: choices, then a chart for each source; the picture of the power now; a device with its bar. */
  energyUse: { minPx: 300, itemPx: 280, extraPx: 110 },
  energyLive: { minPx: 300, itemPx: 360 },
  energyRow: { minPx: 260, itemPx: 34, gapPx: 0, extraPx: 16 },
} as const;

/** More controls than this are a list on a narrow screen (each on its own would fill screens). */
const NARROW_MAX_CONTROLS = 3;

/**
 * Tiles or a list on a narrow screen, where the panel grows to fit either. Decided by the section's
 * width, never by the panel's own size (which follows from this choice).
 */
export function itemsOnNarrowScreen(opts: {
  count: number;
  /** Width of the whole section's grid. */
  rowPx: number;
  layout?: PanelAppearanceLayout;
  direction?: PanelItemDirection;
  /** Some items are controls with a level (lights, blinds …). */
  controls: boolean;
}): "tiles" | "list" {
  if (opts.count <= 1) return "tiles";
  if (opts.controls) return opts.count <= NARROW_MAX_CONTROLS ? "tiles" : "list";
  const fit = Math.max(1, Math.floor((opts.rowPx + ITEM_TILE_GAP_PX) / (ITEM_TILE_MIN_WIDTH_PX + ITEM_TILE_GAP_PX)));
  const across = panelItemGridColumnCount(opts.layout, opts.count, opts.direction, fit);
  // One row on a phone; a tablet has room for two.
  return opts.count <= across * (opts.rowPx >= 600 ? 2 : 1) ? "tiles" : "list";
}

export function itemTilesFit(opts: {
  count: number;
  width: number;
  height: number;
  direction?: PanelItemDirection;
}): boolean {
  const { count, width, height, direction = "across" } = opts;
  if (count <= 1) return true;
  if (width <= 0 || height <= 0) return true; // not measured yet
  const innerW = width - ITEM_GRID_PADDING_PX;
  const innerH = height - ITEM_GRID_PADDING_PX;
  const maxCols =
    direction === "down"
      ? 1
      : Math.max(1, Math.floor((innerW + ITEM_TILE_GAP_PX) / (ITEM_TILE_MIN_WIDTH_PX + ITEM_TILE_GAP_PX)));
  const cols = Math.min(count, maxCols);
  const rows = Math.ceil(count / cols);
  const needH = rows * ITEM_TILE_MIN_HEIGHT_PX + (rows - 1) * ITEM_TILE_GAP_PX;
  return needH <= innerH;
}
