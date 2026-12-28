import { useState, type ReactNode } from "react";
import { Box, Paper, Typography } from "@mui/material";
import HomeOutlinedIcon from "@mui/icons-material/HomeOutlined";
import { api } from "../api";
import { usePoll } from "../lib/usePanelPoll";

const ASK_MS = 30_000;

/**
 * Inside the App: which Nexternel this is. The version is always what the Nexternel at this address
 * answers now, never one remembered from before; without an answer there is no version to show.
 */
export function AppAddress({ action }: { action?: ReactNode }) {
  const [line, setLine] = useState("Checking…");
  usePoll(async () => {
    try {
      setLine(`Nexternel ${(await api.health()).version}`);
    } catch (err) {
      setLine("No answer");
      throw err;
    }
  }, ASK_MS);
  return (
    <Paper variant="inset" sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1.5, rowGap: 1, px: 1.5, py: 1.25, minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1.25, minWidth: 0, flex: "1 1 auto" }}>
        <HomeOutlinedIcon aria-hidden sx={{ color: "primary.main", flexShrink: 0 }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body1" sx={{ fontWeight: "fontWeightMedium", overflowWrap: "anywhere" }}>
            {window.location.host}
          </Typography>
          <Typography variant="body2" color="text.secondary" aria-live="polite">
            {line}
          </Typography>
        </Box>
      </Box>
      {action}
    </Paper>
  );
}
