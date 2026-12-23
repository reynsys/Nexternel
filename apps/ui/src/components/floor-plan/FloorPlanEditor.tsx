/**
 * Areas page → Floor plan tab: drawing the home. Each Area is a shape on a floor (Rectangle, L shape or
 * Draw your own), dragged into place and pulled to size; doors and windows go on its walls; its lamps are
 * already inside and can be dragged to where they hang. Everything snaps to 10 cm and lines up with the
 * walls nearby. Nothing is kept until Save; Undo goes back one step at a time.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Alert, Box, Button, FormControlLabel, Paper, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem, Stack, Switch, TextField, Typography, useTheme } from "@mui/material";
import { alpha } from "@mui/material/styles";
import UndoIcon from "@mui/icons-material/Undo";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import CropSquareIcon from "@mui/icons-material/CropSquare";
import MeetingRoomOutlinedIcon from "@mui/icons-material/MeetingRoomOutlined";
import WindowOutlinedIcon from "@mui/icons-material/WindowOutlined";
import GestureIcon from "@mui/icons-material/Gesture";
import ChairOutlinedIcon from "@mui/icons-material/ChairOutlined";
import RotateRightIcon from "@mui/icons-material/RotateRight";
import PlaceOutlinedIcon from "@mui/icons-material/PlaceOutlined";
import LightbulbOutlinedIcon from "@mui/icons-material/LightbulbOutlined";
import DevicesOtherOutlinedIcon from "@mui/icons-material/DevicesOtherOutlined";
import SensorsOutlinedIcon from "@mui/icons-material/SensorsOutlined";
import {
  FURNITURE,
  FURNITURE_KINDS,
  furnitureBlocks,
  furnitureCorners,
  insideShape,
  isSimpleShape,
  lShapeCorners,
  rectangleCorners,
  shapeBounds,
  shapeMiddle,
  startingPlaces,
  type FloorPlan,
  type FloorPlanArea,
  type FloorPlanPoint,
} from "@nexternel/domain";
import { api, type AreaRecord } from "../../api";
import { EditWindow, errorText } from "../EditWindow";
import { useConfirm } from "../confirm";
import { Segmented } from "../Segmented";
import { setLeaveGuard } from "../../lib/leave-guard";
import { useLiveChanges } from "../../lib/live-changes";
import {
  DOOR_WIDTH,
  WINDOW_WIDTH,
  coversOther,
  floorWalls,
  newFurniture,
  stretchFurniture,
  turnFurniture,
  magnetLines,
  moveArea,
  moveCorner,
  moveSideSnapped,
  nearestWall,
  newId,
  openingAt,
  openingOnShape,
  sizeText,
  slideOpening,
  snapPoint,
  stretchOpening,
} from "../../lib/floor-plan-edit";
import { itemArea, lampLight, lampSpots, lampsOfArea, lampsToAdd, readingSpots, readingText, readingsToAdd, sceneFloor, type PlanItem } from "../../lib/floor-plan-view";
import { FloorPlanPicture, LAMP_ROUND } from "./FloorPlanPicture";
import { useSkin } from "../../skins/SkinProvider";
import { insetSx } from "../../skins/surfaceStyles";

/** L shape is drawn with this mark (the icon set has no L). */
const LShapeIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h8v8h8v8H4z" /></svg>
);

type Selected = { kind: "area"; id: string } | { kind: "opening"; id: string } | { kind: "lamp"; id: string } | { kind: "reading"; id: string } | { kind: "piece"; id: string } | null;
type Tool = null | "door" | "window" | "draw";
type Drag =
  | { kind: "area"; id: string; from: FloorPlanPoint; start: FloorPlan; area: FloorPlanArea; carry: { openings: string[]; lamps: string[]; readings: string[]; furniture: string[] } }
  | { kind: "piece"; id: string; from: FloorPlanPoint; at: FloorPlanPoint; start: FloorPlan }
  | { kind: "stretch"; id: string; start: FloorPlan }
  | { kind: "corner"; id: string; i: number; start: FloorPlan; area: FloorPlanArea }
  | { kind: "side"; id: string; i: number; from: FloorPlanPoint; start: FloorPlan; area: FloorPlanArea }
  | { kind: "opening"; id: string; start: FloorPlan }
  | { kind: "end"; id: string; end: "from" | "to"; start: FloorPlan }
  | { kind: "lamp"; id: string; from: FloorPlanPoint; at: FloorPlanPoint; start: FloorPlan }
  | { kind: "reading"; id: string; from: FloorPlanPoint; at: FloorPlanPoint; start: FloorPlan };

const same = (a: FloorPlan, b: FloorPlan) => JSON.stringify(a) === JSON.stringify(b);

export function FloorPlanEditor({ areas, items, canEdit, onAddArea, placeNew, onPlaced, tabs }: {
  areas: AreaRecord[];
  items: PlanItem[];
  canEdit: boolean;
  /** Add → Area: opens the Areas page's own window for a new Area. */
  onAddArea: () => void;
  /** A new Area made with Add → Area: put on the floor being shown, in a free spot, then onPlaced. */
  placeNew: string | null;
  onPlaced: () => void;
  /** The page's List / Floor plan tabs, shown at the top of the left column. */
  tabs: React.ReactNode;
}) {
  const theme = useTheme();
  const { confirm } = useConfirm();
  const { themePrefs } = useSkin();
  const [baseline, setBaseline] = useState<FloorPlan | null>(null);
  const [draft, setDraft] = useState<FloorPlan | null>(null);
  const [history, setHistory] = useState<FloorPlan[]>([]);
  const [floorId, setFloorId] = useState("ground");
  const [selected, setSelected] = useState<Selected>(null);
  const [tool, setTool] = useState<Tool>(null);
  const [drawn, setDrawn] = useState<FloorPlanPoint[]>([]);
  const [hover, setHover] = useState<FloorPlanPoint | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [floorWindow, setFloorWindow] = useState<{ id: string | null; name: string } | null>(null);
  // 2D = the drawing that is changed; 3D = the plan as a Floor plan panel shows it (its choices in the bar in the box)
  const [preview, setPreview] = useState(false);
  const [light, setLight] = useState<"day" | "evening">("day");
  const [glass, setGlass] = useState(themePrefs.lookId === "hud");
  const [showFurniture, setShowFurniture] = useState(true);
  const [furnitureMenu, setFurnitureMenu] = useState<HTMLElement | null>(null);
  const [deviceMenu, setDeviceMenu] = useState<HTMLElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const [frozenBox, setFrozenBox] = useState<[number, number, number, number] | null>(null);
  const [pxPerM, setPxPerM] = useState(40);

  const areaNames = useMemo(() => new Map(areas.map((a) => [a.id, a.name])), [areas]);
  const changed = Boolean(draft && baseline && !same(draft, baseline));

  /** The saved plan; a home that never drew anything starts with every Area as a square on the first floor. */
  const load = useCallback(async () => {
    try {
      const { plan } = await api.floorPlan();
      const start = plan.areas.length || !areas.length
        ? plan
        : { ...plan, areas: startingPlaces(areas.length, []).map((corners, i) => ({ areaId: areas[i]!.id, floorId: plan.floors[0]!.id, corners, outside: false })) };
      setBaseline(start);
      setDraft(start);
      setHistory([]);
      setFloorId((f) => (start.floors.some((x) => x.id === f) ? f : start.floors[0]!.id));
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, [areas]);
  useEffect(() => {
    if (!draft) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  // a plan saved on another screen shows here, unless this one is being changed
  useLiveChanges(["floor-plan"], () => {
    if (!changed) void load();
  });

  useEffect(() => {
    if (!changed) return undefined;
    setLeaveGuard((go) => void confirm({ title: "Leave without saving?", confirmLabel: "Leave" }).then((yes) => yes && go()));
    return () => setLeaveGuard(null);
  }, [changed, confirm]);

  // scale for handles and text, which keep their size on screen at any zoom
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const ro = new ResizeObserver(() => setPxPerM(svg.getBoundingClientRect().width / Math.max(1, box[2])));
    ro.observe(svg);
    return () => ro.disconnect();
  });

  const onFloor = useMemo(() => (draft ? draft.areas.filter((a) => a.floorId === floorId) : []), [draft, floorId]);
  const walls = useMemo(() => (draft ? floorWalls(draft, floorId) : []), [draft, floorId]);
  const spots = useMemo(() => (draft ? lampSpots(draft, floorId, items) : new Map<string, FloorPlanPoint>()), [draft, floorId, items]);
  const rSpots = useMemo(() => (draft ? readingSpots(draft, floorId, items) : new Map<string, FloorPlanPoint>()), [draft, floorId, items]);
  const previewFloor = useMemo(() => (draft && preview ? sceneFloor(draft, floorId, areaNames, items) : null), [draft, preview, floorId, areaNames, items]);

  // what is shown: everything on this floor with room around it (kept still while dragging)
  const liveBox = useMemo((): [number, number, number, number] => {
    const pts = onFloor.flatMap((a) => a.corners);
    if (tool === "draw") pts.push(...drawn);
    if (!pts.length) return [-1, -1, 12, 8];
    const b = shapeBounds(pts);
    const w = Math.max(10, b.x1 - b.x0 + 1.6), h = Math.max(7, b.y1 - b.y0 + 1.6);
    // a strip on top kept free for the bar of choices, so it never covers the drawing
    const barRoom = 64 / Math.max(10, Math.round(pxPerM));
    return [(b.x0 + b.x1) / 2 - w / 2, (b.y0 + b.y1) / 2 - h / 2 - barRoom, w, h + barRoom];
  }, [onFloor, drawn, tool, pxPerM]);
  const box = frozenBox ?? liveBox;

  // Add → Area: once the new Area is in the list, it goes on this floor (one Undo step, kept with Save)
  useEffect(() => {
    if (!placeNew || !draft || !areas.some((a) => a.id === placeNew)) return;
    if (!draft.areas.some((a) => a.areaId === placeNew)) {
      const [corners] = startingPlaces(1, draft.areas.filter((a) => a.floorId === floorId).map((a) => a.corners));
      setHistory((h) => [...h.slice(-49), draft]);
      setDraft({ ...draft, areas: [...draft.areas, { areaId: placeNew, floorId, corners: corners!, outside: false }] });
      setSelected({ kind: "area", id: placeNew });
      setTool(null);
      setDrawn([]);
    }
    onPlaced();
  }, [placeNew, draft, areas, floorId, onPlaced]);
  const u = 1 / pxPerM; // metres per screen pixel

  if (!draft || !baseline) return error ? <Alert severity="error">{error}</Alert> : null;

  const plan = draft;
  const floors = plan.floors;
  const placedIds = new Set(plan.areas.map((a) => a.areaId));
  const notPlaced = areas.filter((a) => !placedIds.has(a.id));
  const selArea = selected?.kind === "area" ? plan.areas.find((a) => a.areaId === selected.id && a.floorId === floorId) ?? null : null;
  const selOpening = selected?.kind === "opening" ? plan.openings.find((o) => o.id === selected.id) ?? null : null;
  const selLamp = selected?.kind === "lamp" ? items.find((i) => i.id === selected.id) ?? null : null;
  const selReading = selected?.kind === "reading" ? items.find((i) => i.id === selected.id) ?? null : null;
  const selPiece = selected?.kind === "piece" ? plan.furniture.find((f) => f.id === selected.id && f.floorId === floorId) ?? null : null;

  /** One step of change: the old plan goes on the Undo list. */
  function change(next: FloorPlan, from: FloorPlan = plan) {
    if (same(next, from)) return;
    setHistory((h) => [...h.slice(-49), from]);
    setDraft(next);
  }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(history.slice(0, -1));
    setDraft(last);
    setSelected(null);
  }

  function toPlan(e: { clientX: number; clientY: number }): FloorPlanPoint {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  // ---- pressing and dragging ----
  function down(e: ReactPointerEvent<SVGElement>) {
    if (!canEdit) return;
    const t = (e.target as SVGElement).closest("[data-k]") as SVGElement | null;
    const k = t?.dataset.k;
    const id = t?.dataset.id ?? "";
    const i = Number(t?.dataset.i ?? -1);
    const p = toPlan(e);
    if (tool === "draw") {
      const lines = magnetLines(onFloor, selArea?.areaId ?? null);
      const pt = snapPoint(p, lines);
      if (drawn.length >= 3 && Math.hypot(pt[0] - drawn[0]![0], pt[1] - drawn[0]![1]) < 14 * u) finishDrawing();
      else setDrawn([...drawn, pt]);
      return;
    }
    if (tool === "door" || tool === "window") {
      const hit = nearestWall(walls, p, 24 * u + 0.1);
      if (hit) {
        const placed = openingAt(hit.wall, hit.t, hit.len, tool === "door" ? DOOR_WIDTH : WINDOW_WIDTH);
        if (placed) {
          const o = { id: newId(tool, plan.openings.map((x) => x.id)), floorId, kind: tool, ...placed };
          change({ ...plan, openings: [...plan.openings, o] });
          setSelected({ kind: "opening", id: o.id });
          setTool(null);
        }
      }
      return;
    }
    const area = plan.areas.find((a) => a.areaId === id);
    if (k === "area" && area) {
      setSelected({ kind: "area", id });
      drag.current = {
        kind: "area", id, from: p, start: plan, area,
        carry: {
          openings: plan.openings.filter((o) => o.floorId === floorId && openingOnShape(o, area.corners) && !onFloor.some((b) => b.areaId !== id && openingOnShape(o, b.corners))).map((o) => o.id),
          lamps: lampsOfArea(items, id, plan).map((l) => l.id).filter((lid) => plan.lamps.some((l) => l.itemId === lid)),
          readings: [...rSpots].filter(([, at]) => insideShape(at, area.corners)).map(([rid]) => rid),
          furniture: plan.furniture.filter((f) => f.floorId === floorId && insideShape(f.at, area.corners)).map((f) => f.id),
        },
      };
    } else if (k === "corner" && area) drag.current = { kind: "corner", id, i, start: plan, area };
    else if (k === "side" && area) drag.current = { kind: "side", id, i, from: p, start: plan, area };
    else if (k === "opening") {
      setSelected({ kind: "opening", id });
      drag.current = { kind: "opening", id, start: plan };
    } else if (k === "end") drag.current = { kind: "end", id, end: t!.dataset.end as "from" | "to", start: plan };
    else if (k === "piece") {
      setSelected({ kind: "piece", id });
      drag.current = { kind: "piece", id, from: p, at: plan.furniture.find((f) => f.id === id)!.at, start: plan };
    } else if (k === "stretch") drag.current = { kind: "stretch", id, start: plan };
    else if (k === "lamp") {
      setSelected({ kind: "lamp", id });
      drag.current = { kind: "lamp", id, from: p, at: spots.get(id) ?? p, start: plan };
    } else if (k === "reading") {
      setSelected({ kind: "reading", id });
      drag.current = { kind: "reading", id, from: p, at: rSpots.get(id) ?? p, start: plan };
    } else setSelected(null);
    if (drag.current) {
      setFrozenBox(box);
      (e.currentTarget as SVGElement).setPointerCapture?.(e.pointerId);
    }
  }

  function move(e: ReactPointerEvent<SVGElement>) {
    const p = toPlan(e);
    if (tool === "draw") setHover(snapPoint(p, magnetLines(onFloor, selArea?.areaId ?? null)));
    const d = drag.current;
    if (!d) return;
    const lines = magnetLines(d.start.areas.filter((a) => a.floorId === floorId), "id" in d ? d.id : null);
    const withArea = (corners: FloorPlanPoint[]) => ({ ...d.start, areas: d.start.areas.map((a) => (a.areaId === d.id ? { ...a, corners } : a)) });
    // an Area never covers another one: it stops where it would
    const fits = (next: FloorPlan) => !coversOther(next, d.id, next.areas.find((a) => a.areaId === d.id)!.corners);
    if (d.kind === "area") {
      const next = moveArea(d.start, d.id, d.area, [p[0] - d.from[0], p[1] - d.from[1]], lines, d.carry, d.start);
      if (fits(next)) setDraft(next);
    } else if (d.kind === "corner") {
      const next = withArea(moveCorner(d.area.corners, d.i, snapPoint(p, lines)));
      if (fits(next)) setDraft(next);
    } else if (d.kind === "side") {
      const by: FloorPlanPoint = [p[0] - d.from[0], p[1] - d.from[1]];
      for (let t = 1; t >= 0; t -= 0.02) {
        const next = withArea(moveSideSnapped(d.area.corners, d.i, [by[0] * t, by[1] * t], lines));
        if (fits(next)) {
          setDraft(next);
          break;
        }
      }
    }
    else if (d.kind === "opening" || d.kind === "end") {
      const startWalls = floorWalls(d.start, floorId);
      setDraft({
        ...d.start,
        openings: d.start.openings.map((o) => (o.id !== d.id ? o : d.kind === "opening" ? slideOpening(o, startWalls, p) : stretchOpening(o, d.end, p, startWalls))),
      });
    } else if (d.kind === "piece") {
      const at = snapPoint([d.at[0] + p[0] - d.from[0], d.at[1] + p[1] - d.from[1]], { xs: [], ys: [] });
      setDraft({ ...d.start, furniture: d.start.furniture.map((f) => (f.id === d.id ? { ...f, at } : f)) });
    } else if (d.kind === "stretch") {
      setDraft({ ...d.start, furniture: d.start.furniture.map((f) => (f.id === d.id ? stretchFurniture(f, p) : f)) });
    } else if (d.kind === "lamp") {
      const at = snapPoint([d.at[0] + p[0] - d.from[0], d.at[1] + p[1] - d.from[1]], { xs: [], ys: [] });
      setDraft({ ...d.start, lamps: [...d.start.lamps.filter((l) => l.itemId !== d.id), { itemId: d.id, at }] });
    } else if (d.kind === "reading") {
      const at = snapPoint([d.at[0] + p[0] - d.from[0], d.at[1] + p[1] - d.from[1]], { xs: [], ys: [] });
      setDraft({ ...d.start, readings: d.start.readings.map((x) => (x.itemId === d.id ? { ...x, at } : x)) });
    }
  }

  function up() {
    const d = drag.current;
    drag.current = null;
    setFrozenBox(null);
    if (d && draft && !same(draft, d.start)) setHistory((h) => [...h.slice(-49), d.start]);
  }

  // ---- buttons ----
  function setShape(kind: "rectangle" | "l") {
    if (!selArea) return;
    const b = shapeBounds(selArea.corners);
    const corners = kind === "rectangle" ? rectangleCorners(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0) : lShapeCorners(b.x0, b.y0, Math.max(1, b.x1 - b.x0), Math.max(1, b.y1 - b.y0));
    if (coversOther(plan, selArea.areaId, corners)) return setError("That shape would cover another Area.");
    change({ ...plan, areas: plan.areas.map((a) => (a.areaId === selArea.areaId ? { ...a, corners } : a)) });
  }
  function finishDrawing() {
    if (!selArea || drawn.length < 3 || !isSimpleShape(drawn)) return;
    if (coversOther(plan, selArea.areaId, drawn)) return setError("That shape would cover another Area.");
    change({ ...plan, areas: plan.areas.map((a) => (a.areaId === selArea.areaId ? { ...a, corners: drawn } : a)) });
    setTool(null);
    setDrawn([]);
    setHover(null);
  }
  function place(areaId: string) {
    const [corners] = startingPlaces(1, onFloor.map((a) => a.corners));
    change({ ...plan, areas: [...plan.areas, { areaId, floorId, corners: corners!, outside: false }] });
    setSelected({ kind: "area", id: areaId });
  }
  /** Remove an Area from the drawing (with its lights' places and its readings); the Area itself stays. */
  function removeArea(areaId: string) {
    const ids = new Set(items.filter((i) => itemArea(i) === areaId).map((l) => l.id));
    change({ ...plan, areas: plan.areas.filter((a) => a.areaId !== areaId), lamps: plan.lamps.filter((l) => !ids.has(l.itemId)), readings: plan.readings.filter((x) => !ids.has(x.itemId)) });
    setSelected(null);
  }
  /** Remove a light from the plan (and from Floor plan panels); the device itself is not touched. */
  function removeLamp(id: string) {
    const at = spots.get(id) ?? [0, 0];
    change({ ...plan, lamps: [...plan.lamps.filter((l) => l.itemId !== id), { itemId: id, at, hidden: true }] });
    setSelected(null);
  }
  /** Add → Device: a removed light back in its own Area (where it was, else the middle). */
  function addLamp(item: PlanItem) {
    const area = onFloor.find((a) => a.areaId === itemArea(item));
    if (!area) return;
    const was = plan.lamps.find((l) => l.itemId === item.id)?.at;
    const at = was && insideShape(was, area.corners) ? was : shapeMiddle(area.corners);
    change({ ...plan, lamps: [...plan.lamps.filter((l) => l.itemId !== item.id), { itemId: item.id, at, hidden: false }] });
    setSelected({ kind: "lamp", id: item.id });
    setTool(null);
    setDrawn([]);
  }
  /** Add → Device: a reading on the plan, in the middle of its Area. */
  function addReading(item: PlanItem) {
    const area = onFloor.find((a) => a.areaId === itemArea(item));
    if (!area) return;
    const [mx, my] = shapeMiddle(area.corners);
    change({ ...plan, readings: [...plan.readings.filter((x) => x.itemId !== item.id), { itemId: item.id, at: [mx, my + 0.6] }] });
    setSelected({ kind: "reading", id: item.id });
    setTool(null);
    setDrawn([]);
  }
  /** What Add → Device offers: removed lights and readings not shown yet, of the pressed Area (else of this floor). */
  const pressedArea = selArea ?? (selPiece ? onFloor.find((a) => insideShape(selPiece.at, a.corners)) : undefined)
    ?? (selLamp || selReading ? onFloor.find((a) => a.areaId === itemArea((selLamp ?? selReading)!)) : undefined);
  const deviceChoices = (pressedArea ? [pressedArea] : onFloor).flatMap((a) => [
    ...lampsToAdd(items, a.areaId, plan).map((item) => ({ item, areaId: a.areaId, lamp: true })),
    ...readingsToAdd(items, a.areaId, plan).map((item) => ({ item, areaId: a.areaId, lamp: false })),
  ]);

  /** A new piece on free floor in the chosen Area (or the Area of the chosen piece), else in the middle of what is shown. */
  function addPiece(kind: (typeof FURNITURE_KINDS)[number]) {
    const target = selArea ?? (selPiece ? onFloor.find((a) => insideShape(selPiece.at, a.corners)) : undefined);
    const at = target ? shapeMiddle(target.corners) : ([box[0] + box[2] / 2, box[1] + box[3] / 2] as FloorPlanPoint);
    const piece = newFurniture(kind, floorId, at, plan.furniture, target?.corners);
    change({ ...plan, furniture: [...plan.furniture, piece] });
    setSelected({ kind: "piece", id: piece.id });
    setTool(null);
  }
  async function save() {
    setBusy(true);
    try {
      const { plan: saved } = await api.saveFloorPlan(plan);
      setBaseline(saved);
      setDraft(saved);
      setHistory([]);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  function cancel() {
    setDraft(baseline);
    setHistory([]);
    setSelected(null);
    setTool(null);
    setDrawn([]);
  }
  async function saveFloor(w: { id: string | null; name: string }) {
    const name = w.name.trim();
    if (!name) throw new Error("Give the floor a name.");
    if (w.id) change({ ...plan, floors: plan.floors.map((f) => (f.id === w.id ? { ...f, name } : f)) });
    else {
      const id = newId("floor", plan.floors.map((f) => f.id));
      change({ ...plan, floors: [...plan.floors, { id, name }] });
      setFloorId(id);
    }
    setFloorWindow(null);
  }
  function removeFloor(id: string) {
    const rest = plan.floors.filter((f) => f.id !== id);
    const gone = new Set(plan.areas.filter((a) => a.floorId === id).map((a) => a.areaId));
    const lampIds = new Set(items.filter((i) => gone.has(i.areaId ?? i.roomId ?? "")).map((i) => i.id));
    change({ ...plan, floors: rest, areas: plan.areas.filter((a) => a.floorId !== id), openings: plan.openings.filter((o) => o.floorId !== id), lamps: plan.lamps.filter((l) => !lampIds.has(l.itemId)), readings: plan.readings.filter((x) => !lampIds.has(x.itemId)), furniture: plan.furniture.filter((f) => f.floorId !== id) });
    setFloorId(rest[0]!.id);
    setFloorWindow(null);
    setSelected(null);
  }

  // ---- drawing ----
  const pc = theme.palette;
  const wallColour = pc.text.primary;
  const accent = pc.primary.main;
  const handle = 12 * u, grab = 22 * u;
  const fontSize = 13 * u;
  const lampR = 13 * u;
  const pts = (c: readonly FloorPlanPoint[]) => c.map((p) => p.join(",")).join(" ");

  const svg = (
    <svg
      ref={svgRef}
      viewBox={box.join(" ")}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{ width: "100%", height: "100%", display: "block", touchAction: "none", cursor: tool ? "crosshair" : "default", userSelect: "none" }}
      role="img"
      aria-label="Floor plan"
    >
      <defs>
        <pattern id="fp-grid" width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0H0V1" fill="none" stroke={alpha(pc.text.primary, 0.08)} strokeWidth={u} />
        </pattern>
      </defs>
      <rect x={box[0] - 50} y={box[1] - 50} width={box[2] + 100} height={box[3] + 100} fill="url(#fp-grid)" />
      {onFloor.map((a) => {
        const on = selArea?.areaId === a.areaId;
        const lit = lampsOfArea(items, a.areaId, plan).some((l) => lampLight(l).level > 0);
        return (
          <polygon
            key={a.areaId}
            data-k="area"
            data-id={a.areaId}
            points={pts(a.corners)}
            fill={a.outside ? alpha("#6fa35a", 0.28) : on ? alpha(accent, 0.16) : lit ? alpha("#ffc878", 0.28) : alpha(pc.text.primary, 0.05)}
            stroke={a.outside ? alpha("#4f8a3a", 0.8) : "none"}
            strokeDasharray={a.outside ? `${6 * u} ${4 * u}` : undefined}
            strokeWidth={2 * u}
            style={{ cursor: canEdit ? "move" : "default" }}
          />
        );
      })}
      {walls.map((w, i) => (
        <line key={i} x1={w.from[0]} y1={w.from[1]} x2={w.to[0]} y2={w.to[1]} stroke={wallColour} strokeWidth={Math.max(0.15, 4 * u)} strokeLinecap="square" pointerEvents="none" />
      ))}
      {plan.openings.filter((o) => o.floorId === floorId).map((o) => {
        const on = selOpening?.id === o.id;
        const len = Math.hypot(o.to[0] - o.from[0], o.to[1] - o.from[1]) || 1;
        const n: FloorPlanPoint = [-(o.to[1] - o.from[1]) / len, (o.to[0] - o.from[0]) / len];
        return (
          <g key={o.id}>
            <line x1={o.from[0]} y1={o.from[1]} x2={o.to[0]} y2={o.to[1]} stroke={pc.background.paper} strokeWidth={Math.max(0.15, 4 * u) + 2 * u} pointerEvents="none" />
            {o.kind === "window" ? (
              <line x1={o.from[0]} y1={o.from[1]} x2={o.to[0]} y2={o.to[1]} stroke="#5aaed0" strokeWidth={4 * u} pointerEvents="none" />
            ) : (
              <path d={`M${o.from[0]} ${o.from[1]} L${o.from[0] + n[0] * len} ${o.from[1] + n[1] * len} A${len} ${len} 0 0 1 ${o.to[0]} ${o.to[1]}`} fill="none" stroke={alpha(pc.text.primary, 0.55)} strokeWidth={1.5 * u} pointerEvents="none" />
            )}
            <line data-k="opening" data-id={o.id} x1={o.from[0]} y1={o.from[1]} x2={o.to[0]} y2={o.to[1]} stroke={on ? accent : "transparent"} strokeOpacity={on ? 0.5 : 0} strokeWidth={grab} style={{ cursor: canEdit ? "grab" : "default" }} />
            {on && canEdit
              ? (["from", "to"] as const).map((end) => (
                  <circle key={end} data-k="end" data-id={o.id} data-end={end} cx={o[end][0]} cy={o[end][1]} r={handle * 0.7} fill={pc.background.paper} stroke={accent} strokeWidth={2.5 * u} style={{ cursor: "ew-resize" }} />
                ))
              : null}
          </g>
        );
      })}
      {plan.furniture.filter((f) => f.floorId === floorId).map((f) => {
        const on = selPiece?.id === f.id;
        const outline = furnitureCorners(f);
        return (
          <g key={f.id} data-k="piece" data-id={f.id} style={{ cursor: canEdit ? "grab" : "default" }}>
            <polygon points={pts(outline)} fill={alpha(pc.background.paper, 0.55)} stroke={on ? accent : alpha(pc.text.primary, 0.5)} strokeWidth={(on ? 2.5 : 1.2) * u} />
            {furnitureBlocks(f).map((b, i) => {
              const sideways = f.turn === 90 || f.turn === 270;
              const w = sideways ? b.size[1] : b.size[0], d = sideways ? b.size[0] : b.size[1];
              return <rect key={i} x={b.at[0] - w / 2} y={b.at[1] - d / 2} width={w} height={d} rx={Math.min(b.round, w / 2, d / 2)} fill={b.colour} fillOpacity={0.75} stroke={alpha(pc.text.primary, 0.35)} strokeWidth={0.8 * u} pointerEvents="none" />;
            })}
          </g>
        );
      })}
      {selPiece && canEdit ? (
        <rect data-k="stretch" data-id={selPiece.id} x={furnitureCorners(selPiece)[2]![0] - handle / 2} y={furnitureCorners(selPiece)[2]![1] - handle / 2} width={handle} height={handle} rx={handle * 0.2} fill={pc.background.paper} stroke={accent} strokeWidth={2.5 * u} style={{ cursor: "nwse-resize" }} />
      ) : null}
      {onFloor.map((a) => {
        const [mx, my] = shapeMiddle(a.corners);
        return (
          <text key={a.areaId} x={mx} y={my} fontSize={fontSize} fontWeight={theme.typography.fontWeightBold} textAnchor="middle" dominantBaseline="middle" fill={pc.text.primary} pointerEvents="none" stroke={pc.background.paper} strokeWidth={3 * u} paintOrder="stroke">
            {areaNames.get(a.areaId) ?? ""}
          </text>
        );
      })}
      {[...spots].map(([id, at]) => {
        const item = items.find((x) => x.id === id);
        const lit = item ? lampLight(item).level > 0 : false;
        const on = selLamp?.id === id;
        return (
          <g key={id} data-k="lamp" data-id={id} style={{ cursor: canEdit ? "grab" : "default" }}>
            <rect x={at[0] - lampR * (on ? 1.25 : 1)} y={at[1] - lampR * (on ? 1.25 : 1)} width={2 * lampR * (on ? 1.25 : 1)} height={2 * lampR * (on ? 1.25 : 1)} rx={LAMP_ROUND * 2 * lampR * (on ? 1.25 : 1)} fill={lit ? "#ffc23d" : pc.background.paper} stroke={on ? accent : lit ? "#b9791f" : alpha(pc.text.primary, 0.45)} strokeWidth={(on ? 3 : 1.5) * u} />
            <path transform={`translate(${at[0] - lampR * 0.75} ${at[1] - lampR * 0.75}) scale(${(lampR * 1.5) / 24})`} d="M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7" fill={lit ? "#5a3a08" : alpha(pc.text.primary, 0.6)} pointerEvents="none" />
          </g>
        );
      })}
      {[...rSpots].map(([id, at]) => {
        const item = items.find((x) => x.id === id);
        if (!item) return null;
        const text = readingText(item);
        const on = selReading?.id === id;
        const h = 22 * u, w = Math.max(h * 1.6, text.length * fontSize * 0.6 + 14 * u);
        return (
          <g key={id} data-k="reading" data-id={id} style={{ cursor: canEdit ? "grab" : "default" }}>
            <rect x={at[0] - w / 2} y={at[1] - h / 2} width={w} height={h} rx={h * LAMP_ROUND} fill={pc.background.paper} stroke={on ? accent : alpha(pc.text.primary, 0.45)} strokeWidth={(on ? 3 : 1.2) * u} />
            <text x={at[0]} y={at[1]} fontSize={fontSize * 0.95} fontWeight={theme.typography.fontWeightBold} textAnchor="middle" dominantBaseline="central" fill={pc.text.primary} pointerEvents="none">{text}</text>
          </g>
        );
      })}
      {selArea && canEdit && tool !== "draw" ? (
        <g>
          <polygon points={pts(selArea.corners)} fill="none" stroke={accent} strokeWidth={2.5 * u} pointerEvents="none" />
          {selArea.corners.map((c, i) => {
            const n = selArea.corners[(i + 1) % selArea.corners.length]!;
            const mx = (c[0] + n[0]) / 2, my = (c[1] + n[1]) / 2;
            const vertical = Math.abs(c[0] - n[0]) < 1e-6;
            return (
              <g key={i}>
                <circle data-k="side" data-id={selArea.areaId} data-i={i} cx={mx} cy={my} r={grab / 2} fill="transparent" style={{ cursor: vertical ? "ew-resize" : "ns-resize" }} />
                <rect data-k="side" data-id={selArea.areaId} data-i={i} x={mx - (vertical ? handle * 0.35 : handle * 0.9)} y={my - (vertical ? handle * 0.9 : handle * 0.35)} width={vertical ? handle * 0.7 : handle * 1.8} height={vertical ? handle * 1.8 : handle * 0.7} rx={handle * 0.35} fill={accent} style={{ cursor: vertical ? "ew-resize" : "ns-resize" }} />
              </g>
            );
          })}
          {selArea.corners.map((c, i) => (
            <g key={`c${i}`}>
              <circle data-k="corner" data-id={selArea.areaId} data-i={i} cx={c[0]} cy={c[1]} r={grab / 2} fill="transparent" style={{ cursor: "move" }} />
              <rect data-k="corner" data-id={selArea.areaId} data-i={i} x={c[0] - handle / 2} y={c[1] - handle / 2} width={handle} height={handle} rx={handle * 0.2} fill={pc.background.paper} stroke={accent} strokeWidth={2.5 * u} style={{ cursor: "move" }} />
            </g>
          ))}
        </g>
      ) : null}
      {tool === "draw" && drawn.length ? (
        <g pointerEvents="none">
          <polyline points={pts(hover ? [...drawn, hover] : drawn)} fill={alpha(accent, 0.12)} stroke={accent} strokeWidth={2.5 * u} />
          {drawn.map((c, i) => (
            <circle key={i} cx={c[0]} cy={c[1]} r={(i === 0 ? 9 : 5) * u} fill={i === 0 ? pc.background.paper : accent} stroke={accent} strokeWidth={2.5 * u} />
          ))}
        </g>
      ) : null}
    </svg>
  );

  const is3d = preview;
  const off = !canEdit || is3d;
  const deselect = () => { setSelected(null); setTool(null); setDrawn([]); setHover(null); };

  // The left column never changes shape: in 3D its drawing buttons only turn grey.
  const side = (
    <Stack spacing={2} sx={{ minWidth: 0 }}>
      {tabs}
      <Segmented label="2D or 3D" value={is3d ? "3d" : "2d"} onChange={(v) => { setPreview(v === "3d"); deselect(); }} options={[{ value: "2d", label: "2D" }, { value: "3d", label: "3D", disabled: !onFloor.length }]} />
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField select size="small" label="Floor" value={floorId} onChange={(e) => { setFloorId(e.target.value); deselect(); }} sx={{ flex: 1, minWidth: 0 }}>
            {floors.map((f) => (
              <MenuItem key={f.id} value={f.id}>{f.name}</MenuItem>
            ))}
          </TextField>
          {canEdit ? (
            <Button variant="outlined" aria-label="Edit floor" disabled={is3d} onClick={() => setFloorWindow({ id: floorId, name: floors.find((f) => f.id === floorId)?.name ?? "" })} sx={{ minWidth: 40, width: 40, height: 40, p: 0 }}>
              <EditOutlinedIcon fontSize="small" />
            </Button>
          ) : null}
        </Stack>
        {canEdit ? (
          <Button variant="outlined" disabled={is3d || floors.length >= 10} onClick={() => setFloorWindow({ id: null, name: floors.length === 1 ? "First floor" : "" })}>Add floor</Button>
        ) : null}
      </Stack>

      <TextField
        select
        size="small"
        label="Area"
        disabled={is3d}
        value={selected?.kind === "area" ? selected.id : ""}
        onChange={(e) => { setSelected({ kind: "area", id: e.target.value }); setTool(null); setDrawn([]); }}
        SelectProps={{ displayEmpty: false }}
      >
        {onFloor.map((a) => (
          <MenuItem key={a.areaId} value={a.areaId}>{areaNames.get(a.areaId)}</MenuItem>
        ))}
        {canEdit && notPlaced.length ? <ListSubheader>Not on the plan</ListSubheader> : null}
        {canEdit ? notPlaced.map((a) => (
          <MenuItem key={a.id} value={a.id}>{a.name}</MenuItem>
        )) : null}
      </TextField>

      {canEdit ? (
        <Stack spacing={0.75}>
          <Typography variant="subtitle2" color={is3d ? "text.disabled" : undefined}>Add</Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
            <Button variant="outlined" disabled={off} startIcon={<PlaceOutlinedIcon />} onClick={() => { deselect(); onAddArea(); }}>Area</Button>
            <Button variant={tool === "door" ? "contained" : "outlined"} disabled={off || !onFloor.length} startIcon={<MeetingRoomOutlinedIcon />} onClick={() => { setSelected(null); setTool(tool === "door" ? null : "door"); setDrawn([]); }}>Door</Button>
            <Button variant={tool === "window" ? "contained" : "outlined"} disabled={off || !onFloor.length} startIcon={<WindowOutlinedIcon />} onClick={() => { setSelected(null); setTool(tool === "window" ? null : "window"); setDrawn([]); }}>Window</Button>
            <Button variant="outlined" disabled={off || !onFloor.length} startIcon={<ChairOutlinedIcon />} onClick={(e) => setFurnitureMenu(e.currentTarget)}>Furniture</Button>
            <Button variant="outlined" disabled={off || !deviceChoices.length} startIcon={<DevicesOtherOutlinedIcon />} onClick={(e) => setDeviceMenu(e.currentTarget)}>Device</Button>
          </Box>
          <Menu anchorEl={deviceMenu} open={Boolean(deviceMenu)} onClose={() => setDeviceMenu(null)}>
            {deviceChoices.map(({ item, areaId, lamp }) => (
              <MenuItem key={item.id} onClick={() => { setDeviceMenu(null); if (lamp) addLamp(item); else addReading(item); }}>
                <ListItemIcon>{lamp ? <LightbulbOutlinedIcon fontSize="small" /> : <SensorsOutlinedIcon fontSize="small" />}</ListItemIcon>
                <ListItemText primary={item.name} secondary={lamp ? areaNames.get(areaId) : `${areaNames.get(areaId)} · ${readingText(item)}`} />
              </MenuItem>
            ))}
          </Menu>
          <Menu anchorEl={furnitureMenu} open={Boolean(furnitureMenu)} onClose={() => setFurnitureMenu(null)}>
            {FURNITURE_KINDS.map((kind) => (
              <MenuItem key={kind} onClick={() => { setFurnitureMenu(null); addPiece(kind); }}>{FURNITURE[kind].label}</MenuItem>
            ))}
          </Menu>
        </Stack>
      ) : null}

      {canEdit ? (
        <Stack spacing={1} sx={{ pt: 1 }}>
          <Button variant="outlined" startIcon={<UndoIcon />} disabled={!history.length || is3d} onClick={undo}>Undo</Button>
          <Box sx={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 1 }}>
            <Button variant="outlined" disabled={!changed || busy} onClick={cancel}>Cancel</Button>
            <Button variant="contained" disabled={!changed || busy} onClick={() => void save()}>Save</Button>
          </Box>
        </Stack>
      ) : null}
    </Stack>
  );

  // The bar in the top corner of the drawing box: the choices of what was pressed, or of the 3D picture.
  const removeButton = (onClick: () => void) => <Button variant="outlined" color="error" onClick={onClick}>Remove</Button>;
  const title = (text: string) => <Typography variant="subtitle2" sx={{ px: 0.5 }}>{text}</Typography>;
  let bar: React.ReactNode = null;
  if (is3d) {
    bar = (
      <>
        <Typography variant="caption" color="text.secondary" sx={{ pl: 0.5 }}>Time of day</Typography>
        <Segmented label="Time of day" value={light} onChange={setLight} options={[{ value: "day", label: "Day" }, { value: "evening", label: "Evening" }]} />
        <FormControlLabel sx={{ ml: 0.5 }} control={<Switch checked={glass} onChange={(e) => setGlass(e.target.checked)} />} label="Glass" />
        {plan.furniture.some((f) => f.floorId === floorId) ? (
          <FormControlLabel control={<Switch checked={showFurniture} onChange={(e) => setShowFurniture(e.target.checked)} />} label="Furniture" />
        ) : null}
      </>
    );
  } else if (canEdit && (tool === "door" || tool === "window")) {
    bar = <>{title(tool === "door" ? "Door" : "Window")}<Typography variant="body2" color="text.secondary">Press a wall</Typography></>;
  } else if (canEdit && selected?.kind === "area" && !selArea) {
    bar = <>{title(`${areaNames.get(selected.id)} · Not on the plan`)}<Button variant="contained" onClick={() => place(selected.id)}>Place</Button></>;
  } else if (canEdit && selArea) {
    bar = tool === "draw" ? (
      <>
        {title(areaNames.get(selArea.areaId) ?? "")}
        <Button variant="contained" disabled={drawn.length < 3 || !isSimpleShape(drawn)} onClick={finishDrawing}>Finish</Button>
        <Button variant="outlined" onClick={() => { setTool(null); setDrawn([]); setHover(null); }}>Cancel</Button>
      </>
    ) : (
      <>
        {title(`${areaNames.get(selArea.areaId)} · ${sizeText(selArea.corners)}`)}
        <Button variant="outlined" startIcon={<CropSquareIcon />} onClick={() => setShape("rectangle")}>Rectangle</Button>
        <Button variant="outlined" startIcon={<LShapeIcon />} onClick={() => setShape("l")}>L shape</Button>
        <Button variant="outlined" startIcon={<GestureIcon />} onClick={() => { setTool("draw"); setDrawn([]); }}>Draw your own</Button>
        <FormControlLabel sx={{ ml: 0.5 }} control={<Switch checked={selArea.outside} onChange={(e) => change({ ...plan, areas: plan.areas.map((a) => (a.areaId === selArea.areaId ? { ...a, outside: e.target.checked } : a)) })} />} label="Outside" />
        {removeButton(() => removeArea(selArea.areaId))}
      </>
    );
  } else if (canEdit && selOpening) {
    bar = (
      <>
        {title(`${selOpening.kind === "door" ? "Door" : "Window"} · ${(Math.round(Math.hypot(selOpening.to[0] - selOpening.from[0], selOpening.to[1] - selOpening.from[1]) * 10) / 10).toFixed(1)} m`)}
        {removeButton(() => { change({ ...plan, openings: plan.openings.filter((o) => o.id !== selOpening.id) }); setSelected(null); })}
      </>
    );
  } else if (canEdit && selPiece) {
    bar = (
      <>
        {title(`${FURNITURE[selPiece.kind].label} · ${sizeText(furnitureCorners(selPiece))}`)}
        <Button variant="outlined" startIcon={<RotateRightIcon />} onClick={() => change({ ...plan, furniture: plan.furniture.map((f) => (f.id === selPiece.id ? turnFurniture(f) : f)) })}>Turn</Button>
        {removeButton(() => { change({ ...plan, furniture: plan.furniture.filter((f) => f.id !== selPiece.id) }); setSelected(null); })}
      </>
    );
  } else if (selLamp) {
    bar = <>{title(selLamp.name)}{canEdit ? removeButton(() => removeLamp(selLamp.id)) : null}</>;
  } else if (selReading) {
    bar = <>{title(`${selReading.name} · ${readingText(selReading)}`)}{canEdit ? removeButton(() => { change({ ...plan, readings: plan.readings.filter((x) => x.itemId !== selReading.id) }); setSelected(null); }) : null}</>;
  }

  return (
    <Stack spacing={2}>
      {error ? <Alert severity="error" onClose={() => setError(null)}>{error}</Alert> : null}
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "260px minmax(0, 1fr)" }, gap: 2, alignItems: "start" }}>
        {side}
        <Box sx={[insetSx(), { position: "relative", minWidth: 0, height: { xs: "62vh", md: "calc(100vh - 146px)" }, minHeight: 360, overflow: "hidden", p: 0 }]}>
          {is3d && previewFloor && onFloor.length ? <FloorPlanPicture floor={previewFloor} style={{ view: "3d", light, glass, furniture: showFurniture, shadows: true }} /> : svg}
          {bar ? (
            <Paper elevation={4} sx={{ position: "absolute", top: 8, left: 8, maxWidth: "calc(100% - 16px)", display: "flex", flexWrap: { xs: "nowrap", sm: "wrap" }, overflowX: "auto", alignItems: "center", gap: 1, p: 1, "& > *": { flexShrink: 0 } }}>
              {bar}
            </Paper>
          ) : null}
        </Box>
      </Box>

      {floorWindow ? (
        <EditWindow title={floorWindow.id ? "Edit floor" : "Add floor"} onClose={() => setFloorWindow(null)} save={() => saveFloor(floorWindow)}>
          <TextField label="Name" value={floorWindow.name} autoFocus inputProps={{ maxLength: 40 }} onChange={(e) => setFloorWindow({ ...floorWindow, name: e.target.value })} />
          {floorWindow.id && floors.length > 1 ? (
            <Button variant="outlined" color="error" onClick={() => void confirm({ title: `Delete ${floors.find((f) => f.id === floorWindow.id)?.name}?`, message: "Its Areas go back to Not on the plan.", confirmLabel: "Delete" }).then((yes) => yes && removeFloor(floorWindow.id!))}>
              Delete floor
            </Button>
          ) : null}
        </EditWindow>
      ) : null}

    </Stack>
  );
}
