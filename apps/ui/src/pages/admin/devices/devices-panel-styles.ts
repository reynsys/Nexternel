import { alpha, type SxProps, type Theme } from "@mui/material/styles";
import type { SystemStyleObject } from "@mui/system";
import { insetStyle } from "../../../skins/surfaceStyles";

/** Outer shell shared by navigator and detail pane: a card, as the Look draws cards. */
export function devicesPanelChromeSx(surface: Record<string, unknown>, theme: Theme): SxProps<Theme> {
  return {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    minHeight: 0,
    borderRadius: 2,
    border: theme.nx.cardBorder,
    overflow: "hidden",
    ...surface,
    boxShadow:
      theme.nx.cardShadow ||
      (theme.palette.mode === "dark" ? "inset 0 1px 0 rgba(255,255,255,0.05)" : "0 1px 3px rgba(15, 23, 42, 0.08)"),
  };
}

export function devicesPanelHeaderSx(theme: Theme): SxProps<Theme> {
  return {
    px: 2,
    py: 1.5,
    borderBottom: "1px solid",
    borderColor: "divider",
    bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === "dark" ? 0.08 : 0.05),
    flexShrink: 0,
  };
}

export function devicesPanelBodySx(): SxProps<Theme> {
  return {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    p: 2,
  };
}

export function devicesNavItemSx(theme: Theme, selected: boolean): SxProps<Theme> {
  const n = theme.nx;
  const chosen = {
    backgroundColor: n.choiceSelectedFill,
    // The soft fill carries ordinary text (a selected menu entry's ink is for the strong fill).
    color: theme.palette.text.primary,
    boxShadow: n.choiceSelectedShadow,
  };
  // A row of the area's list box (DeviceNavigator): edge to edge, the list draws the lines between rows;
  // the chosen row keeps its own outline, drawn inside the row so it never covers a line.
  return {
    mx: 0,
    my: 0,
    px: 1.5,
    py: 1.1,
    borderRadius: 0,
    alignItems: "flex-start",
    border: 0,
    ...(selected ? { outline: n.choiceSelectedBorder || `1px solid ${theme.palette.primary.main}`, outlineOffset: -1 } : {}),
    transition: theme.transitions.create(["background-color", "border-color"], {
      duration: theme.transitions.duration.shorter,
    }),
    ...(selected ? chosen : {}),
    "&:hover": selected ? { ...chosen, filter: "brightness(1.08)" } : { bgcolor: theme.palette.action.hover },
    "&.Mui-selected, &.Mui-selected:hover": selected ? chosen : {},
  };
}

/** A group of actions inside the detail pane: a box inside a card. */
export function devicesActionGroupSx(theme: Theme): SystemStyleObject<Theme> {
  return { p: 2, ...insetStyle(theme.nx) };
}

export const devicesOutlinedButton = {
  size: "small" as const,
  variant: "outlined" as const,
};

export const devicesContainedButton = {
  size: "small" as const,
  variant: "contained" as const,
};
