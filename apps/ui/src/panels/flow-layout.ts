/**
 * Adaptive dashboard layout. A dashboard is arranged 10 (or 8) squares wide; the saved `x` and `w`
 * are in steps, six to a square (60 or 48 across), `y` and `h` in squares. Every `cols` and
 * `design` below counts steps. Each screen gets as many readable squares across as fit:
 * - wide enough for the arrangement (laptop and up): shown exactly as arranged, gaps included;
 * - narrower (tablet, phone): panels flow in the arranged order (top-to-bottom, then
 *   left-to-right) into the first free spot, wide panels shrinking to the screen width, and every
 *   panel as wide and as tall as its items need to be read and pressed (PanelItems).
 * The saved data keeps its old meaning, so older versions still read it.
 */
import type { Layout } from "react-grid-layout";
import { GRID_STEPS_PER_SQUARE } from "@nexternel/domain";

/** Steps in a square. */
export const STEPS = GRID_STEPS_PER_SQUARE;

/** Readable square size the column count aims for (px), and the gap between squares. */
export const FLOW_CELL_TARGET_PX = 96;
export const FLOW_CELL_GAP_PX = 16;
export const FLOW_MIN_COLS = 4;
export const FLOW_MAX_COLS = 24;
/** Squares the square-size limits are measured against (dashboards used to be 12 squares wide). */
export const REFERENCE_SQUARES = 12;
/** Width of the grid dashboards are arranged on (and saved in), in steps: 5 standard panels across. */
export const DESIGN_COLS = 10 * STEPS;

/** Columns for a section width: as many readable squares as fit, an even number, 4–24. */
export function flowColumnsForWidth(widthPx: number): number {
  if (widthPx <= 0) return 12;
  const fit = Math.floor((widthPx + FLOW_CELL_GAP_PX) / (FLOW_CELL_TARGET_PX + FLOW_CELL_GAP_PX));
  const even = fit - (fit % 2);
  return Math.min(FLOW_MAX_COLS, Math.max(FLOW_MIN_COLS, even));
}

export type FlowPanel = {
  i: string;
  /** Saved position — used only for order. */
  x: number;
  y: number;
  /** Saved shape in squares. */
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  /** The room its items need on a narrow screen (charts, controls, list rows, cameras). */
  items?: PanelItems;
  /**
   * The content is one drawing that reads well small (a gauge): on a narrow screen it takes half
   * the row instead of the whole row, so two sit side by side.
   */
  compact?: boolean;
};

/** The room a panel's items need, as the panel told the dashboard (lib/panel-items-context.ts). */
export type PanelItems = {
  count: number;
  /** Side by side as arranged. */
  across: number;
  /** Narrowest one item can be and still be read and pressed (px). */
  minPx: number;
  /** At least this many side by side: a narrower panel gets wider first (1 when left out). */
  minAcross?: number;
  /** Height of one item (px) … */
  itemPx?: number;
  /** … or its shape, width over height (16/9 for a camera). */
  aspect?: number;
  /** Space between items (px). */
  gapPx?: number;
  /** Height besides the items: padding, a line of totals (px). */
  extraPx?: number;
  /** The panel is only as tall as its items, also when it was arranged taller (one drawing, like a clock). */
  noTaller?: boolean;
};

/** The screen a section is shown on. */
export type FlowScreen = {
  /** Width of the section's grid. */
  widthPx: number;
  /** Height of one square. */
  squarePx: number;
  /** What a panel's frame (and title) takes from its width and height. */
  chrome: { x: number; y: number };
};

const ITEM_GAP_PX = 8;
/** An item's name and area lines above its picture (a panel's only item has none: the panel's title names it). */
const ITEM_NAME_PX = 56;

/** A panel's width in px when it is `w` of `cols` steps wide. */
function panelPx(w: number, cols: number, screen: FlowScreen): number {
  return (w / cols) * (screen.widthPx + FLOW_CELL_GAP_PX) - FLOW_CELL_GAP_PX;
}

/** How many items sit side by side in a panel `w` steps wide: as arranged, fewer when too narrow. */
export function itemsAcross(items: PanelItems, w: number, cols: number, screen: FlowScreen): number {
  const gap = items.gapPx ?? ITEM_GAP_PX;
  const fit = Math.floor((panelPx(w, cols, screen) - screen.chrome.x + gap) / (items.minPx + gap));
  return Math.max(1, Math.min(items.across, items.count, fit));
}

/**
 * On narrow screens a square's height is counted in quarters, so a panel is only as tall as its items
 * need. Four of these rows with their gaps are exactly one square with its gap.
 */
export const FLOW_ROW_PARTS = 4;
export function flowRowHeight(squarePx: number): number {
  return (squarePx + FLOW_CELL_GAP_PX) / FLOW_ROW_PARTS - FLOW_CELL_GAP_PX;
}

/** Panels in display order: saved rows top to bottom, then left to right. */
export function flowOrder<T extends Pick<FlowPanel, "x" | "y">>(panels: readonly T[]): T[] {
  return panels
    .map((p, index) => ({ p, index }))
    .sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x || a.index - b.index)
    .map(({ p }) => p);
}

/** Narrowest panel the grid allows (2 squares, in steps); a gap narrower than this can never be filled. */
export const FLOW_MIN_PANEL_W = 2 * STEPS;

/**
 * Shape on a screen with `cols` steps across (height in squares; quarters when items decide it).
 * - Wider than the screen: full width, same proportions.
 * - Narrow screens only: when the space left beside the panel is too narrow for any panel
 *   (a 3-wide chart on a 4-wide phone), it takes the whole row, same proportions.
 * - Narrow screens: a compact panel (a gauge) wider than half the row takes half the row, so two sit side by side.
 *   Otherwise it keeps its shape, so its tiles stay the size of every other panel's.
 * - Narrow screens: a panel that said what its items need gets wider until one fits, and as tall as all of them.
 * Never shorter than the panel's minimum, or 2 squares.
 */
export function flowShape(panel: FlowPanel, cols: number, design = DESIGN_COLS, screen?: FlowScreen): { w: number; h: number } {
  const shape = flowShapeByProportion(panel, cols, design);
  const { items } = panel;
  if (!items || items.count <= 0 || !screen || cols >= design) return shape;

  const gap = items.gapPx ?? ITEM_GAP_PX;
  const side = Math.min(items.minAcross ?? 1, items.count);
  const needPx = side * items.minPx + (side - 1) * gap + screen.chrome.x;
  let w = shape.w;
  while (w < cols && panelPx(w, cols, screen) < needPx) w = Math.min(cols, w + STEPS);
  if (w !== shape.w && cols - w < FLOW_MIN_PANEL_W) w = cols;

  const across = itemsAcross(items, w, cols, screen);
  const rows = Math.ceil(items.count / across);
  const itemW = (panelPx(w, cols, screen) - screen.chrome.x - (across - 1) * gap) / across;
  const itemH = items.aspect ? itemW / items.aspect + (items.count > 1 ? ITEM_NAME_PX : 0) : items.itemPx ?? 0;
  const px = screen.chrome.y + (items.extraPx ?? 0) + rows * itemH + (rows - 1) * gap;
  const pitch = screen.squarePx + FLOW_CELL_GAP_PX;
  const needed = Math.ceil(((px + FLOW_CELL_GAP_PX) / pitch) * FLOW_ROW_PARTS) / FLOW_ROW_PARTS;
  // Pictures keep their own shape: a panel squeezed to the screen's width is as tall as they are.
  const least = items.noTaller || (items.aspect && panel.w > cols) ? Math.max(panel.minH ?? 1, 2) : shape.h;
  return { w, h: Math.max(needed, least) };
}

function flowShapeByProportion(panel: FlowPanel, cols: number, design: number): { w: number; h: number } {
  const tooWide = panel.w > cols;
  const strandedGap = cols < design && panel.w < cols && cols - panel.w < FLOW_MIN_PANEL_W;
  const half = Math.floor(cols / 2 / STEPS) * STEPS;
  if (panel.compact && cols < design && half >= FLOW_MIN_PANEL_W && half >= (panel.minW ?? 1) && half < panel.w) {
    // A gauge is never wider than half the row on a narrow screen (also one that fits the row exactly),
    // same proportions: two gauges side by side instead of one the whole screen wide.
    return { w: half, h: Math.max(Math.round((panel.h * half) / panel.w), panel.minH ?? 1, 2) };
  }
  if (!tooWide && !strandedGap) return { w: Math.max(1, panel.w), h: panel.h };
  const w = cols;
  const scaled = Math.round((panel.h * w) / panel.w);
  // Squeezed onto a narrow screen: never lower than it was, up to 2 squares (a half-height panel stays half height).
  return { w, h: Math.max(scaled, panel.minH ?? 1, Math.min(panel.h, 2)) };
}

/** True when every panel sits at its saved place inside `cols` steps without overlapping. */
function savedArrangementFits(panels: readonly FlowPanel[], cols: number, design = DESIGN_COLS): boolean {
  if (cols < design) return false;
  const cells = new Set<string>();
  for (const p of panels) {
    if (p.x < 0 || p.y < 0 || p.x + p.w > cols) return false;
    for (let r = p.y; r < p.y + p.h; r++)
      for (let c = p.x; c < p.x + p.w; c++) {
        const key = `${r}:${c}`;
        if (cells.has(key)) return false;
        cells.add(key);
      }
  }
  return true;
}

function withLimits(panel: FlowPanel, cols: number, place: { x: number; y: number; w: number; h: number }, parts = 1): Layout {
  return {
    i: panel.i,
    ...place,
    minW: Math.min(panel.minW ?? 1, cols),
    minH: panel.minH && panel.minH * parts,
    maxW: Math.min(panel.maxW ?? cols, cols),
    maxH: panel.maxH && panel.maxH * parts,
  };
}

/** Place panels in order, each at the first spot (top row first, then leftmost) where it fits. */
function packInOrder(panels: readonly FlowPanel[], cols: number, design = DESIGN_COLS, screen?: FlowScreen): Layout[] {
  const parts = screen && cols < design ? FLOW_ROW_PARTS : 1;
  const rows: boolean[][] = [];
  const free = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) {
      const row = rows[r];
      if (!row) continue;
      for (let c = x; c < x + w; c++) if (row[c]) return false;
    }
    return true;
  };
  const take = (x: number, y: number, w: number, h: number) => {
    for (let r = y; r < y + h; r++) {
      const row = (rows[r] ??= []);
      for (let c = x; c < x + w; c++) row[c] = true;
    }
  };
  return flowOrder(panels).map((panel) => {
    const shape = flowShape(panel, cols, design, screen);
    const w = shape.w;
    const h = Math.round(shape.h * parts);
    let x = 0;
    let y = 0;
    search: for (y = 0; ; y++) {
      for (x = 0; x + w <= cols; x++) {
        if (free(x, y, w, h)) break search;
      }
    }
    take(x, y, w, h);
    return withLimits(panel, cols, { x, y, w, h }, parts);
  });
}

/**
 * Layout for a screen `cols` steps wide (see the module note). With `screen`, a narrow screen's
 * heights are in quarter squares (draw them with {@link flowRowHeight}).
 */
export function flowLayout(panels: readonly FlowPanel[], cols: number, design = DESIGN_COLS, screen?: FlowScreen): Layout[] {
  if (savedArrangementFits(panels, cols, design)) {
    return panels.map((p) => withLimits(p, cols, { x: p.x, y: p.y, w: p.w, h: p.h }));
  }
  return packInOrder(panels, cols, design, screen);
}

/**
 * A dashboard's arrangement for a new number of columns (panels across): same order and
 * shapes, wide panels narrowed to the new width, packed from the top left.
 */
export function rearrangeForColumns(panels: readonly FlowPanel[], cols: number): Layout[] {
  return packInOrder(
    panels.map((p) => ({ ...p, w: Math.min(p.w, cols) })),
    cols,
    cols
  );
}

/** Panels in a row choices for a dashboard `cols` steps wide: the counts that split it evenly. */
export function panelsPerRowChoices(cols: number): number[] {
  return [2, 3, 4, 5, 6].filter((n) => cols % n === 0);
}

/** How many panels per row a section already has when all are one even width; otherwise null. */
export function currentPanelsPerRow(panels: readonly Pick<FlowPanel, "w">[], cols: number): number | null {
  const widths = new Set(panels.map((p) => p.w));
  if (widths.size !== 1) return null;
  const w = panels[0]!.w;
  return cols % w === 0 && panelsPerRowChoices(cols).includes(cols / w) ? cols / w : null;
}

/** Every panel the same width, `perRow` to a row, in their order; heights are kept. */
export function arrangeInRows(panels: readonly FlowPanel[], perRow: number, cols: number): Layout[] {
  const w = Math.floor(cols / perRow);
  return packInOrder(
    panels.map((p) => ({ ...p, w })),
    cols,
    cols
  );
}

/**
 * What to save after an edit on a screen `cols` steps wide. Shapes stay as saved except
 * the one panel the operator resized.
 * - Wide screen: save positions as the operator left them.
 * - Narrow screen: only the order changed; rebuild the full-width arrangement in that order,
 *   so a rearrangement on a phone never turns the laptop layout into a phone layout.
 */
export function flowCommit(
  saved: readonly FlowPanel[],
  edited: readonly Layout[],
  resizedId: string | null,
  cols: number,
  design = DESIGN_COLS
): Layout[] {
  const byId = new Map(saved.map((p) => [p.i, p]));
  const shaped = edited.map((item) => {
    const original = byId.get(item.i);
    if (!original || item.i === resizedId) return { ...item };
    return { ...item, w: original.w, h: original.h };
  });
  if (cols >= design) return shaped;
  const ordered: FlowPanel[] = shaped.map((item) => ({
    i: item.i,
    x: item.x,
    y: item.y,
    w: Math.min(item.w, design),
    h: item.h,
    minW: byId.get(item.i)?.minW,
    minH: byId.get(item.i)?.minH,
  }));
  return packInOrder(ordered, design, design);
}

/**
 * Widest a dashboard grows (px, its sections together); wider screens (side menu folded, zoomed out,
 * big monitors) show it centred. Panels fill the sections inside it, so this one limit also keeps
 * squares from getting oversized (about 128 px at 12 across with the plain Look's frame), whatever
 * room a Look's frame takes.
 */
export const DASHBOARD_MAX_WIDTH_PX = 1760;
/**
 * Smallest square at which the arrangement is still shown exactly as made (px, for 12 squares across;
 * fewer squares across need proportionally bigger ones).
 * Any section about 850 px wide or more qualifies (small desk and wall screens such as
 * 1024 × 768, also with a Look's frame room); only tablets in portrait and phones flow.
 * Text stays readable at this size: dial and chart text has its own minimum (MIN_CHART_FONT).
 */
export const DESIGN_MIN_CELL_PX = 56;

/**
 * Grid geometry for a section `widthPx` wide, `design` steps across; `cols` comes back in steps.
 * Wide enough for its squares at {@link DESIGN_MIN_CELL_PX}: the arrangement exactly
 * as made, filling the width (the dashboard itself stops at {@link DASHBOARD_MAX_WIDTH_PX}).
 * Narrower: fewer squares, each still at least that size (an even number, at least 4), panels flowed
 * in order, full width.
 * `rowHeight` is one square (heights are counted in squares).
 */
export function flowGridForWidth(
  widthPx: number,
  design = DESIGN_COLS,
  /** The least a row may be (the Look's panel frame and title row plus room for content). */
  minRowPx = 0
): { cols: number; gridWidth: number; rowHeight: number } {
  const g = flowGridForWidthOnly(widthPx, design);
  return { ...g, rowHeight: Math.max(g.rowHeight, minRowPx) };
}

function flowGridForWidthOnly(widthPx: number, design: number): { cols: number; gridWidth: number; rowHeight: number } {
  if (widthPx <= 0) return { cols: design, gridWidth: 0, rowHeight: 56 };
  const squares = design / STEPS;
  // Fewer squares = bigger squares (the smallest readable square scales with them).
  const k = REFERENCE_SQUARES / squares;
  const designCell = (widthPx + FLOW_CELL_GAP_PX) / squares - FLOW_CELL_GAP_PX;
  if (designCell < DESIGN_MIN_CELL_PX * k) {
    // As many squares as fit at the same readable size the arrangement itself needs, so a screen
    // just too narrow for it loses a square or two, not half of them (an upright tablet used to get
    // 4 squares of about 190 px: every panel the full width and huge).
    const fit = Math.floor((widthPx + FLOW_CELL_GAP_PX) / (DESIGN_MIN_CELL_PX * k + FLOW_CELL_GAP_PX));
    const across = Math.min(Math.max(FLOW_MIN_COLS, fit - (fit % 2)), squares - 2);
    return { cols: across * STEPS, gridWidth: widthPx, rowHeight: widthPx / across };
  }
  return { cols: design, gridWidth: widthPx, rowHeight: widthPx / squares };
}
