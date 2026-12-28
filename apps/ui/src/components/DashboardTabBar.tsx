import { dashboardPath } from "../lib/dashboard-path";
import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Button, Stack, Tooltip, Typography } from "@mui/material";
import { LookDecor } from "../skins/looks/LookDecor";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import AddIcon from "@mui/icons-material/Add";
import { leaveThen } from "../lib/leave-guard";
import { NewDashboardDialog } from "./NewDashboardDialog";
import { api, type DashboardSummary } from "../api";
import { getDashboardIcon } from "../lib/dashboard-icons";
import { NotificationBell } from "./NotificationBell";
import { useSkin } from "../skins/SkinProvider";
import { solidFrameStyles } from "../skins/surfaceStyles";
import { useLiveChanges } from "../lib/live-changes";
import { displayPath, useDisplayMode } from "../lib/display-mode";
import type { ShownRoomNav } from "../lib/room-nav";
import { useDashboardSwipe } from "../lib/use-dashboard-swipe";
import { RoomMenu } from "./RoomMenu";
import { ArrangeArrows, ArrangeGrip } from "./ArrangeControls";
import { ARRANGE_ATTR, useArrangeDashboards } from "../lib/use-arrange-dashboards";

type Props = {
  activeId?: string;
  refreshKey?: number;
  editMode?: boolean;
  /** Show gear / enter Dashboard options */
  canEdit?: boolean;
  /** Enter Dashboard options (layout edit + manage). */
  onDashboardOptions?: () => void;
  /** May clear all notifications (bell beside the cog). */
  canClearNotifications?: boolean;
  /** Which form to draw (lib/room-nav.ts); the page decides from the person's choice and the screen. */
  variant?: ShownRoomNav;
};

/**
 * Dashboard tabs + top-right gear.
 * Gear opens Dashboard options (edit mode) — not a choice menu.
 */
export function DashboardTabBar({
  activeId,
  refreshKey = 0,
  editMode = false,
  canEdit = true,
  onDashboardOptions,
  canClearNotifications = false,
  variant = "tabs",
}: Props) {
  const { skin } = useSkin();
  const display = useDisplayMode();
  const navigate = useNavigate();
  const [dashboards, setDashboards] = useState<DashboardSummary[]>([]);
  const tabsRef = useRef<HTMLDivElement>(null);

  /** Keep the open dashboard's tab visible when the row is wider than the screen. */
  useEffect(() => {
    const active = tabsRef.current?.querySelector<HTMLElement>("[data-nx-active-tab]");
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId, dashboards]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Dashboards added, renamed or reordered on another screen.
  const [liveKey, setLiveKey] = useState(0);
  useLiveChanges(["dashboards"], () => setLiveKey((k) => k + 1));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (liveKey === 0) setLoading(true); // a live refresh keeps the tabs on screen
      try {
        const res = await api.dashboards();
        if (!cancelled) {
          setDashboards(res.dashboards);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load the dashboards.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey, liveKey]);

  // Moving to another dashboard asks first when the open one has unsaved changes.
  const go = (d: DashboardSummary) => {
    const path = dashboardPath(d, dashboards);
    leaveThen(() => navigate(display.active ? displayPath(path) + window.location.search : path));
  };
  const [adding, setAdding] = useState(false);
  // On a phone the dashboards row stays a plain row while editing: adding and putting dashboards in order
  // happen in a list (Dashboard settings → All dashboards), where every button has room and a name.
  const phone = variant === "phone" || variant === "phone-row";
  const phoneEditing = phone && editMode;
  // Adding and reordering are part of editing (or the only way forward when there is no dashboard yet).
  const canAdd = canEdit && !display.active && !phoneEditing && (editMode || (!loading && dashboards.length === 0));

  // Dashboards are put in order in one place on every screen: Dashboard settings → All dashboards
  // (a list with names and buttons). The menu itself stays as it looks outside editing — no grips or
  // arrows on its buttons (they crowded the dock).
  const arrange = useArrangeDashboards({
    dashboards,
    setDashboards,
    enabled: false,
    onError: setError,
  });
  // In a standing column (the rail) names show on the left, so they never cover the next button.
  const addButton = (size: number, tip?: "left") => (
    <Tooltip title="Add dashboard" placement={tip}>
      <Button
        variant="outlined"
        aria-label="Add dashboard"
        onClick={() => setAdding(true)}
        data-nx-room=""
        sx={{ minWidth: size, width: size, height: size, p: 0, flexShrink: 0 }}
      >
        <AddIcon fontSize="small" />
      </Button>
    </Tooltip>
  );
  const addDialog = (
    <NewDashboardDialog
      open={adding}
      onClose={() => setAdding(false)}
      onCreated={(id) => {
        setAdding(false);
        setLiveKey((k) => k + 1);
        leaveThen(() => navigate(`/dashboards/${id}`, { state: { startEditing: true } }));
      }}
    />
  );
  // The bell and the Dashboard Options cog travel with the room menu.
  // In the dock, rail and rooms-panel corner the cog is a button like the rooms beside it.
  const tools = (dir: "row" | "column", size = 44) => (
    <Stack direction={dir} alignItems="center" sx={{ flexShrink: 0, gap: "var(--nx-control-gap)" }}>
      {canAdd ? addButton(size, dir === "column" ? "left" : undefined) : null}
      {skin.id === "mui-dashboard" && !display.active ? <NotificationBell place="dashboard" canClear={canClearNotifications} tip={dir === "column" ? "left" : undefined} /> : null}
      {canEdit && !phoneEditing && (
        <Tooltip title="Edit dashboard" placement={dir === "column" ? "left" : undefined}>
          <Button
            variant={editMode ? "contained" : "outlined"}
            aria-label="Edit dashboard"
            aria-pressed={editMode}
            onClick={() => onDashboardOptions?.()}
            data-nx-room=""
            sx={{ minWidth: size, width: size, height: size, p: 0 }}
          >
            <SettingsOutlinedIcon fontSize="small" />
          </Button>
        </Tooltip>
      )}
    </Stack>
  );
  // Phones, their own choice: the dock in one row that slides under a finger (RoomMenu `scroll`), or the
  // row of dashboards at the top that stays on screen while scrolling. A sideways swipe on the dashboard
  // also moves to the next or previous one.
  useDashboardSwipe(phone && !editMode && !display.active && dashboards.length > 1, (dir) => {
    const at = dashboards.findIndex((d) => d.id === activeId);
    const next = dashboards[at + dir];
    if (at >= 0 && next) go(next);
  });
  if (variant === "dock" || variant === "rail" || variant === "phone") {
    return (
      <>
        <RoomMenu
          variant={variant === "phone" ? "dock" : variant}
          scroll={variant === "phone"}
          dashboards={dashboards}
          activeId={activeId}
          loading={loading}
          error={error}
          onGo={go}
          tools={tools}
          arrange={arrange}
        />
        {addDialog}
      </>
    );
  }

  return (
    <Stack
      data-nx-tabbar
      direction="row"
      alignItems="center"
      spacing={1}
      sx={(t) => ({
        minWidth: 0,
        position: "relative",
        // The phone's row stays under the Nexternel bar while the dashboard scrolls.
        ...(variant === "phone-row"
          ? { position: "sticky", top: "var(--nx-top-bar, 0px)", zIndex: t.zIndex.appBar - 1, ...solidFrameStyles(t), mx: -1, px: 1, pt: 0.5 }
          : {}),
        // Room for the Look's own line drawing under the tabs (core space rule).
        pb: `calc(4px + ${t.nx.barEdgeSpace})`,
        // The Look's room bar: its bottom line.
        borderBottom: t.nx.barEdge,
      })}
    >

      <Box
        ref={tabsRef}
        // Sliding the row must not also count as a swipe to another dashboard.
        data-nx-no-swipe=""
        sx={(t) => ({
          display: "flex",
          alignItems: "center",
          // The Look's spacing between room buttons, and room for their shadows inside the scroll area.
          gap: `max(${t.nx.barGap}, var(--nx-control-gap))`,
          minWidth: 0,
          flex: 1,
          overflowX: "auto",
          py: `calc(4px + ${t.nx.barInset} + var(--nx-decor-reach))`,
          px: `calc(${t.nx.barInset} + var(--nx-decor-reach))`,
          // Swipeable on touch screens; no scrollbar strip under the tabs.
          scrollSnapType: "x proximity",
          scrollbarWidth: "none",
          "&::-webkit-scrollbar": { display: "none" },
          "& > *": { scrollSnapAlign: "start" },
        })}
      >
        {loading && (
          <Typography variant="caption" color="text.secondary">
            Loading…
          </Typography>
        )}
        {!loading && error && (
          <Typography variant="caption" color="error">
            {error}
          </Typography>
        )}
        {!loading && !error && dashboards.length === 0 && (
          <Typography variant="caption" color="text.secondary">
            No dashboards.
          </Typography>
        )}
        {!loading &&
          dashboards.map((d, index) => {
            const Icon = getDashboardIcon(d.tabIcon);
            const active = d.id === activeId;
            const showLabel = d.showTabLabel !== false;
            const dragging = arrange.draggingId === d.id;
            const tab = (
              <Button
                key={d.id}
                size="small"
                data-nx-active-tab={active ? "" : undefined}
                variant={active ? "contained" : "outlined"}
                color={active ? "primary" : "inherit"}
                onClick={() => go(d)}
                startIcon={
                  <>
                    <ArrangeGrip d={d} arrange={arrange} />
                    <Icon fontSize="small" />
                  </>
                }
                sx={{
                  ...(dragging ? { opacity: 0.6, outline: "2px dashed", outlineColor: "primary.main", outlineOffset: 2 } : {}),
                  flexShrink: 0,
                  textTransform: "none",
                  minWidth: showLabel ? undefined : 40,
                  px: showLabel ? 1.5 : 1,
                  ...(showLabel
                    ? {}
                    : { "& .MuiButton-startIcon": { mr: 0 } }),
                }}
              >
                {showLabel ? (
                  <Box
                    component="span"
                    sx={{
                      maxWidth: 128,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {d.name}
                  </Box>
                ) : null}
              </Button>
            );
            const shown = showLabel ? (
              tab
            ) : (
              <Tooltip key={d.id} title={d.name}>
                <span>{tab}</span>
              </Tooltip>
            );
            if (!arrange.enabled) return <Fragment key={d.id}>{shown}</Fragment>;
            // While arranging: the grip finds this place by its mark; the open one has its arrows beside it.
            return (
              <Box key={d.id} {...{ [ARRANGE_ATTR]: d.id }} sx={{ display: "flex", alignItems: "center", gap: "var(--nx-control-gap)", flexShrink: 0 }}>
                {shown}
                {active ? <ArrangeArrows d={d} index={index} count={dashboards.length} arrange={arrange} axis="row" size={30} /> : null}
              </Box>
            );
          })}
        {!loading && canAdd ? addButton(34) : null}
      </Box>
      {addDialog}
      {skin.id === "mui-dashboard" && !display.active ? (
        <Box sx={{ display: { xs: "none", md: "flex" }, alignItems: "center" }}>
          <NotificationBell place="dashboard" canClear={canClearNotifications} />
        </Box>
      ) : null}
      {canEdit && !phoneEditing && (
        <Tooltip title="Edit dashboard">
          <Button
            size="small"
            variant={editMode ? "contained" : "outlined"}
            aria-label="Edit dashboard"
            aria-pressed={editMode}
            onClick={() => onDashboardOptions?.()}
            sx={{ minWidth: 34, width: 34, height: 34, p: 0, flexShrink: 0 }}
          >
            <SettingsOutlinedIcon fontSize="small" />
          </Button>
        </Tooltip>
      )}
      {/* Last, so the row's spacing does not shift the tabs; "!important" beats the row's gap margin. */}
      <Box sx={(t) => ({ position: "absolute", left: 0, right: 0, bottom: 0, height: t.nx.barEdgeSpace, pointerEvents: "none", ml: "0 !important" })}>
        <LookDecor slot="barEdge" />
      </Box>
    </Stack>
  );
}
