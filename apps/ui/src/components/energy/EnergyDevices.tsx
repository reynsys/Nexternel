/** What each chosen device used in a period, and what it cost. */
import { useCallback, useState } from "react";
import { Box, Typography } from "@mui/material";
import { currencyOf, moneyText, type EnergyPeriod } from "@nexternel/domain";
import { api } from "../../api";
import { DEVICE_COLOURS, ELSE_COLOUR, usedText } from "../../lib/energy";
import { useLiveChanges } from "../../lib/live-changes";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { panelContentRootSx } from "../DashboardTileBody";
import { PanelNotice } from "../PanelNotice";
import { NoMeters } from "./NoMeters";

export function EnergyDevices({ period }: { period: EnergyPeriod }) {
  const [again, setAgain] = useState(0);
  const { data, error } = usePanelPoll(() => api.energyUse(period, null), 60_000, [period, again]);
  useLiveChanges(["energy"], useCallback(() => setAgain((n) => n + 1), []));
  const rows = data
    ? [
        ...[...data.devices].sort((a, b) => b.used - a.used).map((d) => ({ ...d, colour: d.colour ?? (DEVICE_COLOURS[0] as string) })),
        ...(data.everythingElse ? [{ ...data.everythingElse, name: data.restName ?? "Everything else", colour: data.restColour ?? ELSE_COLOUR }] : []),
      ]
    : [];
  useReportPanelItems({ ...ITEM_NEEDS.energyRow, count: Math.max(3, rows.length), across: 1 }, true);
  if (error) return <PanelNotice>{error}</PanelNotice>;
  if (!data) return null;
  if (!data.devices.length) return data.canChoose ? <NoMeters text="No devices chosen" button="Choose devices" tab="live" /> : <NoMeters text="No device measures its own power yet" />;
  const most = Math.max(...rows.map((r) => r.used), 0.001);
  const money = currencyOf(data.currency);
  const costs = rows.some((r) => r.cost !== null);
  return (
    <Box sx={panelContentRootSx({ containerType: "inline-size" })}>
      <Box
        role="table"
        sx={{
          display: "grid",
          gridTemplateColumns: `minmax(0, auto) minmax(16px, 1fr) auto${costs ? " auto" : ""}`,
          columnGap: 1.5,
          alignItems: "center",
          alignContent: "start",
          p: 1,
          // A narrow panel (a phone) gives the names the room of the bars.
          "@container (max-width: 360px)": { gridTemplateColumns: `minmax(0, 1fr) auto${costs ? " auto" : ""}`, "& .en-bar": { display: "none" } },
          // Narrower still: the name has its own line.
          "@container (max-width: 240px)": { gridTemplateColumns: "1fr auto", "& .en-bar": { display: "none" }, "& .en-name": { gridColumn: "1 / -1", pb: 0 }, "& .en-used": { textAlign: "left" } },
        }}
      >
        {rows.map((r) => (
          <Box key={r.id} role="row" sx={{ display: "contents" }}>
            <Typography className="en-name" role="cell" variant="body2" noWrap title={r.name} sx={{ py: 0.75 }}>
              {r.name}
            </Typography>
            <Box role="presentation" className="en-bar">
              <Box sx={{ height: 12, width: `${Math.max(r.used > 0 ? 2 : 0, (r.used / most) * 100)}%`, bgcolor: r.colour, borderRadius: "0 4px 4px 0" }} />
            </Box>
            <Typography className="en-used" role="cell" variant="body2" fontWeight="fontWeightBold" noWrap sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
              {usedText(r.used, "kWh")}
            </Typography>
            {costs ? (
              <Typography role="cell" variant="body2" noWrap sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                {r.cost === null ? "" : moneyText(r.cost, money)}
              </Typography>
            ) : null}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
