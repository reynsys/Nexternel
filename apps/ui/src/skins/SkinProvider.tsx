import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { ThemeProvider, CssBaseline, GlobalStyles } from "@mui/material";
import { createTheme } from "@mui/material/styles";
import { api, getStoredAccessToken, type UserThemePrefs } from "../api";
import type { UiSkin } from "./types";
import { getActiveSkinId, setActiveSkinId } from "./activeSkin";
import { getSkin, listSkins } from "./registry";
import { gradientBaseColour, gradientCss } from "./gradientPalettes";
import {
  getThemePrefs,
  getPhoneLook,
  setPhoneLook,
  setThemePrefs as persistThemePrefsLocal,
  toAccountThemePrefs,
  normalizeThemePrefs,
  type ThemePrefs,
  DEFAULT_THEME_PREFS,
} from "./themePrefs";
import { AppearanceCssVars, LookBox } from "./AppearanceCssVars";
import { MOTION_CSS } from "../lib/motion";
import { BackgroundEffects } from "./effects/BackgroundEffects";
import { looksVersion, resolveLook, subscribeLooks } from "./looks/registry";
import { resolveTokens } from "./looks/resolve";
import { lookThemeOptions } from "./look-theme";
import { isGradientActive } from "./surfaceStyles";
import { loadAddons } from "./looks/addon-loader";
import { useLiveChanges } from "../lib/live-changes";
import { LIGHT_CSS, useDisplayMode } from "../lib/display-mode";
import { isMineBackground, mineBackground, schemeForPrefs, shownMode, signInPrefs } from "./appearance-scheme";
import type { Scheme } from "../lib/appearance/scheme";
import { coreFont } from "../lib/appearance/fonts";
import { isPhoneScreen } from "../lib/phone-screen";

/** The device's light / dark setting, followed when Appearance → Mode is Automatic. */
function useDeviceDark(): boolean {
  const [dark, setDark] = useState(() => (typeof window !== "undefined" ? window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true : true));
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return undefined;
    const on = () => setDark(query.matches);
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, []);
  return dark;
}

/** Panel contents that scroll fade at the bottom while there is more below (see panelContentRootSx). */
const MORE_BELOW_CSS = `@keyframes nx-more-below { 0%, 92% { --nx-more: 28px } 100% { --nx-more: 0px } }`;

type SkinContextValue = {
  skin: UiSkin;
  skins: UiSkin[];
  setSkinId: (id: string) => void;
  themePrefs: ThemePrefs;
  setThemePrefs: (prefs: ThemePrefs | ((prev: ThemePrefs) => ThemePrefs)) => void;
  /**
   * Try Appearance changes without keeping them (Settings → Appearance): they show straight away;
   * applyTrial keeps them, cancelTrial puts back how it was when the first change was tried.
   */
  tryThemePrefs: (prefs: ThemePrefs) => void;
  trySkinId: (id: string) => void;
  /** True while there are tried changes that are not applied yet. */
  trying: boolean;
  applyTrial: () => void;
  cancelTrial: () => void;
  /** Apply prefs from the signed-in user account (login / me). */
  applyAccountPrefs: (prefs: UserThemePrefs | null | undefined) => void;
  /** Changes when an add-on adds a Look, so pickers and panels re-draw. */
  looksVersion: number;
  /** The text size in use as a factor (1 = Normal), for drawings that size text in pixels (charts, gauges). */
  textScale: number;
  /** Size of the letters on screen, 1 = Normal: the Text size with the font's own scale. */
  letterScale: number;
  /** Every colour by role, from the Appearance engine (lib/appearance). */
  scheme: Scheme;
  /** This is a phone (lib/phone-screen.ts): Appearance changes stay on this phone. */
  onPhone: boolean;
  /** The phone has its own Appearance (it was changed here); false = it shows the account's. */
  phoneOwnLook: boolean;
  /** Drop the phone's own Appearance and show the account's again (your other screens'). */
  dropPhoneLook: () => void;
};

const SkinContext = createContext<SkinContextValue | null>(null);
const SignInContext = createContext<(on: boolean) => void>(() => {});

/** Around the sign-in page: it is always light (signInPrefs). The person's own Appearance is back once it is left. */
export function SignInLight({ children }: { children: ReactNode }) {
  const show = useContext(SignInContext);
  useLayoutEffect(() => {
    show(true);
    return () => show(false);
  }, [show]);
  return children;
}

export function SkinProvider({ children }: { children: ReactNode }) {
  // A phone keeps its own Appearance once it is changed there; until then it shows the account's.
  const [onPhone] = useState(() => isPhoneScreen());
  const [phoneOwnLook, setPhoneOwnLook] = useState(() => onPhone && getPhoneLook() !== null);
  const [skinId, setSkinIdState] = useState(() => (onPhone ? getPhoneLook()?.skinId : undefined) ?? getActiveSkinId());
  const [themePrefs, setThemePrefsState] = useState<ThemePrefs>(() => (onPhone ? getPhoneLook() : null) ?? getThemePrefs());
  const [signingIn, setSigningIn] = useState(false);
  const skins = useMemo(() => listSkins(), []);
  const skin = useMemo(() => getSkin(skinId), [skinId]);
  const persistServerRef = useRef(true);
  // How Appearance was before the first tried change (null when nothing is being tried).
  const [trial, setTrial] = useState<{ prefs: ThemePrefs; skinId: string } | null>(null);
  const trialRef = useRef(trial);
  trialRef.current = trial;
  const hydratedRef = useRef(false);

  const pushAccountPrefs = useCallback(
    (prefs: ThemePrefs, nextSkinId: string) => {
      // On a phone the change stays on the phone; your other screens keep their own.
      if (onPhone) {
        setPhoneLook({ ...prefs, skinId: nextSkinId });
        setPhoneOwnLook(true);
        return;
      }
      if (!getStoredAccessToken()) return;
      const body = {
        themePrefs: toAccountThemePrefs(prefs, nextSkinId),
      };
      void api.patchMe(body).catch(() => {
        /* keep local prefs if save fails */
      });
    },
    [onPhone]
  );

  const applyAccountPrefs = useCallback((prefs: UserThemePrefs | null | undefined) => {
    if (!prefs) return;
    // A phone with its own Appearance keeps it (changes made on other screens are theirs).
    if (onPhone && getPhoneLook()) {
      void loadAddons();
      return;
    }
    persistServerRef.current = false;
    const next = normalizeThemePrefs(prefs);
    const nextSkin = prefs.skinId?.trim() || next.skinId || getActiveSkinId();
    persistThemePrefsLocal(next);
    setThemePrefsState(next);
    setActiveSkinId(nextSkin);
    setSkinIdState(nextSkin);
    queueMicrotask(() => {
      persistServerRef.current = true;
    });
    void loadAddons();
  }, [onPhone]);

  const dropPhoneLook = useCallback(() => {
    setPhoneLook(null);
    setPhoneOwnLook(false);
    if (!getStoredAccessToken()) return;
    void api
      .me()
      .then((r) => applyAccountPrefs(r.user.themePrefs))
      .catch(() => {
        /* shows the account's next time */
      });
  }, [applyAccountPrefs]);

  useEffect(() => {
    if (hydratedRef.current) return;
    if (!getStoredAccessToken()) return;
    hydratedRef.current = true;
    void api
      .me()
      .then((r) => applyAccountPrefs(r.user.themePrefs))
      .catch(() => {
        /* stay on local prefs */
      });
  }, [applyAccountPrefs]);

  // Appearance changed on another screen (or by an admin), or an add-on was updated: show it here.
  useLiveChanges(["me", "users", "addons"], (topic) => {
    if (topic === "addons") {
      void loadAddons();
      return;
    }
    // Changes being tried stay on screen; the account's are shown after Apply or Cancel.
    if (!getStoredAccessToken() || trialRef.current) return;
    void api
      .me()
      .then((r) => applyAccountPrefs(r.user.themePrefs))
      .catch(() => {
        /* keep what is shown */
      });
  });

  const setSkinId = useCallback(
    (id: string) => {
      setActiveSkinId(id);
      setSkinIdState(id);
      setThemePrefsState((prev) => {
        const next = { ...prev, skinId: id };
        persistThemePrefsLocal(next);
        if (persistServerRef.current) {
          pushAccountPrefs(next, id);
        }
        return next;
      });
    },
    [pushAccountPrefs]
  );

  const setThemePrefs = useCallback(
    (prefs: ThemePrefs | ((prev: ThemePrefs) => ThemePrefs)) => {
      setThemePrefsState((prev) => {
        const next = typeof prefs === "function" ? prefs(prev) : prefs;
        persistThemePrefsLocal(next);
        if (persistServerRef.current) {
          pushAccountPrefs(next, next.skinId ?? skinId);
        }
        return next;
      });
    },
    [pushAccountPrefs, skinId]
  );

  const startTrial = useCallback(() => {
    setTrial((prev) => prev ?? { prefs: themePrefs, skinId });
  }, [themePrefs, skinId]);

  const tryThemePrefs = useCallback(
    (prefs: ThemePrefs) => {
      startTrial();
      setThemePrefsState(prefs);
    },
    [startTrial]
  );

  const trySkinId = useCallback(
    (id: string) => {
      startTrial();
      setSkinIdState(id);
      setThemePrefsState((prev) => ({ ...prev, skinId: id }));
    },
    [startTrial]
  );

  const applyTrial = useCallback(() => {
    setActiveSkinId(skinId);
    persistThemePrefsLocal(themePrefs);
    if (persistServerRef.current) pushAccountPrefs(themePrefs, skinId);
    setTrial(null);
  }, [themePrefs, skinId, pushAccountPrefs]);

  const cancelTrial = useCallback(() => {
    const before = trialRef.current;
    if (!before) return;
    setThemePrefsState(before.prefs);
    setSkinIdState(before.skinId);
    setTrial(null);
  }, []);

  // Closing or reloading the page with changes not applied: the browser asks first.
  useEffect(() => {
    if (!trial) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [trial]);

  const drawn = useMemo(() => (signingIn ? signInPrefs(themePrefs, resolveLook(themePrefs.lookId).forceMode === "dark") : themePrefs), [signingIn, themePrefs]);

  // What this page's Appearance controls can do (saving, trying); the Look itself is drawn by LookLayer.
  const controls = useMemo(
    () => ({
      skins,
      setSkinId,
      setThemePrefs,
      tryThemePrefs,
      trySkinId,
      trying: trial !== null,
      applyTrial,
      cancelTrial,
      applyAccountPrefs,
      onPhone,
      phoneOwnLook,
      dropPhoneLook,
    }),
    [skins, setSkinId, setThemePrefs, tryThemePrefs, trySkinId, trial, applyTrial, cancelTrial, applyAccountPrefs, onPhone, phoneOwnLook, dropPhoneLook]
  );

  return (
    <SignInContext.Provider value={setSigningIn}>
      <LookLayer skin={skin} themePrefs={drawn} controls={controls}>
        {children}
      </LookLayer>
    </SignInContext.Provider>
  );
}

/** What the Appearance controls give; a page that only shows a Look (the Appearance preview) has none. */
export type SkinControls = Omit<SkinContextValue, "skin" | "themePrefs" | "looksVersion" | "textScale" | "letterScale" | "scheme">;

/**
 * Draws one Appearance on this page: the theme every part is styled with, the Look's CSS, the page
 * background and the background effect. The app draws its own with it, and so does the Appearance
 * preview (its own little page), so the preview is drawn exactly like the real screens.
 *
 * `box`: draws the Appearance in a box inside the page instead (a Look or button style tile): the
 * same theme and Look on the box only (LookBox), with the background as the box's own when
 * `background` is set; the page's text size, animations and background effect stay the page's.
 */
export function LookLayer({
  skin,
  themePrefs,
  controls,
  box = false,
  background = true,
  children,
}: {
  skin: UiSkin;
  themePrefs: ThemePrefs;
  controls: SkinControls;
  box?: boolean;
  /** In a box: show the background behind its content. */
  background?: boolean;
  children: ReactNode;
}) {
  const lookVer = useSyncExternalStore(subscribeLooks, looksVersion, looksVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- lookVer: a Look from an add-on may arrive later
  const look = useMemo(() => resolveLook(themePrefs.lookId), [themePrefs.lookId, lookVer]);
  const deviceDark = useDeviceDark();
  // The mode in use: a Look that only works in one mode (HUD) wins, then Automatic (the device's),
  // then the choice. The saved choice is kept.
  const shownPrefs = useMemo(() => {
    const mode = look.forceMode ?? shownMode(themePrefs, deviceDark);
    return mode !== themePrefs.mode ? { ...themePrefs, mode } : themePrefs;
  }, [look, themePrefs, deviceDark]);
  // Every colour by role (lib/appearance): the person's colours, mode and the Look's surfaces.
  const scheme = useMemo(() => schemeForPrefs(shownPrefs, shownPrefs.mode, Boolean(look.frosted)), [shownPrefs, look]);
  const theme = useMemo(() => {
    // The skin gives the layout's colours from the scheme; the Look styles every building block from its roles.
    const base = createTheme(skin.createTheme(shownPrefs, scheme), { nxScheme: scheme.roles });
    const tokens = resolveTokens(look, base, shownPrefs.lookFont);
    return createTheme(
      base,
      lookThemeOptions(base, tokens, {
        gradientActive: isGradientActive(shownPrefs),
        solidContentPanels: Boolean(shownPrefs.solidContentPanels),
      })
    );
  }, [skin, shownPrefs, look, scheme]);
  // Text size: all text is measured in rem, so the page's base size scales it everywhere.
  const display = useDisplayMode();
  const textScale = (display.active ? display.textSize : (themePrefs.textSize ?? 100)) / 100;
  // A wide or narrow font is scaled to take about the same room as the default one.
  const fontScale = look.fonts?.some((f) => f.id === themePrefs.lookFont) ? 1 : (coreFont(themePrefs.lookFont)?.scale ?? 1);
  const letterScale = textScale * fontScale;
  useEffect(() => {
    if (box) return;
    document.documentElement.style.fontSize = `${Math.round(letterScale * 1000) / 10}%`;
  }, [box, letterScale]);
  // Animations: the person's choice, and off when the device asks apps to reduce motion.
  useEffect(() => {
    if (box) return;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    document.documentElement.setAttribute("data-nx-motion", themePrefs.motion !== false && !reduce ? "on" : "off");
  }, [box, themePrefs.motion]);
  // With a plain background, a Look may bring its own (e.g. the HUD's grid).
  // A background made from the person's own colours, else a ready-made one, else the Look's own.
  const mine = isMineBackground(shownPrefs.gradientId) ? mineBackground(scheme, shownPrefs.gradientId!) : null;
  const lookBackground = !mine && !gradientCss(shownPrefs.gradientId) && look.background ? look.background(shownPrefs.mode, scheme.roles) : null;
  const pageGradient = mine?.css ?? gradientCss(shownPrefs.gradientId, shownPrefs.mode) ?? lookBackground?.image ?? null;
  // The page's own colour (under everything): the background's edge, the Look's, or the scheme's page colour.
  const pageBaseColour =
    (mine ? scheme.roles.surfaceSolid.background : null) ??
    gradientBaseColour(shownPrefs.gradientId, shownPrefs.mode) ??
    lookBackground?.colour ??
    scheme.roles.surfaceSolid.background;

  const value = useMemo(
    () => ({ ...controls, skin, themePrefs, looksVersion: lookVer, textScale, letterScale, scheme }),
    [controls, skin, themePrefs, lookVer, textScale, letterScale, scheme]
  );

  if (box) {
    const size = mine || gradientCss(shownPrefs.gradientId) ? "100% 100%" : (lookBackground?.size ?? "100% 100%");
    return (
      <SkinContext.Provider value={value}>
        <ThemeProvider theme={theme}>
          <LookBox
            lookId={themePrefs.lookId}
            buttonsId={themePrefs.lookButtons}
            looksVersion={lookVer}
            style={{ height: "100%", ...(background ? { backgroundColor: pageBaseColour, backgroundImage: pageGradient ?? undefined, backgroundSize: size } : {}) }}
          >
            {children}
          </LookBox>
        </ThemeProvider>
      </SkinContext.Provider>
    );
  }

  return (
    <SkinContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <AppearanceCssVars lookId={themePrefs.lookId} buttonsId={themePrefs.lookButtons} looksVersion={lookVer} />
        {/* Animations on/off for everything a Look moves (and per panel). */}
        <GlobalStyles styles={MOTION_CSS + LIGHT_CSS + MORE_BELOW_CSS} />
        <GlobalStyles
          styles={{
            html: {
              minHeight: "100%",
            },
            /*
             * The base colour goes on body only: with no html background, the browser paints the
             * body's colour under the whole page, beneath the background layer and the effects.
             * (A background on html as well would make the body colour cover those layers.)
             */
            body: {
              minHeight: "100%",
              backgroundColor: pageBaseColour,
            },
            /*
             * Page-wide layers (background, effects): fixed and as tall as the screen can get
             * (100lvh, with 100vh for older browsers), so a phone's toolbar sliding away never
             * uncovers an unpainted strip.
             */
            ".nx-page-layer": {
              position: "fixed",
              top: 0,
              left: 0,
              width: "100%",
              height: ["100vh", "100lvh"],
              pointerEvents: "none",
            },
            "#root": {
              minHeight: "100%",
            },
          }}
        />
        {pageGradient ? (
          <div
            aria-hidden="true"
            className="nx-page-layer"
            data-nx-background={shownPrefs.gradientId ?? "none"}
            style={{
              zIndex: -2,
              backgroundImage: pageGradient,
              backgroundSize: mine || gradientCss(shownPrefs.gradientId) ? "100% 100%" : (lookBackground?.size ?? "100% 100%"),
            }}
          />
        ) : null}
        <BackgroundEffects prefs={display.light ? { ...themePrefs, effectId: "off" } : themePrefs} />
        {children}
      </ThemeProvider>
    </SkinContext.Provider>
  );
}

/** The skin context when there is one (null in isolated previews and tests). */
export function useOptionalSkin(): SkinContextValue | null {
  return useContext(SkinContext);
}

export function useSkin(): SkinContextValue {
  const ctx = useContext(SkinContext);
  if (!ctx) {
    throw new Error("useSkin must be used within SkinProvider");
  }
  return ctx;
}

export { DEFAULT_THEME_PREFS };
