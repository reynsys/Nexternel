/**
 * The floor plan picture: one floor drawn in 3D or from above (floor-plan-scene), with each Area's
 * name and every lamp as a bulb on top. Used by the preview on the Areas page and by Floor plan panels.
 * The 3D part is loaded only when a picture is on screen, so other pages stay as fast as before.
 * A lamp switched on or off only changes its light: nothing is built again.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Box, ButtonBase, Typography } from "@mui/material";
import LightbulbIcon from "@mui/icons-material/Lightbulb";
import { insideShape, shapeMiddle } from "@nexternel/domain";
import { ICON_SIZE } from "../../lib/appearance/type";
import type { FloorPlanView, PlanFloor, PlanStyle } from "./floor-plan-scene";
import { placeFloorPlanMarks, type MarkWant, type NameWant } from "../../lib/floor-plan-labels";

/** How round a light mark's corners are (share of its size): a rounded square, like buttons and tiles, on every screen. */
export const LAMP_ROUND = 0.28;

type Mark =
  | { kind: "area"; id: string; name: string; x: number; y: number; small: boolean }
  | { kind: "lamp"; id: string; on: boolean; x: number; y: number; small: boolean }
  | { kind: "reading"; id: string; x: number; y: number; small: boolean };

export function FloorPlanPicture({ floor, style, readings, onLamp, onArea, children }: {
  floor: PlanFloor;
  style: PlanStyle;
  /** A short line under an Area's name (its temperature). */
  readings?: ReadonlyMap<string, string>;
  /** Pressing a bulb; without it bulbs are only shown. */
  onLamp?: (lampId: string) => void;
  /** Pressing an Area (anywhere inside it, or its name). */
  onArea?: (areaId: string) => void;
  children?: ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<FloorPlanView | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [failed, setFailed] = useState(false);
  // What makes the drawing itself change (shapes, walls, style); lamp levels are applied separately.
  const shapeKey = useMemo(() => JSON.stringify({ a: floor.areas, o: floor.openings, l: floor.lamps.map((l) => [l.id, l.at, l.colour]), r: (floor.readings ?? []).map((x) => [x.id, x.at]), f: floor.furniture, style }), [floor, style]);
  const lampKey = floor.lamps.map((l) => `${l.id}:${l.level}`).join("|");
  const dark = style.glass || style.light === "evening";

  function placeMarks() {
    const view = viewRef.current;
    if (!view) return;
    const up = style.view === "above" ? 0 : view.wallHeight() + 0.2;
    const next: Mark[] = [];
        // small rooms on the screen (a phone): smaller bulbs and names, so they stay inside their Area
    const across = floor.areas.map((a) => {
      const xs = a.corners.map((c) => view.toScreen(c, 0)[0]);
      return Math.max(...xs) - Math.min(...xs);
    });
    const small = across.length > 0 && across.reduce((t, v) => t + v, 0) / across.length < 110;
    const bulbHalf = small ? 12 : 17;
    const box = boxRef.current;
    const picture = { w: box?.clientWidth ?? 0, h: box?.clientHeight ?? 0 };
    // lights and readings where they belong, moved just aside when they would sit on each other
    const lampWants: MarkWant[] = floor.lamps.map((l) => {
      const out = floor.areas.find((a) => a.id === l.areaId)?.outside;
      const [x, y] = view.toScreen(l.at, out ? 0.3 : style.view === "above" ? 0 : view.wallHeight() + 0.15);
      return { id: `l:${l.id}`, x, y, halfW: bulbHalf, halfH: bulbHalf };
    });
    const readingWants: MarkWant[] = (floor.readings ?? []).map((r) => {
      const [x, y] = view.toScreen(r.at, 0);
      return { id: `r:${r.id}`, x, y, halfW: r.text.length * (small ? 3.1 : 3.6) + (small ? 5 : 7), halfH: small ? 9 : 11 };
    });
    // each name in the middle of its Area, shown only where it fits inside the Area without covering anything
    const nameWants: NameWant[] = floor.areas.map((a) => {
      const height = a.outside ? 0 : up;
      const [x, y] = view.toScreen(shapeMiddle(a.corners), height);
      return {
        id: a.id, x, y,
        halfW: a.name.length * (small ? 3.6 : 4.4) + (small ? 8 : 12),
        halfH: (readings?.get(a.id) ? 21 : 13) - (small ? 3 : 0),
        outline: a.corners.map((c) => view.toScreen(c, height)),
      };
    });
    const placed = placeFloorPlanMarks([...lampWants, ...readingWants], nameWants, picture);
    const lampOn = new Map(floor.lamps.map((l) => [l.id, l.level > 0]));
    for (const m of placed.marks) {
      const id = m.id.slice(2);
      if (m.id.startsWith("l:")) next.push({ kind: "lamp", id, on: lampOn.get(id) ?? false, x: m.x, y: m.y, small });
      else next.push({ kind: "reading", id, x: m.x, y: m.y, small });
    }
    const names = new Map(floor.areas.map((a) => [a.id, a.name]));
    for (const n of placed.names) next.push({ kind: "area", id: n.id, name: names.get(n.id) ?? "", x: n.x, y: n.y, small });
    setMarks(next);
  }

  // build the picture (again) when shapes or style change
  useEffect(() => {
    let gone = false;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    void import("./floor-plan-scene")
      .then(({ createFloorPlanView }) => {
        if (gone) return;
        try {
          viewRef.current?.dispose();
          viewRef.current = createFloorPlanView(canvas, floor, style);
          const box = boxRef.current!;
          viewRef.current.resize(box.clientWidth, box.clientHeight);
          viewRef.current.render();
          placeMarks();
          setFailed(false);
        } catch {
          setFailed(true);
        }
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKey]);

  // lamps on, off, brighter: only their light changes
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    for (const l of floor.lamps) view.setLamp(l.id, l.level);
    view.render();
    placeMarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lampKey]);

  // follows the size of its box
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const ro = new ResizeObserver(() => {
      const view = viewRef.current;
      if (!view || !box.clientWidth || !box.clientHeight) return;
      view.resize(box.clientWidth, box.clientHeight);
      view.render();
      placeMarks();
    });
    ro.observe(box);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapeKey]);

  useEffect(() => () => {
    viewRef.current?.dispose();
    viewRef.current = null;
  }, []);

  /** The Area under a press on the picture. */
  function pressAt(e: { clientX: number; clientY: number }) {
    const view = viewRef.current, box = boxRef.current;
    if (!view || !box || !onArea) return;
    const r = box.getBoundingClientRect();
    const p = view.fromScreen(e.clientX - r.left, e.clientY - r.top);
    const area = p ? floor.areas.find((a) => insideShape(p, a.corners)) : undefined;
    if (area) onArea(area.id);
  }

  const labelBg = style.glass ? "rgba(4,12,15,.8)" : dark ? "rgba(20,26,32,.75)" : "rgba(255,255,255,.9)";
  const labelFg = style.glass ? "#d9f8ff" : dark ? "#f2f4f5" : "#1d2328";
  const labelSoft = style.glass ? "#7fdcea" : dark ? "#c9d1d6" : "#5e6a72";

  return (
    <Box ref={boxRef} sx={{ position: "relative", width: "100%", height: "100%", minHeight: 0, overflow: "hidden", borderRadius: "inherit" }}>
      <canvas ref={canvasRef} onClick={onArea ? pressAt : undefined} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", cursor: onArea ? "pointer" : undefined }} />
      {failed ? (
        <Typography variant="body2" color="text.secondary" sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", p: 2, textAlign: "center" }}>
          This screen cannot show the floor plan.
        </Typography>
      ) : null}
      <Box sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        {marks.map((m) =>
          m.kind === "area" ? (
            <ButtonBase key={`a-${m.id}`} component="div" disabled={!onArea} onClick={() => onArea?.(m.id)} sx={{ position: "absolute", left: m.x, top: m.y, transform: "translate(-50%,-50%)", px: m.small ? 0.75 : 1.25, py: m.small ? 0 : 0.25, borderRadius: 1.5, bgcolor: labelBg, color: labelFg, textAlign: "center", whiteSpace: "nowrap", lineHeight: 1.2, display: "block", pointerEvents: onArea ? "auto" : "none" }}>
              <Typography component="div" variant={m.small ? "caption" : "body2"} fontWeight="fontWeightBold" sx={{ color: "inherit", lineHeight: 1.25 }}>{m.name}</Typography>
              {readings?.get(m.id) ? <Typography component="div" variant="caption" sx={{ color: labelSoft, lineHeight: 1.2 }}>{readings.get(m.id)}</Typography> : null}
            </ButtonBase>
          ) : m.kind === "reading" ? (
            <Box
              key={`r-${m.id}`}
              sx={{
                position: "absolute", left: m.x, top: m.y, transform: "translate(-50%,-50%)", px: m.small ? 0.5 : 0.75, py: m.small ? 0 : 0.25,
                borderRadius: 1.5, bgcolor: labelBg, color: labelFg, border: `1px solid ${dark ? "rgba(255,255,255,.18)" : "rgba(0,0,0,.15)"}`, whiteSpace: "nowrap",
              }}
            >
              <Typography component="div" variant="caption" fontWeight="fontWeightBold" sx={{ color: "inherit", lineHeight: 1.3 }}>
                {floor.readings?.find((r) => r.id === m.id)?.text ?? ""}
              </Typography>
            </Box>
          ) : (
            <ButtonBase
              key={`l-${m.id}`}
              aria-label={m.on ? "Lamp on" : "Lamp off"}
              disabled={!onLamp}
              onClick={() => onLamp?.(m.id)}
              sx={{
                position: "absolute", left: m.x, top: m.y, transform: "translate(-50%,-50%)", width: m.small ? 24 : 34, height: m.small ? 24 : 34, borderRadius: `${LAMP_ROUND * 100}%`,
                pointerEvents: onLamp ? "auto" : "none",
                bgcolor: m.on ? "#ffc23d" : dark ? "rgba(30,36,42,.9)" : "#fff",
                border: `1.5px solid ${m.on ? "#b9791f" : "#8d979d"}`,
                color: m.on ? "#5a3a08" : dark ? "#aeb8be" : "#6b767d",
                boxShadow: m.on ? "0 0 16px 4px rgba(255,190,90,.85)" : "none",
              }}
            >
              <LightbulbIcon sx={{ fontSize: m.small ? ICON_SIZE.inline : ICON_SIZE.title }} />
            </ButtonBase>
          ),
        )}
      </Box>
      {children}
    </Box>
  );
}
