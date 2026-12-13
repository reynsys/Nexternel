/**
 * The Radio's equaliser: five bands and the ready-made settings (Rey's list, 13/12/2026).
 * Gains are in dB, −12 to +12, for Deep bass, Bass, Middle, Upper middle, Treble.
 */
export const EQ_BANDS = [
  { label: "Deep bass", hz: 60, type: "lowshelf" },
  { label: "Bass", hz: 230, type: "peaking" },
  { label: "Middle", hz: 910, type: "peaking" },
  { label: "Upper middle", hz: 3600, type: "peaking" },
  { label: "Treble", hz: 14000, type: "highshelf" },
] as const satisfies readonly { label: string; hz: number; type: BiquadFilterType }[];

export const EQ_LIMIT = 12;

export const EQ_PRESETS: readonly { name: string; gains: readonly number[] }[] = [
  { name: "Normal", gains: [0, 0, 0, 0, 0] },
  { name: "Classical", gains: [4, 3, 0, 2, 3] },
  { name: "Dance", gains: [6, 4, 0, 2, 3] },
  { name: "Heavy Metal", gains: [5, 1, -2, 3, 5] },
  { name: "Hip-Hop", gains: [6, 4, 0, 1, 2] },
  { name: "Jazz", gains: [3, 2, -1, 2, 4] },
  { name: "Pop", gains: [-1, 2, 4, 2, -1] },
  { name: "Rock", gains: [5, 2, -2, 2, 5] },
  { name: "Acoustic", gains: [3, 2, 1, 2, 3] },
  { name: "Vocal Boost", gains: [-2, -1, 4, 3, 0] },
  { name: "Bass Boost", gains: [7, 4, 0, 0, 0] },
  { name: "Treble Boost", gains: [0, 0, 0, 4, 7] },
  { name: "Deep House", gains: [6, 3, -1, 1, 3] },
  { name: "EDM", gains: [6, 3, -1, 2, 5] },
  { name: "R&B", gains: [5, 4, 0, 1, 3] },
  { name: "Dream", gains: [2, 1, 0, 3, 5] },
  { name: "Podcast", gains: [-3, 0, 4, 3, -1] },
  { name: "Reggae", gains: [4, 1, -1, 2, 2] },
  { name: "Country", gains: [2, 1, 2, 3, 2] },
  { name: "K-Pop", gains: [2, 3, 1, 3, 4] },
];

export const sameGains = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 0.05);

/** Five gains within the limits (anything else: flat). */
export function cleanGains(value: unknown): number[] {
  if (!Array.isArray(value) || value.length !== EQ_BANDS.length) return [0, 0, 0, 0, 0];
  return value.map((v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, v)) * 10) / 10 : 0));
}
