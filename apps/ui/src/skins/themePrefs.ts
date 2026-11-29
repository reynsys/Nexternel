/** Browser prefs for theme / appearance. */

import {
  GRADIENT_NONE_ID,
  getGradientPalette,
  mixHexColors,
} from "./gradientPalettes";
import {
  normalizeEffectAmount,
  normalizeEffectColour,
  normalizeEffectId,
  normalizeEffectSpeed,
  type BackgroundEffectId,
  type EffectColour,
} from "./effects/catalog";
import { lookIdFromPrefs } from "../lib/look-choice";
import { resolveLook } from "./looks/registry";
import { normalizeWallPrefs, type WallPrefs } from "../lib/display-mode";
import { normalizeRoomNav, type PhoneRoomNav, type RoomNav } from "../lib/room-nav";
import { HARMONIES, type Harmony } from "../lib/appearance/scale";
import { THEME_PRESETS } from "../lib/appearance/presets";

export function normalizeHarmony(raw: unknown): Harmony {
  return HARMONIES.some((h) => h.id === raw) ? (raw as Harmony) : "split";
}

export const THEME_PREFS_KEY = "nexternel.themePrefs";

export type ThemeMode = "light" | "dark";

export type ThemePrefs = {
  /** Light or dark (when autoMode is on: the device's choice last seen; the page follows the device). */
  mode: ThemeMode;
  /** Follow the device's light / dark setting. */
  autoMode?: boolean;
  /** Main colour (hex): buttons, chosen items, focus. */
  primary: string;
  /** How the second and third colours are found from the main one (lib/appearance/scale.ts). */
  harmony?: Harmony;
  /** Second and third colours chosen by hand (used when harmony is "custom"). */
  second?: string;
  third?: string;
  /** The colour backgrounds, boxes and lines are tinted with (a ready-made theme's); left out, the main colour. */
  tint?: string;
  /** Layout skin id (also kept in localStorage for offline boot) */
  skinId?: string;
  /** The dashboard's Look (Standard, Glass, or an installed Look pack). See skins/looks. */
  lookId?: string;
  /** The Look's moving decorations on (default) or off. Each panel can override it. */
  motion?: boolean;
  /** The chosen font (lib/appearance/fonts.ts, or one of the Look's own); unset = the Look's first font, or Inter. */
  lookFont?: string;
  /** The chosen button style of a Look that offers several (id); unset = the Look's first. */
  lookButtons?: string;
  /** Where the room menu sits (lib/room-nav.ts). */
  roomNav?: RoomNav;
  /** A phone's own room menu (lib/room-nav.ts); kept on the phone only, with its own Appearance. */
  phoneRoomNav?: PhoneRoomNav;
  /** Size of all text in per cent (see TEXT_SIZES). */
  textSize?: number;
  /**
   * Page gradient background id (`none` = solid theme background).
   * See gradientPalettes.ts
   */
  gradientId?: string;
  /**
   * Solid light/dark panels (true) or frosted glass over the background (false).
   * Follows the Look (withLook / normalizeThemePrefs); kept for older servers and backups.
   */
  solidContentPanels?: boolean;
  /** Animated background effect (`off` = none). See effects/catalog.ts */
  effectId?: BackgroundEffectId;
  effectAmount?: number;
  effectSpeed?: number;
  effectColour?: EffectColour;
  /** How status lights look by default (each panel can choose its own). */
  statusLight?: StatusLightPrefs;
  /** The notification bell: when it shows and where. */
  bell?: BellPrefs;
  /** This account on a wall display (Display mode), set in Users → Edit → Wall display. */
  wall?: WallPrefs;
};

export type BellPrefs = { show: "always" | "new" | "never"; position: "menu" | "menu-bottom" | "top" };

export const DEFAULT_BELL_PREFS: BellPrefs = { show: "always", position: "menu" };

export function normalizeBellPrefs(raw: unknown): BellPrefs {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    show: o.show === "new" || o.show === "never" ? o.show : "always",
    position: o.position === "top" || o.position === "menu-bottom" ? o.position : "menu",
  };
}

export type StatusLightPrefs = {
  style: "pill" | "bar" | "dots" | "glow" | "off";
  position: "title" | "reading";
  blink: boolean;
  colours: { ok: string; watch: string; alert: string };
};

export const DEFAULT_STATUS_LIGHT_PREFS: StatusLightPrefs = {
  style: "pill",
  position: "title",
  blink: true,
  colours: { ok: "#2FBF71", watch: "#F0A12F", alert: "#EF4D4D" },
};

export function normalizeStatusLightPrefs(raw: unknown): StatusLightPrefs {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const c = (o.colours && typeof o.colours === "object" ? o.colours : {}) as Record<string, unknown>;
  const d = DEFAULT_STATUS_LIGHT_PREFS;
  const hex = (v: unknown, fallback: string) => (typeof v === "string" ? normalizeAccentHex(v) : null) ?? fallback;
  return {
    style: ["pill", "bar", "dots", "glow", "off"].includes(o.style as string)
      ? (o.style as StatusLightPrefs["style"])
      : d.style,
    position: o.position === "reading" ? "reading" : "title",
    blink: typeof o.blink === "boolean" ? o.blink : d.blink,
    colours: { ok: hex(c.ok, d.colours.ok), watch: hex(c.watch, d.colours.watch), alert: hex(c.alert, d.colours.alert) },
  };
}

/** Solid accent swatches — kept as flat colours (MUI primary needs one hex). */
export const PRIMARY_SWATCHES: { id: string; label: string; color: string }[] = [
  // Blues
  { id: "blue", label: "Blue", color: "#1A73E8" },
  { id: "info", label: "Sky", color: "#49a3f1" },
  { id: "azure", label: "Azure", color: "#0288D1" },
  { id: "navy", label: "Navy", color: "#1B3A4B" },
  { id: "indigo", label: "Indigo", color: "#3F51B5" },
  // Teals / greens
  { id: "teal", label: "Teal", color: "#00897B" },
  { id: "cyan", label: "Cyan", color: "#00ACC1" },
  { id: "success", label: "Green", color: "#66BB6A" },
  { id: "forest", label: "Forest", color: "#2E7D32" },
  { id: "lime", label: "Lime", color: "#9CCC65" },
  // Warm
  { id: "warning", label: "Amber", color: "#FFA726" },
  { id: "orange", label: "Orange", color: "#FB8C00" },
  { id: "deep-orange", label: "Deep orange", color: "#F4511E" },
  { id: "coral", label: "Coral", color: "#FF6F61" },
  { id: "error", label: "Red", color: "#EF5350" },
  { id: "crimson", label: "Crimson", color: "#C62828" },
  // Purples / pinks
  { id: "purple", label: "Purple", color: "#8E24AA" },
  { id: "violet", label: "Violet", color: "#7E57C2" },
  { id: "pink", label: "Pink", color: "#EC407A" },
  { id: "magenta", label: "Magenta", color: "#D81B60" },
  // Neutrals
  { id: "dark", label: "Slate", color: "#344767" },
  { id: "charcoal", label: "Charcoal", color: "#37474F" },
  { id: "brown", label: "Brown", color: "#8D6E63" },
  { id: "gold", label: "Gold", color: "#C9A227" },
];

/** New homes and new accounts start with Nexternel's own theme. */
const NEXTERNEL_THEME = THEME_PRESETS.find((p) => p.id === "nexternel")!;

export const DEFAULT_THEME_PREFS: ThemePrefs = {
  mode: "dark",
  primary: NEXTERNEL_THEME.primary,
  harmony: NEXTERNEL_THEME.harmony,
  second: NEXTERNEL_THEME.second,
  third: NEXTERNEL_THEME.third,
  tint: NEXTERNEL_THEME.tint,
  skinId: "mui-dashboard",
  lookId: "standard",
  motion: true,
  textSize: 100,
  gradientId: GRADIENT_NONE_ID,
  solidContentPanels: true,
  effectId: "off",
  effectAmount: 1,
  effectSpeed: 1,
  effectColour: "white",
  statusLight: DEFAULT_STATUS_LIGHT_PREFS,
  bell: DEFAULT_BELL_PREFS,
};

const HEX6 = /^#[0-9A-Fa-f]{6}$/;

export function isValidAccentHex(value: string): boolean {
  return HEX6.test(value.trim());
}

export function normalizeAccentHex(value: string): string | null {
  let v = value.trim();
  if (!v.startsWith("#")) v = `#${v}`;
  if (/^#[0-9A-Fa-f]{3}$/.test(v)) {
    const r = v[1]!;
    const g = v[2]!;
    const b = v[3]!;
    v = `#${r}${r}${g}${g}${b}${b}`;
  }
  return isValidAccentHex(v) ? v.toUpperCase() : null;
}

/** Solid accent taken from the active page gradient (start / mid / end). */
export function accentFromGradient(
  gradientId: string | null | undefined,
  which: "from" | "to" | "mid" = "from"
): string | null {
  const p = getGradientPalette(gradientId);
  if (!p) return null;
  if (which === "from") return p.from.toUpperCase();
  if (which === "to") return p.to.toUpperCase();
  return mixHexColors(p.from, p.to).toUpperCase();
}

export function normalizeThemePrefs(raw: unknown): ThemePrefs {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_THEME_PREFS };
  }
  const parsed = raw as Partial<ThemePrefs>;
  const gradientRaw =
    typeof parsed.gradientId === "string" ? parsed.gradientId.trim() : GRADIENT_NONE_ID;
  const gradientId =
    !gradientRaw || gradientRaw === GRADIENT_NONE_ID
      ? GRADIENT_NONE_ID
      : getGradientPalette(gradientRaw) || gradientRaw === "mine-glow" || gradientRaw === "mine-gradient"
        ? gradientRaw
        : GRADIENT_NONE_ID;

  const primaryRaw =
    typeof parsed.primary === "string" ? normalizeAccentHex(parsed.primary) : null;

  const effectId = normalizeEffectId(parsed.effectId);
  const lookId = lookIdFromPrefs({
    lookId: parsed.lookId,
    solidContentPanels: parsed.solidContentPanels,
    backdrop: gradientId !== GRADIENT_NONE_ID || effectId !== "off",
  });

  const second = typeof parsed.second === "string" ? normalizeAccentHex(parsed.second) : null;
  const third = typeof parsed.third === "string" ? normalizeAccentHex(parsed.third) : null;
  const tint = typeof parsed.tint === "string" ? normalizeAccentHex(parsed.tint) : null;
  return {
    mode: parsed.mode === "light" ? "light" : "dark",
    ...(parsed.autoMode === true ? { autoMode: true } : {}),
    // No main colour saved: the whole default colour set (main, harmony, second, third, tint) together.
    ...(primaryRaw
      ? {
          primary: primaryRaw,
          harmony: normalizeHarmony(parsed.harmony),
          ...(second ? { second } : {}),
          ...(third ? { third } : {}),
          ...(tint ? { tint } : {}),
        }
      : {
          primary: DEFAULT_THEME_PREFS.primary,
          harmony: DEFAULT_THEME_PREFS.harmony!,
          second: DEFAULT_THEME_PREFS.second,
          third: DEFAULT_THEME_PREFS.third,
          tint: DEFAULT_THEME_PREFS.tint,
        }),
    skinId:
      typeof parsed.skinId === "string" && parsed.skinId.trim()
        ? parsed.skinId.trim()
        : DEFAULT_THEME_PREFS.skinId,
    lookId,
    motion: parsed.motion !== false,
    textSize: normalizeTextSize(parsed.textSize),
    roomNav: normalizeRoomNav(parsed.roomNav),
    ...(parsed.phoneRoomNav === "row" ? { phoneRoomNav: "row" as const } : {}),
    ...(typeof parsed.lookFont === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(parsed.lookFont) ? { lookFont: parsed.lookFont } : {}),
    ...(typeof parsed.lookButtons === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(parsed.lookButtons) ? { lookButtons: parsed.lookButtons } : {}),
    gradientId,
    solidContentPanels: !resolveLook(lookId).frosted,
    effectId,
    effectAmount: normalizeEffectAmount(parsed.effectAmount),
    effectSpeed: normalizeEffectSpeed(parsed.effectSpeed),
    effectColour: normalizeEffectColour(parsed.effectColour),
    statusLight: normalizeStatusLightPrefs(parsed.statusLight),
    bell: normalizeBellPrefs(parsed.bell),
    wall: normalizeWallPrefs(parsed.wall),
  };
}

/**
 * Choose a Look. A Look with a background of its own brings it along when the page has none,
 * and panels turn frosted or solid with it.
 */
/** Text sizes offered in Settings → Appearance, in per cent of normal. */
export const TEXT_SIZES = [
  { value: 90, label: "Smaller" },
  { value: 100, label: "Normal" },
  { value: 110, label: "Larger" },
  { value: 125, label: "Largest" },
] as const;

export function normalizeTextSize(raw: unknown): number {
  return TEXT_SIZES.some((s) => s.value === raw) ? (raw as number) : 100;
}

export function withLook(prefs: ThemePrefs, lookId: string): ThemePrefs {
  const look = resolveLook(lookId);
  const plain =
    (!prefs.gradientId || prefs.gradientId === GRADIENT_NONE_ID) && (!prefs.effectId || prefs.effectId === "off");
  return {
    ...prefs,
    lookId,
    solidContentPanels: !look.frosted,
    ...(plain && look.defaultBackground ? { gradientId: look.defaultBackground } : {}),
  };
}

export function getThemePrefs(): ThemePrefs {
  try {
    const raw = localStorage.getItem(THEME_PREFS_KEY);
    if (!raw) return { ...DEFAULT_THEME_PREFS };
    return normalizeThemePrefs(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_THEME_PREFS };
  }
}

export function setThemePrefs(prefs: ThemePrefs): void {
  localStorage.setItem(THEME_PREFS_KEY, JSON.stringify(prefs));
}

/** A phone's own Appearance (lib/phone-screen.ts): kept on the phone only, never sent to the account. */
const PHONE_LOOK_KEY = "nexternel_phone_look";

export function getPhoneLook(): ThemePrefs | null {
  try {
    const raw = localStorage.getItem(PHONE_LOOK_KEY);
    return raw ? normalizeThemePrefs(JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function setPhoneLook(prefs: ThemePrefs | null): void {
  try {
    if (prefs) localStorage.setItem(PHONE_LOOK_KEY, JSON.stringify(prefs));
    else localStorage.removeItem(PHONE_LOOK_KEY);
  } catch {
    /* private window: the phone simply follows the account */
  }
}

/** Shape stored on the user account / sent to API. */
export function toAccountThemePrefs(prefs: ThemePrefs, skinId: string) {
  return {
    mode: prefs.mode,
    ...(prefs.autoMode ? { autoMode: true } : {}),
    primary: prefs.primary,
    harmony: normalizeHarmony(prefs.harmony),
    ...(prefs.second ? { second: prefs.second } : {}),
    ...(prefs.third ? { third: prefs.third } : {}),
    ...(prefs.tint ? { tint: prefs.tint } : {}),
    skinId: prefs.skinId ?? skinId,
    lookId: prefs.lookId ?? "standard",
    motion: prefs.motion !== false,
    ...(prefs.lookFont ? { lookFont: prefs.lookFont } : {}),
    ...(prefs.lookButtons ? { lookButtons: prefs.lookButtons } : {}),
    textSize: normalizeTextSize(prefs.textSize),
    roomNav: normalizeRoomNav(prefs.roomNav),
    gradientId: prefs.gradientId ?? GRADIENT_NONE_ID,
    solidContentPanels: Boolean(prefs.solidContentPanels),
    effectId: normalizeEffectId(prefs.effectId),
    effectAmount: normalizeEffectAmount(prefs.effectAmount),
    effectSpeed: normalizeEffectSpeed(prefs.effectSpeed),
    effectColour: normalizeEffectColour(prefs.effectColour),
    statusLight: normalizeStatusLightPrefs(prefs.statusLight),
    bell: normalizeBellPrefs(prefs.bell),
    wall: normalizeWallPrefs(prefs.wall),
  };
}
