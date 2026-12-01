import type { Harmony } from "./scale";

/**
 * Ready-made themes: a starting point that sets style, colours, background and font together. Each
 * works in Light and Dark: picking one keeps the person's own Light / Dark / Auto choice.
 * Anything can be changed afterwards; the result is the person's own theme.
 */
export type ThemePreset = {
  id: string;
  label: string;
  description: string;
  lookId: string;
  primary: string;
  harmony: Harmony;
  /** Second colour (big readings) and third (small touches), chosen by hand (harmony "custom"). */
  second?: string;
  third?: string;
  /** The colour backgrounds, boxes and lines are tinted with; left out, the main colour. */
  tint?: string;
  gradientId: string;
  font: string;
};

/*
 * Ready-made themes (Rey 01/12/2026): nine colours spread round the colour wheel, and one without
 * colour (Graphite). Every theme has the same plain grey backgrounds (tint #7A7A7A): only buttons,
 * switches, lines and readings take its colours. Turquoise is the default for new homes.
 * Green, amber and red mean OK, Attention and Alarm everywhere, so:
 * - main colours that sit near them (Rose, Copper, Gold, Olive, Jade) are deeper shades, checked to stay apart;
 * - there is no bright green theme: bright green means OK;
 * - readings (second colour) come from the cool half of the wheel or pale tones, and each theme has
 *   its own, chosen together so no two themes' readings look alike (appearance.test.ts checks this);
 * - the third colour is a calmer neighbour, for small touches.
 */
export const THEME_PRESETS: ThemePreset[] = [
  { id: "turquoise", label: "Turquoise", description: "Bright turquoise on grey.", lookId: "standard", primary: "#08B5C8", harmony: "custom", second: "#818CF8", third: "#87B1D3", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "azure", label: "Azure", description: "Clear sky blue on grey.", lookId: "standard", primary: "#2F7EF2", harmony: "custom", second: "#E879F9", third: "#A38BE1", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "violet", label: "Violet", description: "Blue-purple on grey.", lookId: "standard", primary: "#7C5CF5", harmony: "custom", second: "#22D3EE", third: "#C57BC3", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "magenta", label: "Magenta", description: "Bold pink-purple on grey.", lookId: "standard", primary: "#D946EF", harmony: "custom", second: "#0EA5E9", third: "#9283EE", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "rose", label: "Rose", description: "Raspberry pink on grey.", lookId: "standard", primary: "#E11D74", harmony: "custom", second: "#DDD6FE", third: "#AC67A5", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "copper", label: "Copper", description: "Deep red-orange on grey.", lookId: "standard", primary: "#C2410C", harmony: "custom", second: "#C084FC", third: "#F9A8D4", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "gold", label: "Gold", description: "Dark gold on grey.", lookId: "standard", primary: "#94800A", harmony: "custom", second: "#BAE6FD", third: "#7FA3B8", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "olive", label: "Olive", description: "Deep yellow-green on grey.", lookId: "standard", primary: "#5E7D0A", harmony: "custom", second: "#CCF5EE", third: "#4D9479", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "jade", label: "Jade", description: "Deep green on grey.", lookId: "standard", primary: "#0F8A5F", harmony: "custom", second: "#60A5FA", third: "#5BADAE", tint: "#7A7A7A", gradientId: "none", font: "inter" },
  { id: "graphite", label: "Graphite", description: "Black, white and grey. No colour, nothing to distract.", lookId: "standard", primary: "#52525B", harmony: "custom", second: "#F4F4F5", third: "#A1A1AA", tint: "#7A7A7A", gradientId: "none", font: "inter" },
];

/** The theme new homes and new accounts start with (the API's default in auth/theme-prefs.ts matches it). */
export const DEFAULT_THEME_PRESET_ID = "turquoise";
