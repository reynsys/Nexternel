import { LivePower } from "../components/energy/LivePower";
import { EnergyDevices } from "../components/energy/EnergyDevices";
import { UseAndCost } from "../components/energy/UseAndCost";
import { useDashboardTileChrome } from "../lib/dashboard-tile-context";
import { readEnergyPanel } from "../lib/energy";
import { Box, Typography } from "@mui/material";

type Props = {
  title?: string;
  config?: Record<string, unknown>;
};

/** The Energy panel: use and cost, the power now, or the devices that use it (its Edit menu → Content). */
export function EnergyPanel({ title, config }: Props) {
  const { show, period } = readEnergyPanel(config);
  const { showBodyHeading } = useDashboardTileChrome();
  return (
    <Box sx={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {showBodyHeading && title ? (
        <Typography variant="subtitle2" noWrap sx={{ mb: 0.5, flexShrink: 0 }}>
          {title}
        </Typography>
      ) : null}
      {show === "live" ? <LivePower /> : show === "devices" ? <EnergyDevices period={period} /> : <UseAndCost key={period} startWith={period} />}
    </Box>
  );
}
