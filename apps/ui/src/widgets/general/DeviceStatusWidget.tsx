import { useMemo } from "react";
import { Box, Chip, Stack, Typography } from "@mui/material";
import { api, type DeviceRecord, type WidgetInstance } from "../../api";
import { panelContentRootSx, panelScrollSx } from "../../components/DashboardTileBody";
import { parseDeviceStatusConfig } from "./config";
import { genericTileLinesQuerySx } from "./tile-type";
import { usePanelPoll } from "../../lib/usePanelPoll";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useReportPanelItems } from "../../lib/panel-items-context";
import { PanelNotice } from "../../components/PanelNotice";
import { useWidgetBodyHeading } from "./heading";
import { formatLastSeen, connectivityChipColor, connectivityLabel, deviceConnectivityState } from "../../lib/device-utils";

export function DeviceStatusWidget({ widget }: { widget: WidgetInstance }) {
  const { offlineOnly } = parseDeviceStatusConfig(widget.config);
  const { data, error } = usePanelPoll(() => api.devices(), 30_000);
  const devices: DeviceRecord[] = data?.devices ?? [];
  const title = useWidgetBodyHeading(widget, "Devices");

  const online = devices.filter(
    (d) => d.isEnabled && deviceConnectivityState(d) === "online"
  ).length;
  const noRecent = devices.filter(
    (d) => d.isEnabled && deviceConnectivityState(d) === "no_recent_data"
  ).length;
  const offline = devices.filter(
    (d) => d.isEnabled && deviceConnectivityState(d) === "offline"
  ).length;
  const disabled = devices.filter((d) => !d.isEnabled).length;

  const list = useMemo(() => {
    const sorted = [...devices].sort((a, b) => {
      const aConn = deviceConnectivityState(a);
      const bConn = deviceConnectivityState(b);
      if (aConn !== bConn) {
        const order = { offline: 0, no_recent_data: 1, online: 2 } as const;
        return order[aConn] - order[bConn];
      }
      return a.name.localeCompare(b.name);
    });
    if (offlineOnly) {
      return sorted.filter((d) => deviceConnectivityState(d) === "offline");
    }
    return sorted;
  }, [devices, offlineOnly]);
  useReportPanelItems({ ...ITEM_NEEDS.deviceRow, count: Math.max(1, list.length), across: 1 }, true);

  return (
    <Box
      sx={{
        height: "100%",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        minHeight: 0,
      }}
    >
      {title && (
        <Typography variant="subtitle2" noWrap sx={{ mb: 0.5, flexShrink: 0 }}>
          {title}
        </Typography>
      )}
      <Box sx={panelContentRootSx(genericTileLinesQuerySx)}>
      {/* Totals as one line of words; it wraps only when the numbers are very long. */}
      <Typography variant="body2" fontWeight="fontWeightMedium" sx={{ mb: 0.75, flexShrink: 0, p: 1 }}>
        {[
          `${online} online`,
          noRecent > 0 ? `${noRecent} no recent data` : null,
          `${offline} offline`,
          disabled > 0 ? `${disabled} switched off` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Typography>
      {error && <PanelNotice>{error}</PanelNotice>}
      <Box sx={{ flex: 1, minHeight: 0, ...panelScrollSx }}>
        {list.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            {offlineOnly ? "No offline devices." : "No devices registered."}
          </Typography>
        ) : (
          <Stack spacing={0.5}>
            {list.map((d) => {
              const connectivity = deviceConnectivityState(d);
              return (
              <Box key={d.id} sx={{ px: 1, py: 0.35, minWidth: 0 }}>
                {/* The state sits on the name line, so the area and date below get the whole width. */}
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                  <Typography variant="subtitle2" noWrap sx={{ minWidth: 0 }}>
                    {d.name}
                  </Typography>
                  <Chip
                    size="small"
                    label={!d.isEnabled ? "Switched off" : connectivityLabel(connectivity)}
                    color={!d.isEnabled ? "default" : connectivityChipColor(connectivity)}
                    sx={{ height: 24, flexShrink: 0 }}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" noWrap display="block">
                  {d.roomName ?? "No area"} · {formatLastSeen(d.lastSeenAt)}
                </Typography>
              </Box>
            );
            })}
          </Stack>
        )}
      </Box>
      </Box>
    </Box>
  );
}
