/**
 * Floor plan panel: the home drawn on the Areas page, with its lamps lit as they are now. Press a lamp
 * to switch it on or off; press an Area to see its tiles. The View and Light are chosen in the panel's
 * Edit window (Look tab); a home with more than one floor gets a button per floor.
 */
import { useEffect, useMemo, useState } from "react";
import { Box, Dialog, DialogActions, DialogContent, DialogTitle, Button, Stack, Typography, useMediaQuery, useTheme } from "@mui/material";
import { shapeBounds, type FloorPlan } from "@nexternel/domain";
import { api, type Capability } from "../api";
import { FloorPlanPicture } from "../components/floor-plan/FloorPlanPicture";
import { Segmented } from "../components/Segmented";
import { useLiveChanges } from "../lib/live-changes";
import { useNarrowScreen, useReportPanelItems } from "../lib/panel-items-context";
import { eveningNow, readFloorPlanPanel, type SunTimes } from "../lib/floor-plan-panel";
import { lampLight, lampsOfArea, sceneFloor, type PlanItem } from "../lib/floor-plan-view";
import { useOptionalDashboardDataRuntime } from "../lib/dashboard-data-runtime/DashboardDataRuntimeContext";
import { isDeviceControlKind } from "../widgets/control/control-view";
import { useSkin } from "../skins/SkinProvider";
import { FloorPlanAreaTiles } from "./FloorPlanAreaTiles";

type Loaded = { plan: FloorPlan; areaNames: Map<string, string>; sun: SunTimes };

const toItem = (c: Capability): PlanItem => ({ id: c.id, name: c.name, kind: c.kind, icon: c.icon, unit: c.unit, difference: c.difference, areaId: c.areaId, roomId: c.roomId, state: c.state });

export function FloorPlanPanel({ config }: { title?: string; config?: Record<string, unknown> }) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down("sm"));
  // where panels flow and grow (phone, upright tablet) the picture takes the shape of the home
  const narrow = useNarrowScreen();
  const { themePrefs } = useSkin();
  const runtime = useOptionalDashboardDataRuntime();
  const choice = readFloorPlanPanel(config);
  const [data, setData] = useState<Loaded | null>(null);
  const [items, setItems] = useState<PlanItem[]>([]);
  const [failed, setFailed] = useState(false);
  const [floorId, setFloorId] = useState<string | null>(null);
  const [openArea, setOpenArea] = useState<string | null>(null);
  /** A lamp pressed shows its new state at once, until the lamp reports it. */
  const [pressed, setPressed] = useState<Map<string, boolean>>(new Map());
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(() => new Date());

  useLiveChanges(["floor-plan", "rooms", "capabilities", "devices"], () => setReload((n) => n + 1));
  useEffect(() => {
    let gone = false;
    Promise.all([api.floorPlan(), api.capabilities()])
      .then(([fp, caps]) => {
        if (gone) return;
        setData({ plan: fp.plan, areaNames: new Map(fp.areas.map((a) => [a.id, a.name])), sun: fp.sun });
        setItems(caps.capabilities.map(toItem));
        setFailed(false);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [reload]);

  // the time of day (Follow the time), and today's sunrise and sunset again after midnight
  useEffect(() => {
    const t = window.setInterval(() => {
      const next = new Date();
      setNow((before) => {
        if (next.toDateString() !== before.toDateString()) setReload((n) => n + 1);
        return next;
      });
    }, 60_000);
    return () => window.clearInterval(t);
  }, []);

  // lamps as they are now: live from the dashboard
  // lights and readings on the plan follow live
  const lampIds = useMemo(() => (data ? [...data.plan.areas.flatMap((a) => lampsOfArea(items, a.areaId, data.plan).map((l) => l.id)), ...data.plan.readings.map((r) => r.itemId)] : []), [data, items]);
  const [liveTick, setLiveTick] = useState(0);
  useEffect(() => (runtime && lampIds.length ? runtime.capabilities.subscribe(lampIds, () => setLiveTick((n) => n + 1)) : undefined), [runtime, lampIds.join("|")]);
  const liveItems = useMemo(
    () =>
      items.map((i) => {
        const state = runtime?.capabilities.get(i.id) ?? i.state;
        const want = pressed.get(i.id);
        if (want === undefined) return state === i.state ? i : { ...i, state };
        const v = state?.value;
        const value = v && typeof v === "object" ? { ...(v as object), on: want } : want;
        return { ...i, state: { value } };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, runtime, liveTick, pressed]
  );
  // a pressed lamp's own report replaces what was shown
  useEffect(() => setPressed(new Map()), [liveTick, items]);

  const floors = data ? data.plan.floors.filter((f) => data.plan.areas.some((a) => a.floorId === f.id)) : [];
  const shown = floors.find((f) => f.id === floorId) ?? floors[0] ?? null;
  const floor = useMemo(
    () => (data && shown ? sceneFloor(data.plan, shown.id, data.areaNames, liveItems) : null),
    [data, shown?.id, liveItems]
  );

  const view = choice.view === "auto" ? (phone ? "above" : "3d") : choice.view;
  const evening = eveningNow(choice.light, data?.sun ?? null, now);
  const style = useMemo(
    () => ({ view, light: evening ? ("evening" as const) : ("day" as const), glass: themePrefs.lookId === "hud", furniture: choice.furniture, shadows: true }),
    [view, evening, themePrefs.lookId, choice.furniture]
  );

  const shape = useMemo(() => {
    if (!floor) return 1;
    const b = shapeBounds(floor.areas.flatMap((a) => a.corners));
    const ratio = (b.x1 - b.x0 + 1) / (b.y1 - b.y0 + 1);
    return style.view === "above" ? Math.min(2, Math.max(0.7, ratio)) : 1.4;
  }, [floor, style.view]);
  // A phone gives the panel the height of the picture (like a camera), also when it was arranged wider than the phone
  useReportPanelItems(floor ? { count: 1, across: 1, minPx: 260, aspect: shape, extraPx: floors.length > 1 ? 56 : 0 } : null);

  async function pressLamp(id: string) {
    const item = liveItems.find((i) => i.id === id);
    if (!item) return;
    const on = lampLight(item).level > 0;
    setPressed((m) => new Map(m).set(id, !on));
    try {
      if (isDeviceControlKind(item.kind)) await api.control(id, { on: !on });
      else {
        const res = await api.command(id, on ? "off" : "on");
        runtime?.applyCapabilityState({ capabilityId: id, value: res.value, quality: "good", updatedAt: new Date().toISOString() });
      }
    } catch {
      setPressed((m) => {
        const next = new Map(m);
        next.delete(id);
        return next;
      });
    }
  }

  if (failed) return <Message text="The floor plan could not be loaded." />;
  if (!data) return null;
  if (!floor) return <Message text="Nothing is drawn yet: draw your home in Areas → Floor plan." />;

  return (
    <Stack sx={{ height: "100%", minHeight: 0, gap: 1 }}>
      {floors.length > 1 ? (
        <Box sx={{ px: 1, pt: 1 }}>
          <Segmented label="Floor" value={shown!.id} onChange={setFloorId} options={floors.map((f) => ({ value: f.id, label: f.name }))} />
        </Box>
      ) : null}
      <Box sx={[{ position: "relative", borderRadius: "inherit", overflow: "hidden" }, narrow ? { aspectRatio: String(shape), flex: "1 1 auto", minHeight: 0, maxHeight: "75vh" } : { flex: 1, minHeight: 0 }]}>
        <FloorPlanPicture floor={floor} style={style} onLamp={(id) => void pressLamp(id)} onArea={runtime ? setOpenArea : undefined} />
      </Box>
      {openArea ? (
        <Dialog open onClose={() => setOpenArea(null)} fullWidth maxWidth="sm">
          <DialogTitle>{data.areaNames.get(openArea) ?? ""}</DialogTitle>
          <DialogContent>
            <FloorPlanAreaTiles areaId={openArea} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setOpenArea(null)}>Close</Button>
          </DialogActions>
        </Dialog>
      ) : null}
    </Stack>
  );
}

function Message({ text }: { text: string }) {
  return (
    <Box sx={{ height: "100%", display: "grid", placeItems: "center", p: 2 }}>
      <Typography variant="body2" color="text.secondary" textAlign="center">
        {text}
      </Typography>
    </Box>
  );
}
