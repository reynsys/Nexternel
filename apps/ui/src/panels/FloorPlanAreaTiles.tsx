/**
 * An Area's tiles, as a Controls panel and a Status panel for that Area would show them: opened by
 * pressing an Area on a Floor plan panel. Switches work here as on any panel (same tiles, same live state).
 */
import { useEffect, useRef, useState } from "react";
import { Box, CircularProgress, Stack } from "@mui/material";
import { PanelSizeProvider } from "../lib/panel-size-context";
import type { PanelScopeConfig } from "../lib/panel-scope";
import { ControlsPanel } from "./ControlsPanel";
import { StatusPanel } from "./StatusPanel";
import { PanelResponsiveSurface } from "./responsive";
import { useResolvedPanel } from "./useResolvedPanel";

export function FloorPlanAreaTiles({ areaId }: { areaId: string }) {
  const scope: PanelScopeConfig = { areaIds: [areaId], contentMode: "auto" };
  const controls = useResolvedPanel("panel.controls", scope, null);
  const status = useResolvedPanel("panel.status", scope, null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const ro = new ResizeObserver(() => setWidth(box.clientWidth));
    ro.observe(box);
    setWidth(box.clientWidth);
    return () => ro.disconnect();
  }, []);

  const loading = controls.loading || status.loading;
  const parts = [
    controls.capabilities.length ? { kind: "panel.controls", caps: controls.capabilities } : null,
    status.capabilities.length ? { kind: "panel.status", caps: status.capabilities } : null,
  ].filter((p) => p !== null);

  return (
    <Box ref={boxRef} sx={{ minHeight: 120 }}>
      {loading ? (
        <Box sx={{ display: "grid", placeItems: "center", py: 4 }}>
          <CircularProgress size={24} />
        </Box>
      ) : (
        <Stack spacing={2}>
          {(parts.length ? parts : [{ kind: "panel.controls", caps: [] }]).map((p) => {
            const rows = Math.max(1, Math.ceil(p.caps.length / Math.max(1, Math.floor(width / 160))));
            return (
              <PanelSizeProvider key={p.kind} value={{ width, height: rows * 120 }}>
                <PanelResponsiveSurface panelType={p.kind}>
                  <Box sx={{ height: rows * 120 }}>
                    {p.kind === "panel.controls" ? <ControlsPanel capabilities={p.caps} /> : <StatusPanel capabilities={p.caps} />}
                  </Box>
                </PanelResponsiveSurface>
              </PanelSizeProvider>
            );
          })}
        </Stack>
      )}
    </Box>
  );
}
