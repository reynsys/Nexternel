// Built into Nexternel, free for every home (since V5.19.7; it was a paid pack before).
// 3D Look: soft raised panels on a matching ground (neumorphism), sunken tiles, pressable controls.
// Every colour comes from the person's Appearance colours (theme.nxScheme); the Look adds the light and shade.
export default function register(host) {
  const { alpha } = host;

  /** Used only by a Nexternel too old to give the colour roles. */
  const FALLBACK = {
    dark: { ground: "#262a33", panel: "#2a2f39", tile: "#282d37", dark: "#1a1d23", light: "#363c48", knobA: "#3c4350", knobB: "#272b34" },
    light: { ground: "#e0e5ec", panel: "#e0e5ec", tile: "#dde3ea", dark: "#a3b1c6", light: "#ffffff", knobA: "#ffffff", knobB: "#d1d9e6" },
  };

  const rgb = (h) => {
    const m = /^#?([0-9a-f]{6})/i.exec(h);
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  /** `a` moved `t` (0–1) of the way to `b`. */
  const mix = (a, b, t) => {
    const x = rgb(a), y = rgb(b);
    if (!x || !y) return a;
    return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
  };

  /** The ground, panel and tile colours and the light and shade around them, from the person's colours. */
  function shades(theme) {
    const dark = theme.palette.mode !== "light";
    const R = theme.nxScheme;
    if (!R || !rgb(R.surfaceSolid.panel)) return FALLBACK[dark ? "dark" : "light"];
    // Soft 3D needs a mid-tone ground: light comes off one side, shade off the other.
    const ground = dark ? mix(R.surfaceSolid.panel, "#ffffff", 0.11) : mix(R.surfaceSolid.background, "#000000", 0.07);
    return {
      ground,
      panel: ground,
      tile: mix(ground, "#000000", dark ? 0.05 : 0.02),
      dark: mix(ground, "#000000", dark ? 0.4 : 0.22),
      light: dark ? mix(ground, "#ffffff", 0.1) : "#ffffff",
      knobA: mix(ground, "#ffffff", dark ? 0.12 : 0.9),
      knobB: mix(ground, "#000000", dark ? 0.12 : 0.06),
    };
  }

  /** Text and colour roles (with the old values for a Nexternel without colour roles). */
  function inks(theme) {
    const R = theme.nxScheme;
    const accent = theme.palette.primary.main;
    return {
      accent,
      onAccent: R ? R.main.ink : theme.palette.primary.contrastText,
      accentText: R ? R.main.text : accent,
      accentEdge: R ? R.main.edge : alpha(accent, 0.5),
      text: R ? R.text.main : theme.palette.text.primary,
      line: R ? R.line.divider : theme.palette.mode === "light" ? "rgba(0,0,0,0.07)" : "rgba(255,255,255,0.06)",
    };
  }

  function roles(theme, s) {
    const c = inks(theme);
    const accent = c.accent;
    const raiseSm = `3px 3px 6px ${s.dark}, -3px -3px 6px ${s.light}`;
    const press = `inset 3px 3px 6px ${s.dark}, inset -3px -3px 6px ${s.light}`;
    const card = `9px 9px 18px ${s.dark}, -7px -7px 16px ${s.light}`;
    const none = "0 solid transparent";
    return {
      ground: s.ground,
      paper: s.panel,
      line: c.line,
      // Nunito comes with Nexternel (no internet needed).
      font: '"Nunito Variable", "Nunito", "Segoe UI", Roboto, Arial, sans-serif',
      radiusUnit: 14,
      radiusControl: "12px",
      radiusChip: "12px",
      radiusCard: "22px",
      chromeFill: s.ground,
      chromeEdge: none,
      chromeShadow: `6px 0 14px ${s.dark}`,
      cardFill: s.panel,
      cardBorder: none,
      cardShadow: card,
      popupFill: s.panel,
      popupBorder: none,
      popupShadow: card,
      fieldFill: s.tile,
      fieldBorderColour: "transparent",
      fieldShadow: press,
      choiceFill: s.panel,
      choiceBorder: "1px solid transparent",
      choiceShadow: raiseSm,
      choiceSelectedFill: s.panel,
      choiceSelectedBorder: `1px solid ${c.accentEdge}`,
      choiceSelectedShadow: press,
      insetFill: s.tile,
      insetBorder: none,
      insetShadow: press,
      gearFill: "url(#nx-gear-metal)",
      gearStroke: "rgba(255,255,255,0.22)",
      gearStrokeWidth: "0.6",
      gearShadow: "drop-shadow(2px 3px 2px rgba(0,0,0,0.6)) drop-shadow(-1px -1px 1px rgba(255,255,255,0.15))",
      barEdge: none,
      barGap: "10px",
      barInset: "6px",
      miniPanelBorder: none,
      sectionFill: "transparent",
      sectionBorder: none,
      sectionShadow: "none",
      sectionRadius: "22px",
      primaryFill: accent,
      primaryInk: c.onAccent,
      primaryBorder: "none",
      primaryShadow: raiseSm,
      secondaryFill: s.panel,
      secondaryInk: c.text,
      secondaryBorder: "1px solid transparent",
      secondaryShadow: raiseSm,
      selectedFill: s.panel,
      selectedInk: c.accentText,
      selectedShadow: press,
      avatarFill: s.panel,
      avatarInk: c.accentText,
      avatarBorder: "none",
      brandFill: `radial-gradient(circle at 35% 30%, ${alpha("#ffffff", 0.55)}, ${accent} 55%, ${alpha(accent, 0.8)})`,
      brandBorder: "none",
      brandShadow: raiseSm,
      brandRadius: "999px",
    };
  }

  host.registerLook({
    id: "3d",
    label: "3D",
    description: "Raised soft panels. Buttons look physically pressed in.",
    frosted: false,
    background: (mode, R) => ({ colour: shades({ palette: { mode }, nxScheme: R }).ground }),
    tokens(theme) {
      const s = shades(theme);
      const c = inks(theme);
      const accent = c.accent;
      return {
        panelRadius: "22px",
        panelBorder: `1px solid ${theme.palette.mode === "light" ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.03)"}`,
        panelShadow: `9px 9px 18px ${s.dark}, -7px -7px 16px ${s.light}`,
        panelFill: s.panel,
        mainTileRadius: "16px",
        tileRadius: "16px",
        miniPanelRadius: "16px",
        tileFill: s.tile,
        tileBorder: "0 solid transparent",
        tileShadow: `inset 4px 4px 8px ${s.dark}, inset -3px -3px 7px ${s.light}`,
        controlRadius: "16px",
        pillRadius: "999px",
        controlSurface: s.panel,
        controlRaise: `5px 5px 10px ${s.dark}, -4px -4px 9px ${s.light}`,
        controlPress: `inset 4px 4px 8px ${s.dark}, inset -3px -3px 7px ${s.light}`,
        knob: `linear-gradient(145deg, ${s.knobA}, ${s.knobB})`,
        knobShadow: `3px 3px 7px ${s.dark}, -2px -2px 5px ${s.light}`,
        trackOn: `linear-gradient(145deg, ${alpha(accent, 0.8)}, ${accent})`,
        accentInk: c.onAccent,
        accentSoft: alpha(accent, 0.14),
        chip: s.panel,
        glow: `0 0 14px ${alpha(accent, 0.4)}`,
        textGlow: `0 0 12px ${alpha(accent, 0.35)}`,
        // The rest of Nexternel in the same soft 3D: raised menu, cards and buttons, sunken fields.
        ...roles(theme, s),
      };
    },
  });
}
