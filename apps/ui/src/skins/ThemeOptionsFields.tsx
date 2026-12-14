import { isPhoneScreen } from "../lib/phone-screen";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  ButtonBase,
  Divider,
  FormControlLabel,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from "@mui/material";
import LightModeIcon from "@mui/icons-material/LightMode";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import BrightnessAutoIcon from "@mui/icons-material/BrightnessAuto";
import { GLOW_PALETTES, GRADIENT_NONE_ID, GRADIENT_PALETTES, gradientCss, isGlowId } from "./gradientPalettes";
import { PRIMARY_SWATCHES, TEXT_SIZES, normalizeAccentHex, type ThemePrefs, withLook } from "./themePrefs";
import { listLooks, resolveLook } from "./looks/registry";
import { chosenLookButtons } from "../lib/look-font";
import { BACKGROUND_EFFECTS, EFFECT_AMOUNTS, EFFECT_COLOURS, EFFECT_SPEEDS, type EffectColour } from "./effects/catalog";
import { EffectPicture, useEffectOptions, useReducedMotion } from "./effects/BackgroundEffects";
import type { UiSkin } from "./types";
import { insetSx } from "./surfaceStyles";
import { ButtonRow } from "../components/ButtonRow";
import { PHONE_ROOM_NAVS, ROOM_NAVS } from "../lib/room-nav";
import { Segmented } from "../components/Segmented";
import { AppearancePreview } from "../components/appearance/AppearancePreview";
import { InTurn } from "../components/appearance/InTurn";
import { LookSampleBox } from "../components/appearance/LookSampleBox";
import { ReadableLine } from "../components/appearance/ReadableLine";
import { HARMONIES } from "../lib/appearance/scale";
import { CORE_FONTS, FONT_GROUPS, DEFAULT_FONT_ID } from "../lib/appearance/fonts";
import { THEME_PRESETS } from "../lib/appearance/presets";
import { ChoiceTile, ThemePresetTile, prefsWithPreset, presetIsChosen } from "./ThemePresetTile";
import { MINE_GLOW_ID, MINE_GRADIENT_ID, backgroundHasColours, isMineBackground, mineBackground, schemeForPrefs } from "./appearance-scheme";
import { fontFamilyFor } from "./looks/resolve";

type Props = {
  themePrefs: ThemePrefs;
  skinId: string;
  skins: UiSkin[];
  onThemeChange: (prefs: ThemePrefs) => void;
  onSkinChange: (skinId: string) => void;
  /** Optional footnote under the controls */
  footnote?: string;
  /** Shown on a phone: the Dashboard menu offers the phone's own choices (lib/room-nav.ts). */
  onPhone?: boolean;
  /** A wall screen with Light effects on (Users → Edit → Wall display): its screen shows no background effect. */
  wallLight?: boolean;
  /** Show a preview: the settings are for another account, so the page itself does not change. */
  preview?: boolean;
};

const TABS = [
  { id: "theme", label: "Theme" },
  { id: "colours", label: "Colours" },
  { id: "style", label: "Look" },
  { id: "text", label: "Text" },
  { id: "dashboards", label: "Dashboards" },
] as const;

// The tab last open, so coming back to the page opens it again (this browser only).
const TAB_KEY = "nexternel.appearance.tab";
/** Width of the editor's own space from which the preview sits beside the settings. */
const WIDE_PX = 880;
/** A Look tile's sample is laid out this wide (two panels at their dashboard size), then shrunk to fit. */
/** The Look sample is laid out this wide (six dashboard squares across at their real size, with the section frame around them), then shrunk to fit. */
const SAMPLE_DRAWN_WIDTH = 1240;
/** The sample is shown at most this wide (each panel about 200 px). */
const SAMPLE_MAX_PX = 660;
/** From this width the Look tab has Look and Background effect side by side. */
const STYLE_SIDE_BY_SIDE_PX = 900;
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* only a convenience */
  }
}

type BackgroundKind = "plain" | "mine" | "glow" | "gradient";

function kindOf(gradientId: string | undefined): BackgroundKind {
  if (!gradientId || gradientId === GRADIENT_NONE_ID) return "plain";
  if (isMineBackground(gradientId)) return "mine";
  return isGlowId(gradientId) ? "glow" : "gradient";
}

/** One group of settings: a numbered heading, what it does, and its controls. */
function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Box component="section">
      <Typography variant="subtitle1">
        {title}
      </Typography>
      {hint && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {hint}
        </Typography>
      )}
      {children}
    </Box>
  );
}

/** A labelled row inside a section. */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="body2" fontWeight="fontWeightBold" sx={{ mb: 1 }}>
        {label}
        {hint ? (
          <Typography component="span" variant="caption" color="text.secondary">
            {" "}
            — {hint}
          </Typography>
        ) : null}
      </Typography>
      {children}
    </Box>
  );
}

/** A round colour swatch: a colour sample to pick, not a button of the Look. */
function Swatch({ colour, label, selected, onClick }: { colour: string; label: string; selected: boolean; onClick: () => void }) {
  return (
    <Tooltip title={label}>
      <ButtonBase
        aria-label={label}
        aria-pressed={selected}
        onClick={onClick}
        sx={(t) => ({
          width: 32,
          height: 32,
          borderRadius: "50%",
          bgcolor: colour,
          outline: selected ? `2px solid ${t.nxScheme.text.main}` : "none",
          outlineOffset: 2,
          "&:hover": { opacity: 0.9 },
        })}
      />
    </Tooltip>
  );
}

/**
 * Settings → Appearance (and Users → Edit): one theme made of a style, a mode, three colours, a
 * background and a font and ready-made themes; with a preview in Edit user. Every colour comes from the
 * Appearance engine (lib/appearance), which keeps all text readable. Every colour choice is on the
 * Colours tab; Style is how things are drawn and what moves.
 */
export function ThemeOptionsFields({ themePrefs, skinId, skins, onThemeChange, onSkinChange, footnote, onPhone = false, wallLight = false, preview = false }: Props) {
  const [customHex, setCustomHex] = useState(themePrefs.primary);
  const [kind, setKind] = useState<BackgroundKind>(() => kindOf(themePrefs.gradientId));
  const reducedMotion = useReducedMotion();
  const tabIds: string[] = TABS.map((t) => t.id);
  const [tab, setTab] = useState(() => {
    const stored = readStored(TAB_KEY);
    return stored && tabIds.includes(stored) ? stored : "theme";
  });
  const [fontGroup, setFontGroup] = useState("all");
  const effectOptions = useEffectOptions(themePrefs);
  const deviceDark = useMediaQuery("(prefers-color-scheme: dark)");
  const look = resolveLook(themePrefs.lookId);
  const effectId = themePrefs.effectId ?? "off";
  const set = (patch: Partial<ThemePrefs>) => onThemeChange({ ...themePrefs, ...patch });
  const mode = look.forceMode ?? (themePrefs.autoMode ? (deviceDark ? "dark" : "light") : themePrefs.mode);
  const scheme = useMemo(() => schemeForPrefs({ ...themePrefs, mode }, mode, Boolean(look.frosted)), [themePrefs, mode, look]);

  useEffect(() => setCustomHex(themePrefs.primary), [themePrefs.primary]);
  useEffect(() => setKind(kindOf(themePrefs.gradientId)), [themePrefs.gradientId]);

  function chooseKind(next: BackgroundKind) {
    setKind(next);
    if (next === "plain") set({ gradientId: GRADIENT_NONE_ID });
    else if (kindOf(themePrefs.gradientId) !== next) {
      set({ gradientId: next === "mine" ? MINE_GLOW_ID : (next === "glow" ? GLOW_PALETTES : GRADIENT_PALETTES)[0]!.id });
    }
  }

  function applyCustomHex(raw: string) {
    setCustomHex(raw);
    const normalized = normalizeAccentHex(raw);
    if (normalized) set({ primary: normalized });
  }

  // Fonts: Nexternel's built-in ones, plus any a Look brings of its own.
  const lookOwnFonts = (look.fonts ?? []).filter((f) => !CORE_FONTS.some((c) => c.id === f.id));
  const fontId = themePrefs.lookFont ?? look.fonts?.[0]?.id ?? DEFAULT_FONT_ID;
  // A plain background has no colours to take: that choice is not offered, and main colour is what shows.
  const hasBackgroundColours = backgroundHasColours(themePrefs.gradientId);
  const effectColours = EFFECT_COLOURS.filter((c) => c.value !== "scene" || hasBackgroundColours);
  const effectColour = themePrefs.effectColour === "scene" && !hasBackgroundColours ? "accent" : (themePrefs.effectColour ?? "white");
  const swatches = kind === "glow" ? GLOW_PALETTES : kind === "gradient" ? GRADIENT_PALETTES : [];

  const modeTiles = (
    <Section
      title="Mode"
      hint={look.forceMode ? `${look.label} is always ${look.forceMode}.` : undefined}
    >
      <Segmented<"light" | "dark" | "auto">
        label="Mode"
        value={themePrefs.autoMode ? "auto" : themePrefs.mode}
        disabled={Boolean(look.forceMode)}
        onChange={(value) => set(value === "auto" ? { autoMode: true } : { mode: value, autoMode: false })}
        options={[
          { value: "light", label: "Light", icon: <LightModeIcon fontSize="small" /> },
          { value: "dark", label: "Dark", icon: <DarkModeIcon fontSize="small" /> },
          { value: "auto", label: "Automatic", icon: <BrightnessAutoIcon fontSize="small" /> },
        ]}
      />
    </Section>
  );

  // Fonts as small rows, each written in its own letters; the buttons above show one group.
  const fontGroups = [
    ...FONT_GROUPS.map((g) => ({ id: g.id as string, label: g.label, fonts: CORE_FONTS.filter((f) => f.group === g.id).map((f) => ({ id: f.id, label: f.label, family: f.family })) })),
    ...(lookOwnFonts.length ? [{ id: "look", label: `${look.label} fonts`, fonts: lookOwnFonts.map((f) => ({ id: f.id, label: f.label, family: f.family })) }] : []),
  ];
  const shownFonts = fontGroups.filter((g) => fontGroup === "all" || g.id === fontGroup).flatMap((g) => g.fonts);

  const textTab = (
    <Stack spacing={3.5} divider={<Divider flexItem />}>
      <Section title="Text size">
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 1 }}>
          {TEXT_SIZES.map((t) => (
            <ChoiceTile
              key={t.value}
              selected={(themePrefs.textSize ?? 100) === t.value}
              onClick={() => set({ textSize: t.value })}
              title={t.label}
              sx={{ justifyItems: "center", textAlign: "center", py: 1.25 }}
            >
              <Typography aria-hidden sx={{ fontSize: `${(1.15 * t.value) / 100}rem`, fontWeight: "fontWeightBold", lineHeight: 1.2 }}>
                Aa
              </Typography>
            </ChoiceTile>
          ))}
        </Box>
      </Section>

      <Section title="Font">
        <Segmented
          label="Font group"
          value={fontGroup}
          onChange={setFontGroup}
          options={[{ value: "all", label: "All" }, ...fontGroups.map((g) => ({ value: g.id, label: g.label }))]}
        />
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 1, mt: 1.5 }}>
          {shownFonts.map((f) => (
            <ChoiceTile
              key={f.id}
              selected={fontId === f.id}
              onClick={() => set({ lookFont: f.id })}
              title={<Box component="span" sx={{ fontFamily: f.family }}>{f.label}</Box>}
             
            >
              <Typography aria-hidden variant="h5" sx={{ fontFamily: f.family, lineHeight: 1.1, color: "secondary.main", mb: 0.25 }}>
                21.4° Living Room
              </Typography>
            </ChoiceTile>
          ))}
        </Box>
      </Section>
    </Stack>
  );

  // Background effect, in two parts placed in the Look tab's grid: its choices on top (beside the Look
  // choices), its tiles below (beside the Look sample, starting and ending on the same lines).
  const effectTop = (
    <Section title="Background effect">
      {reducedMotion && (
        <Alert severity="info" sx={{ mb: 1.5 }}>
          Effects stay still: this device asks for less motion.
        </Alert>
      )}
      {wallLight && (
        <Alert severity="info" sx={{ mb: 1.5 }}>
          Not on the wall screen while Light effects is on.
        </Alert>
      )}
      {/* Side by side; always there, so nothing moves when an effect is chosen (greyed while it is Off). */}
      <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 3, rowGap: 1.5, mt: 1, "@container (max-width: 560px)": { columnGap: 2 } }}>
        {(
          [
            ["Amount", "effectAmount", EFFECT_AMOUNTS],
            ["Speed", "effectSpeed", EFFECT_SPEEDS],
          ] as const
        ).map(([label, key, options]) => (
          // Where the column is narrow, the label goes above its buttons so both still fit side by side.
          <Box key={key} sx={{ display: "flex", alignItems: "center", gap: 1.5, "& .MuiButton-root": { minWidth: 0, px: 1.5 }, "@container (max-width: 560px)": { flexDirection: "column", alignItems: "flex-start", gap: 0.75 } }}>
            <Typography variant="body2" fontWeight="fontWeightBold">
              {label}
            </Typography>
            <Segmented label={label} value={themePrefs[key] ?? 1} options={options} disabled={effectId === "off"} onChange={(v) => set({ [key]: v })} />
          </Box>
        ))}
      </Box>
    </Section>
  );

  // Three across and four down, or four across and three down where there is room; beside the sample the
  // rows share its height.
  const effectGrid = (
    <Box sx={{ height: "100%", display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gridAutoRows: "minmax(84px, 1fr)", gap: 1, "@container (min-width: 640px)": { gridTemplateColumns: "repeat(4, minmax(0, 1fr))" } }}>
      {BACKGROUND_EFFECTS.map((e) => (
        <ChoiceTile key={e.id} selected={effectId === e.id} onClick={() => set({ effectId: e.id })} title={e.label} sx={{ justifyItems: "center", textAlign: "center", pb: 0.75, gridTemplateRows: "minmax(0, 1fr) auto", alignContent: "stretch" }}>
          <Box aria-hidden sx={[insetSx(), { width: "100%", height: "100%", minHeight: 40, mb: 0.5, overflow: "hidden", bgcolor: scheme.roles.surfaceSolid.background, position: "relative", "& canvas": { position: "absolute", inset: 0 } }]}>
            {e.id === "off" ? (
              <Typography sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "text.secondary" }}>—</Typography>
            ) : (
              <EffectPicture options={{ ...effectOptions, id: e.id }} />
            )}
          </Box>
        </ChoiceTile>
      ))}
    </Box>
  );

  const dashboardsTab = (
    <Stack spacing={3.5} divider={<Divider flexItem />}>
      <Section title="Dashboards">
        {onPhone ? (
          <Row label="Dashboard menu">
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 1 }}>
              {PHONE_ROOM_NAVS.map((n) => (
                <ChoiceTile key={n.value} selected={(themePrefs.phoneRoomNav ?? "dock") === n.value} onClick={() => set({ phoneRoomNav: n.value })} title={n.label} />
              ))}
            </Box>
          </Row>
        ) : (
          <Row label="Dashboard menu">
            <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 1 }}>
              {ROOM_NAVS.map((n) => (
                <ChoiceTile key={n.value} selected={(themePrefs.roomNav ?? "dock") === n.value} onClick={() => set({ roomNav: n.value })} title={n.label} />
              ))}
            </Box>
          </Row>
        )}
        <FormControlLabel
          sx={{ mt: 1.5 }}
          control={<Switch checked={themePrefs.motion !== false} onChange={(e) => set({ motion: e.target.checked })} />}
          label={
            <Typography variant="body2">
              Animations
            </Typography>
          }
        />
      </Section>

      {/* A phone always has its menu behind the button at the top right, so the choice does nothing there. */}
      {isPhoneScreen() ? null : (
        <Section title="Layout">
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 1 }}>
            {skins.map((sk) => (
              <ChoiceTile key={sk.id} selected={skinId === sk.id} onClick={() => onSkinChange(sk.id)} title={sk.label} />
            ))}
          </Box>
        </Section>
      )}
    </Stack>
  );

  const tabContent: Record<string, ReactNode> = {
    theme: (
      <Stack spacing={3}>
        <Section title="Ready-made themes">
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 1 }}>
            {THEME_PRESETS.filter((p) => resolveLook(p.lookId).id === p.lookId).map((p) => (
              <ThemePresetTile key={p.id} preset={p} prefs={themePrefs} mode={mode} selected={presetIsChosen(themePrefs, p)} onPick={() => onThemeChange(prefsWithPreset(themePrefs, p))} />
            ))}
          </Box>
        </Section>
        {modeTiles}
      </Stack>
    ),
    colours: (
      <Stack spacing={3.5} divider={<Divider flexItem />}>
        {modeTiles}

      <Section title="Background">
        <Segmented
          label="Background type"
          value={kind}
          onChange={chooseKind}
          options={[
            { value: "plain", label: "Plain" },
            { value: "mine", label: "From my colours" },
            { value: "glow", label: "Soft glow" },
            { value: "gradient", label: "Gradient" },
          ]}
        />
        {kind === "mine" ? (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 1, mt: 1.5 }}>
            {[
              [MINE_GLOW_ID, "Glow"],
              [MINE_GRADIENT_ID, "Gradient"],
            ].map(([id, label]) => (
              <ChoiceTile key={id} selected={themePrefs.gradientId === id} onClick={() => set({ gradientId: id })} title={label}>
                <Box aria-hidden sx={[insetSx(), { width: "100%", height: 40, mb: 0.5, backgroundImage: mineBackground(scheme, id).css }]} />
              </ChoiceTile>
            ))}
          </Box>
        ) : null}
        {swatches.length > 0 && (
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 1, mt: 1.5 }}>
            {swatches.map((g) => {
              const selected = themePrefs.gradientId === g.id;
              return (
                <ChoiceTile key={g.id} selected={selected} onClick={() => set({ gradientId: g.id })} title={g.label}>
                  <Box aria-hidden sx={[insetSx(), { width: "100%", height: 40, mb: 0.5, backgroundImage: gradientCss(g.id, mode) ?? undefined }]} />
                </ChoiceTile>
              );
            })}
          </Box>
        )}
      </Section>

      <Section title="Colours">
        <Row label="Main colour">
          <ButtonRow direction="row" flexWrap="wrap" useFlexGap>
            {PRIMARY_SWATCHES.map((s) => (
              <Swatch key={s.id} colour={s.color} label={s.label} selected={themePrefs.primary.toLowerCase() === s.color.toLowerCase()} onClick={() => set({ primary: s.color })} />
            ))}
          </ButtonRow>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
            <TextField
              size="small"
              label="Any colour"
              value={customHex}
              onChange={(e) => applyCustomHex(e.target.value)}
              placeholder="#1A73E8"
              inputProps={{ maxLength: 7, spellCheck: false }}
              sx={{ width: 150 }}
              error={Boolean(customHex.trim()) && !normalizeAccentHex(customHex)}
              helperText={!customHex.trim() || normalizeAccentHex(customHex) ? undefined : "Use #RRGGBB"}
            />
            <TextField
              size="small"
              type="color"
              label="Picker"
              value={normalizeAccentHex(themePrefs.primary) ?? "#1A73E8"}
              onChange={(e) => {
                const n = normalizeAccentHex(e.target.value);
                if (n) set({ primary: n });
              }}
              sx={{ width: 80, "& input": { cursor: "pointer", p: 0.5, height: 28 } }}
              InputLabelProps={{ shrink: true }}
            />
          </Stack>
        </Row>
        <Row label="Second and third colours">
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 1 }}>
            {HARMONIES.map((h) => (
              <ChoiceTile key={h.id} selected={(themePrefs.harmony ?? "split") === h.id} onClick={() => set({ harmony: h.id, ...(h.id === "custom" ? { second: themePrefs.second ?? scheme.input.second, third: themePrefs.third ?? scheme.input.third } : {}) })} title={h.label} />
            ))}
          </Box>
          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
            {(["main", "second", "third"] as const).map((k) => (
              <Stack key={k} direction="row" spacing={1} alignItems="center">
                <Box sx={[insetSx(), { width: 28, height: 28, borderRadius: "50%", bgcolor: scheme.roles[k].solid }]} />
                <Typography variant="body2">{k === "main" ? "Main" : k === "second" ? "Second" : "Third"}</Typography>
                {(themePrefs.harmony ?? "split") === "custom" && k !== "main" ? (
                  <TextField
                    size="small"
                    type="color"
                    aria-label={`${k} colour`}
                    value={(k === "second" ? themePrefs.second : themePrefs.third) ?? scheme.input[k] ?? "#888888"}
                    onChange={(e) => {
                      const n = normalizeAccentHex(e.target.value);
                      if (n) set(k === "second" ? { second: n } : { third: n });
                    }}
                    sx={{ width: 64, "& input": { cursor: "pointer", p: 0.5, height: 24 } }}
                  />
                ) : null}
              </Stack>
            ))}
          </Stack>
        </Row>
      </Section>

      {/* Only while a background effect is on (chosen on the Look tab). */}
      {effectId !== "off" ? (
        <Section title="Background effect colour">
          <Segmented<EffectColour> label="Effect colour" value={effectColour} options={effectColours} onChange={(v) => set({ effectColour: v })} />
        </Section>
      ) : null}
      </Stack>
    ),
    // One grid of two rows: on top the Look choices beside the effect's Amount and Speed; below them the
    // Look sample beside the effect tiles, both starting and ending on the same lines. Where there is no
    // room for two columns: Look, its sample, then the effect.
    style: (
      <Box sx={{ containerType: "inline-size" }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gridTemplateAreas: '"lookTop" "sample" "effectTop" "effects"',
            rowGap: 2,
            [`@container (min-width: ${STYLE_SIDE_BY_SIDE_PX}px)`]: {
              // The sample takes 55% of the width but no more than SAMPLE_MAX_PX (it would make the page
              // taller than the screen); the effects take the rest, so the page is filled on every screen.
              gridTemplateColumns: `min(55%, ${SAMPLE_MAX_PX}px) minmax(0, 1fr)`,
              gridTemplateAreas: '"lookTop effectTop" "sample effects"',
              columnGap: 4,
            },
          }}
        >
          <Box sx={{ gridArea: "lookTop" }}>
            <Section title="Look">
              {/* The Looks by name; the sample below shows the chosen one (drawing every Look took seconds). */}
              <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 1, mt: 1 }}>
                {listLooks().map((l) => (
                  <ChoiceTile key={l.id} selected={look.id === l.id} onClick={() => onThemeChange(withLook(themePrefs, l.id))} title={l.label} />
                ))}
              </Box>
              {(look.buttonStyles?.length ?? 0) > 1 ? (
                <Row label="Buttons">
                  <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 1 }}>
                    {look.buttonStyles!.map((b) => (
                      // Just the button on the tile, in this style; pointing at it shows its real hover.
                      <ChoiceTile key={b.id} holdsSample selected={chosenLookButtons(look, themePrefs.lookButtons)?.id === b.id} onClick={() => set({ lookButtons: b.id })} title={b.label}>
                        {/* Shown a little bigger than buttons are (every button is one size), so its details read. */}
                        <Box sx={{ py: 1, mb: 0.25, zoom: 1.2 }}>
                          <InTurn placeholder={<Box sx={{ height: 36 }} />}>
                            <LookSampleBox prefs={{ ...themePrefs, lookButtons: b.id, effectId: "off" }} skinId={skinId} show="buttons" background={false} />
                          </InTurn>
                        </Box>
                      </ChoiceTile>
                    ))}
                  </Box>
                </Row>
              ) : null}
            </Section>
          </Box>
          <Box sx={{ gridArea: "effectTop", containerType: "inline-size" }}>{effectTop}</Box>
          <Box sx={{ gridArea: "sample", borderRadius: 1, overflow: "hidden" }}>
            {/* Laid out at a dashboard's real size, then shrunk to fit. On this page it is drawn in the page's own Look (the chosen one); in Edit user in a Look box of its own. */}
            <LookSampleBox prefs={{ ...themePrefs, effectId: "off" }} skinId={skinId} show="sample" drawnWidth={SAMPLE_DRAWN_WIDTH} inPage={!preview} background={preview} />
          </Box>
          <Box sx={{ gridArea: "effects", minWidth: 0, containerType: "inline-size" }}>{effectGrid}</Box>
        </Box>
      </Box>
    ),
    text: textTab,
    dashboards: dashboardsTab,
  };

  const settings = (
    <Box sx={{ minWidth: 0, position: "relative" }}>
      <Tabs
        value={tab}
        onChange={(_, v: string) => {
          setTab(v);
          writeStored(TAB_KEY, v);
        }}
        variant="scrollable"
        allowScrollButtonsMobile
        aria-label="Appearance"
        sx={{ mb: preview ? 3 : 1 }}
      >
        {TABS.map((t) => (
          <Tab key={t.id} value={t.id} label={t.label} sx={{ minWidth: 0, px: 1.75 }} />
        ))}
      </Tabs>
      {preview ? null : (
        <Box sx={{ mb: 2.5 }}>
          <ReadableLine scheme={scheme} />
        </Box>
      )}
      {/* Only the open tab is drawn. The Look tab's live samples are the heaviest part of the page, so they are drawn one by one once it is open. */}
      {tabContent[tab] ?? tabContent.theme}
      {footnote ? (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 3 }}>
          {footnote}
        </Typography>
      ) : null}
    </Box>
  );

  // Choices show on the whole page at once. Only where they do not (another account's, in Edit user) is
  // there a preview; elsewhere just the line that says whether everything can be read.
  if (!preview) return settings;

  // Room enough (measured on the space this editor has, not the screen: it also sits inside the
  // Edit user popup): settings on the left, the preview beside them staying in view; else preview first.
  return (
    <Box sx={{ containerType: "inline-size" }}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
          gap: 3,
          alignItems: "start",
          [`@container (min-width: ${WIDE_PX}px)`]: { gridTemplateColumns: "minmax(0, 1.3fr) minmax(360px, 0.8fr)" },
        }}
      >
        <Box sx={{ order: 1, minWidth: 0 }}>{settings}</Box>
        <Box sx={{ order: 0, [`@container (min-width: ${WIDE_PX}px)`]: { order: 2, position: "sticky", top: 80 } }}>
          <Typography variant="subtitle1" sx={{ mb: 1 }}>
            Preview
          </Typography>
          <AppearancePreview prefs={themePrefs} skinId={skinId} deviceDark={deviceDark} />
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5, fontFamily: fontFamilyFor(look, themePrefs.lookFont) }}>
            Font: {CORE_FONTS.find((f) => f.id === fontId)?.label ?? look.fonts?.find((f) => f.id === fontId)?.label ?? "Inter"}
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}
