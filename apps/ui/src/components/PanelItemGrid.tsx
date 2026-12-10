import { Box } from "@mui/material";
import type { SxProps, Theme } from "@mui/material/styles";
import { Children, isValidElement, type ReactNode } from "react";
import { panelContentContainerSx } from "./DashboardTileBody";
import type { PanelItemDirection } from "../lib/panel-appearance";
import { usePanelItemsLink, useReportPanelItems } from "../lib/panel-items-context";
import type { PanelItems } from "../panels/flow-layout";
import {
  panelItemGridColumnCount,
  panelItemGridSx,
  type PanelAppearanceLayout,
  type PanelItemGridRowSize,
} from "../lib/panel-item-grid";

type Props = {
  layout?: PanelAppearanceLayout;
  direction?: PanelItemDirection;
  rowSize?: PanelItemGridRowSize;
  /** When omitted, counts valid React children. */
  itemCount?: number;
  header?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  rootSx?: SxProps<Theme>;
  gridSx?: SxProps<Theme>;
  /**
   * The least room one item needs to be read and pressed. On a narrow screen items go under each other
   * instead of shrinking, and the panel grows to hold them.
   */
  itemNeeds?: Omit<PanelItems, "count" | "across">;
};

function countGridChildren(children: ReactNode): number {
  return Children.toArray(children).filter(isValidElement).length;
}

/** Shared grid for Status, Controls, Charts, Camera, and future multi-item panels. */
export function PanelItemGrid({
  layout = "card",
  direction = "across",
  rowSize = "standard",
  itemCount,
  header,
  footer,
  children,
  rootSx,
  gridSx,
  itemNeeds,
}: Props) {
  const count = itemCount ?? countGridChildren(children);
  const across = panelItemGridColumnCount(layout, count, direction);
  useReportPanelItems(itemNeeds ? { ...itemNeeds, count, across } : null);
  const link = usePanelItemsLink();
  const maxAcross = itemNeeds ? link?.across ?? undefined : undefined;
  return (
    <Box sx={panelContentContainerSx(rootSx)}>
      {header}
      <Box
        sx={[
          panelItemGridSx({ layout, direction, rowSize, itemCount: count, maxAcross }),
          ...(Array.isArray(gridSx) ? gridSx : gridSx ? [gridSx] : []),
        ]}
      >
        {children}
      </Box>
      {footer}
    </Box>
  );
}
