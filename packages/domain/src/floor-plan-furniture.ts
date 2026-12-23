/**
 * Furniture on the floor plan: what each piece is called, how big it starts, and the blocks it is
 * drawn with (in 3D and from above). Blocks are given as parts of the piece's width and depth, so a
 * piece made bigger or smaller keeps its look; heights are in metres, kept under the low walls the
 * plan is drawn with.
 */
import type { FloorPlanFurniture, FloorPlanPoint, FurnitureKind } from "./floor-plan.js";

/** One block: x0, y0, x1, y1 as parts (0 to 1) of width and depth; how high it starts and how tall it is. */
type Block = { box: [number, number, number, number]; lift: number; height: number; colour: string; round?: number };
type Piece = { label: string; size: [number, number]; blocks: Block[] };

const WOOD = "#9b7653", DARK_WOOD = "#7d6a58", LINEN = "#f1ede6", WHITE = "#f5f6f7", FABRIC = "#6f7f8f", STEEL = "#d9dcdf";
const legs = (top: number, colour: string): Block[] =>
  ([[0, 0], [0.94, 0], [0, 0.9], [0.94, 0.9]] as const).map(([x, y]) => ({ box: [x, y, x + 0.06, y + 0.1], lift: 0, height: top, colour, round: 0.01 }));
const seat = (back: number, arms: number): Block[] => [
  { box: [0, back, 1, 1], lift: 0, height: 0.42, colour: FABRIC },
  { box: [0, 0, 1, back], lift: 0, height: 0.8, colour: FABRIC },
  { box: [0, back, arms, 1], lift: 0, height: 0.6, colour: FABRIC },
  { box: [1 - arms, back, 1, 1], lift: 0, height: 0.6, colour: FABRIC },
];
const bed = (): Block[] => [
  { box: [0, 0, 1, 1], lift: 0, height: 0.3, colour: DARK_WOOD },
  { box: [0, 0, 1, 0.04], lift: 0, height: 0.9, colour: DARK_WOOD, round: 0.02 },
  { box: [0.02, 0.05, 0.98, 0.99], lift: 0.3, height: 0.16, colour: LINEN },
  { box: [0.08, 0.07, 0.92, 0.2], lift: 0.46, height: 0.08, colour: WHITE },
  { box: [0.02, 0.45, 0.98, 0.99], lift: 0.46, height: 0.03, colour: "#b9c7d4" },
];

export const FURNITURE: Record<FurnitureKind, Piece> = {
  bed: { label: "Bed", size: [1.6, 2.0], blocks: bed() },
  "single-bed": { label: "Single bed", size: [0.9, 2.0], blocks: bed() },
  sofa: { label: "Sofa", size: [2.0, 0.9], blocks: seat(0.25, 0.08) },
  armchair: { label: "Armchair", size: [0.85, 0.85], blocks: seat(0.25, 0.16) },
  table: { label: "Table", size: [1.6, 0.9], blocks: [{ box: [0, 0, 1, 1], lift: 0.7, height: 0.05, colour: WOOD, round: 0.02 }, ...legs(0.7, WOOD)] },
  chair: {
    label: "Chair",
    size: [0.45, 0.45],
    blocks: [{ box: [0, 0, 1, 1], lift: 0.42, height: 0.05, colour: WOOD, round: 0.02 }, { box: [0, 0, 1, 0.12], lift: 0.47, height: 0.45, colour: WOOD, round: 0.02 }, ...legs(0.42, WOOD)],
  },
  desk: {
    label: "Desk",
    size: [1.4, 0.7],
    blocks: [
      { box: [0, 0, 1, 1], lift: 0.72, height: 0.04, colour: WOOD, round: 0.02 },
      { box: [0, 0, 0.04, 1], lift: 0, height: 0.72, colour: WOOD, round: 0.01 },
      { box: [0.96, 0, 1, 1], lift: 0, height: 0.72, colour: WOOD, round: 0.01 },
    ],
  },
  wardrobe: { label: "Wardrobe", size: [1.2, 0.6], blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 1.2, colour: "#c9b9a4" }] },
  cupboard: { label: "Cupboard", size: [1.6, 0.45], blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 0.8, colour: "#c9b9a4" }] },
  counter: {
    label: "Kitchen counter",
    size: [2.4, 0.6],
    blocks: [{ box: [0, 0.03, 1, 1], lift: 0, height: 0.86, colour: "#e8e4dc" }, { box: [0, 0, 1, 1], lift: 0.86, height: 0.04, colour: "#555b61", round: 0.01 }],
  },
  cooker: {
    label: "Cooker",
    size: [0.6, 0.6],
    blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 0.88, colour: STEEL }, { box: [0, 0, 1, 1], lift: 0.88, height: 0.02, colour: "#24272a", round: 0.01 }],
  },
  fridge: { label: "Fridge", size: [0.6, 0.65], blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 1.2, colour: "#eef0f2" }] },
  bath: {
    label: "Bath",
    size: [0.75, 1.7],
    blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 0.5, colour: WHITE, round: 0.08 }, { box: [0.1, 0.06, 0.9, 0.94], lift: 0.5, height: 0.01, colour: "#bfe3ef", round: 0.05 }],
  },
  shower: {
    label: "Shower",
    size: [0.9, 0.9],
    blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 0.06, colour: WHITE, round: 0.02 }, { box: [0, 0.97, 1, 1], lift: 0.06, height: 1.1, colour: "#bfe3ef", round: 0.005 }],
  },
  toilet: {
    label: "Toilet",
    size: [0.4, 0.65],
    blocks: [{ box: [0, 0, 1, 0.3], lift: 0, height: 0.8, colour: WHITE, round: 0.04 }, { box: [0.08, 0.3, 0.92, 1], lift: 0, height: 0.42, colour: WHITE, round: 0.12 }],
  },
  washbasin: {
    label: "Washbasin",
    size: [0.6, 0.45],
    blocks: [{ box: [0.4, 0, 0.6, 0.4], lift: 0, height: 0.8, colour: WHITE, round: 0.03 }, { box: [0, 0, 1, 1], lift: 0.8, height: 0.15, colour: WHITE, round: 0.06 }],
  },
  tv: {
    label: "TV",
    size: [1.4, 0.4],
    blocks: [{ box: [0, 0, 1, 1], lift: 0, height: 0.45, colour: "#3b3f44" }, { box: [0.05, 0.4, 0.95, 0.5], lift: 0.45, height: 0.55, colour: "#111316", round: 0.01 }],
  },
  car: {
    label: "Car",
    size: [1.8, 4.4],
    blocks: [{ box: [0, 0, 1, 1], lift: 0.15, height: 0.6, colour: "#5a7da8", round: 0.2 }, { box: [0.08, 0.3, 0.92, 0.75], lift: 0.75, height: 0.45, colour: "#9fb6cf", round: 0.15 }],
  },
  plant: {
    label: "Plant",
    size: [0.5, 0.5],
    blocks: [{ box: [0.2, 0.2, 0.8, 0.8], lift: 0, height: 0.35, colour: "#b5653f", round: 0.05 }, { box: [0, 0, 1, 1], lift: 0.35, height: 0.55, colour: "#5f8f4e", round: 0.25 }],
  },
};

/** The size a piece covers on the floor once turned: [across, down]. */
export function furnitureFootprint(f: Pick<FloorPlanFurniture, "size" | "turn">): [number, number] {
  return f.turn === 90 || f.turn === 270 ? [f.size[1], f.size[0]] : [f.size[0], f.size[1]];
}

/** The four corners a piece covers on the floor, in plan metres. */
export function furnitureCorners(f: Pick<FloorPlanFurniture, "at" | "size" | "turn">): FloorPlanPoint[] {
  const [w, d] = furnitureFootprint(f);
  const [x, y] = f.at;
  return [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]];
}

/** A block of a piece as it stands in the home: its middle, size, height and turn (radians). */
export type FurnitureBlock = { at: FloorPlanPoint; size: [number, number, number]; lift: number; colour: string; turn: number; round: number };

/** The blocks a placed piece is drawn with. The back of a piece (its first row, y near 0) faces "up" before turning. */
export function furnitureBlocks(f: FloorPlanFurniture): FurnitureBlock[] {
  const piece = FURNITURE[f.kind];
  const [w, d] = f.size;
  const turn = (f.turn * Math.PI) / 180;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return piece.blocks.map((b) => {
    const [x0, y0, x1, y1] = b.box;
    // middle of the block from the piece's middle, before turning
    const lx = ((x0 + x1) / 2 - 0.5) * w, ly = ((y0 + y1) / 2 - 0.5) * d;
    return {
      at: [f.at[0] + lx * cos - ly * sin, f.at[1] + lx * sin + ly * cos],
      size: [Math.max(0.02, (x1 - x0) * w), Math.max(0.02, (y1 - y0) * d), b.height],
      lift: b.lift,
      colour: b.colour,
      turn,
      round: b.round ?? 0.04,
    };
  });
}
