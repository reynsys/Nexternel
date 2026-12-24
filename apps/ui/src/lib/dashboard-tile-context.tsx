import { createContext, useContext, type ReactNode } from "react";
import type { PanelHeading } from "./panel-heading";
import { DEFAULT_ITEM_DISPLAY, type PanelItemDisplay } from "./panel-item-display";
import type { StatusLook } from "../components/status-light/StatusLight";
import type { SwitchStyleId } from "./switch-styles";

export type PanelTitleTileSnapshot = PanelHeading & {
  rangeNote: string | null;
};

/** What a panel's content puts in its title: another name while it shows something else, and buttons. */
export type PanelTitleExtras = {
  title: string | null;
  tools: ReactNode;
  /** A shorter form of one title ("Dec 2026" for "December 2026"), for when that title does not fit. */
  short?: { of: string; is: string } | null;
};

export type DashboardTileChrome = {
  /** When false, widget bodies must not render their own headings (the title tile owns the title). */
  showBodyHeading: boolean;
  /**
   * When false, the title tile already shows the area, so item content must not repeat it.
   * Multi-item panels leave this true so each item can show its own area.
   */
  showItemContext: boolean;
  /**
   * When false, the title tile already shows the only item's name.
   * Multi-item panels leave this true so each item can show its name at the top.
   */
  showItemLabel: boolean;
  /** Dashboard panels only: title tile computed in SectionGrid (null elsewhere). */
  titleTile: PanelTitleTileSnapshot | null;
  /** The panel's Names & icons settings for its items. */
  itemDisplay: PanelItemDisplay;
  /** How this panel shows status lights (absent outside dashboards = no lights). */
  statusLook?: StatusLook | null;
  /** How this panel draws its switches (absent = the classic toggle). */
  switchStyle?: SwitchStyleId;
  /** Its switches, lights and fans have a Timer button. */
  timerButton?: boolean;
  /** The dashboard is being edited: readings without limits show their empty "set limits" light. */
  editing?: boolean;
  /** Dashboard panels only: the content's own part of the title (the calendar's month buttons). */
  setTitleExtras?: (extras: PanelTitleExtras | null) => void;
};

const defaultChrome: DashboardTileChrome = {
  showBodyHeading: true,
  showItemContext: true,
  showItemLabel: true,
  titleTile: null,
  itemDisplay: DEFAULT_ITEM_DISPLAY,
};

export const DashboardTileContext = createContext<DashboardTileChrome>(defaultChrome);

export function useDashboardTileChrome(): DashboardTileChrome {
  return useContext(DashboardTileContext);
}
