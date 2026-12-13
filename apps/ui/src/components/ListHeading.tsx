import type { ReactNode } from "react";
import { Box, Typography, alpha } from "@mui/material";

/**
 * A heading inside a framed list: a grey bar like the headings in Nexternel's other lists. It stays
 * in view while the list scrolls. Used by the To-do list and the Radio.
 */
export function ListHeading({ label, count, action }: { label: string; count?: number; action?: ReactNode }) {
  return (
    <Box
      sx={(t) => ({
        position: "sticky",
        top: 0,
        zIndex: 1,
        display: "flex",
        alignItems: "center",
        gap: 1,
        minHeight: 40,
        px: 1.5,
        flexShrink: 0,
        backgroundColor: t.palette.background.paper,
        backgroundImage: `linear-gradient(${alpha(t.palette.text.primary, 0.08)}, ${alpha(t.palette.text.primary, 0.08)})`,
        borderBottom: `1px solid ${t.palette.divider}`,
        "&:not(:first-of-type)": { borderTop: `1px solid ${t.palette.divider}` },
      })}
    >
      <Typography variant="body2" sx={{ fontWeight: "fontWeightBold", flex: 1, minWidth: 0 }} noWrap>
        {count === undefined ? label : `${label} (${count})`}
      </Typography>
      {action}
    </Box>
  );
}

/** The rows under a heading: a plain list. */
export const listRowsSx = { listStyle: "none", m: 0, p: 0, display: "flex", flexDirection: "column" } as const;
