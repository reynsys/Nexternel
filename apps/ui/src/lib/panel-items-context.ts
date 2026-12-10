import { createContext, useContext, useEffect } from "react";
import type { PanelItems } from "../panels/flow-layout";
import { useSkin } from "../skins/SkinProvider";

/**
 * Between a dashboard panel and its section. The panel says what room its items need (how many, the
 * narrowest and lowest each can be), so a narrow screen (phone, upright tablet) can give it that room;
 * the section says back how the panel is shown. On a wide screen panels stay as arranged.
 */
export type PanelItemsLink = {
  report: (items: PanelItems | null) => void;
  /** Items side by side on this narrow screen (null = as arranged). */
  across: number | null;
  /** A narrow screen: panels flow in order and grow to fit; buttons are sized for a finger. */
  narrow: boolean;
  /** Width of the whole section's grid (px). */
  rowPx: number;
};

export const PanelItemsContext = createContext<PanelItemsLink | null>(null);

export function usePanelItemsLink(): PanelItemsLink | null {
  return useContext(PanelItemsContext);
}

/** True on a screen where panels flow and grow (phone, upright tablet). */
export function useNarrowScreen(): boolean {
  return useContext(PanelItemsContext)?.narrow ?? false;
}

/**
 * Say what room this panel's items need at Normal text size (null = no more than it has);
 * `growsWithText`: rows as tall as their text, so larger text needs more height.
 */
export function useReportPanelItems(items: PanelItems | null, growsWithText = false): void {
  const report = useContext(PanelItemsContext)?.report;
  const { textScale } = useSkin();
  const taller = (px: number | undefined) => px && Math.ceil(px * (growsWithText ? Math.max(1, textScale) : 1));
  const key = items ? JSON.stringify({ ...items, itemPx: taller(items.itemPx), extraPx: taller(items.extraPx) }) : null;
  useEffect(() => {
    if (!report || !key) return;
    report(JSON.parse(key) as PanelItems);
    return () => report(null);
  }, [report, key]);
}
