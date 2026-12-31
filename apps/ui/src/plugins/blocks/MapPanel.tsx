import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Box, FormControlLabel, IconButton, Link, Stack, Switch, Tooltip, Typography, useTheme } from "@mui/material";
import { alpha } from "@mui/material/styles";
import MyLocationIcon from "@mui/icons-material/MyLocation";
import L from "leaflet";
import { createMap, mapSx } from "./map-base";
import { usePanelContent } from "./use-panel-content";
import { api } from "../../api";
import { useShellAuth } from "../../skins/useShellAuth";
import { mapIsDark, parseMapContent, type MapFact, type MapMarker } from "../../lib/map-panel-content";
import { clockTime, shortDate, shortDateTime, sinceText } from "../../lib/full-date";

/** How often the "min ago" text moves on (new positions arrive by themselves). */
const CLOCK_MS = 30_000;
const CLOSE_ZOOM = 14;
/** From this width there is room for the information beside the map; below it, one line under the map. */
const BESIDE_FROM_PX = 480;
/** Lower than this (two squares high), the information is written smaller, so all of it is in view without scrolling. */
const SHORT_BELOW_PX = 270;
/** A tracker that has been quiet for longer than this gets its last report in the one-line form too. */
const LATE_REPORT_MS = 5 * 60_000;
/** Plugins resend at least every 5 minutes, so anything older means the plugin has stopped. */
const STOPPED_MS = 10 * 60_000;

/** The rows of the information share the height there is, up to this much each. */
const ROW_MAX_PX = 42;
const YEAR_NEEDED_MS = 300 * 24 * 3_600_000;

/** The route line on the map (see MapPanel). */
const ROUTE_COLOUR = "#ff2bd6";

/**
 * The sign of a tracker's state, on the map and in the bar: a blue P like the road sign while parked, a green
 * arrow in the direction of travel while moving, an orange question mark when it is neither (signal lost).
 * Fixed colours, as for the route: they stand on the map, not on the Look.
 */
function stateSign(place: MapMarker): { color: string; shape: string } {
  if (place.moving) {
    return {
      color: "#1b873f",
      shape: `<path d="M12 4.5 17.2 18 12 15.2 6.8 18Z" fill="#fff" transform="rotate(${place.heading ?? 0} 12 12)"/>`,
    };
  }
  const letter = (text: string) =>
    `<text x="12" y="17" text-anchor="middle" font-family="Arial, sans-serif" font-size="14" font-weight="700" fill="#fff">${text}</text>`;
  return place.parkedSince || place.detail === "Parked" ? { color: "#1769d2", shape: letter("P") } : { color: "#b85c00", shape: letter("?") };
}

function signSvg(place: MapMarker, size: number, edge: boolean): string {
  const { color, shape } = stateSign(place);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="display:block;overflow:visible" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${color}"${edge ? ' stroke="#fff" stroke-width="2"' : ""}/>${shape}</svg>`;
}

function markerIcon(place: MapMarker): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="border-radius:50%;box-shadow:0 1px 5px rgba(0,0,0,.6)">${signSvg(place, 28, true)}</div>`,
  });
}

/** "30 Dec, 22:28"; with the year once the day alone could be mistaken for a newer one. */
function parkedText(since: string, now: number): string {
  return `${shortDate(since, now - Date.parse(since) > YEAR_NEEDED_MS)}, ${clockTime(since)}`;
}

/** What the panel tells about one tracker besides the map, in the order a person looks for it. */
function trackerFacts(place: MapMarker, now: number): MapFact[] {
  return [
    ...(place.parkedSince ? [{ label: "Parked since", value: parkedText(place.parkedSince, now) }] : []),
    ...place.facts,
    { label: "Position", value: `${place.lat.toFixed(4)}, ${place.lon.toFixed(4)}` },
    ...(place.at ? [{ label: "Last report", value: sinceText(place.at, now) }] : []),
  ];
}

/** The same on one line, for a panel too narrow for the information beside the map. */
function trackerLine(place: MapMarker, now: number): string {
  const state = place.parkedSince ? `Parked since ${shortDateTime(place.parkedSince)}` : place.detail;
  // Reports come every few seconds to a minute, so the last one is only worth its room when it is late.
  const late = place.at && now - Date.parse(place.at) > LATE_REPORT_MS;
  return [state, late ? `Last report: ${sinceText(place.at!, now)}` : ""].filter(Boolean).join(" · ");
}

function sameMarkers(a: MapMarker[], b: MapMarker[]): boolean {
  return a.length === b.length && a.every((m, i) => m.id === b[i].id && m.lat === b[i].lat && m.lon === b[i].lon);
}

/** Map building block for plugin panels: shows the places and the trail the plugin last wrote. */
export function MapPanel({ pluginId, panelId, pageId }: { pluginId: string; panelId: string; pageId?: string }) {
  const theme = useTheme();
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<L.LayerGroup | null>(null);
  const following = useRef(true);
  const shown = useRef<MapMarker[]>([]);
  const { content: saved, loaded } = usePanelContent(pluginId, panelId);
  const [wandered, setWandered] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [beside, setBeside] = useState(false);
  const [short, setShort] = useState(false);
  const { isAdmin } = useShellAuth();
  const [guardBusy, setGuardBusy] = useState("");
  const [guardError, setGuardError] = useState("");

  const setGuard = async (place: MapMarker, on: boolean) => {
    setGuardBusy(place.id);
    setGuardError("");
    try {
      await api.pluginPageCall(pluginId, pageId!, "setGuard", { id: place.id, on });
    } catch (err) {
      setGuardError(err instanceof Error ? err.message : "Guard was not changed.");
    } finally {
      setGuardBusy("");
    }
  };
  /** Guard: a message when the tracker moves. Only administrators can change it, as everything on the GPS page. */
  const guardSwitch = (place: MapMarker) =>
    place.guard === null || !pageId || (!isAdmin && !place.guard) ? null : (
      <FormControlLabel
        label="Guard"
        labelPlacement="start"
        disabled={!isAdmin || guardBusy === place.id}
        control={<Switch size="small" checked={place.guard} onChange={(e) => void setGuard(place, e.target.checked)} />}
        sx={{ m: 0, flex: "none", gap: 0.75, pointerEvents: "auto", "& .MuiFormControlLabel-label": { typography: beside ? "body2" : "caption" } }}
      />
    );

  useEffect(() => {
    if (!frame) return;
    const watch = new ResizeObserver(([entry]) => {
      setBeside(entry.contentRect.width >= BESIDE_FROM_PX);
      setShort(entry.contentRect.height < SHORT_BELOW_PX);
    });
    watch.observe(frame);
    return () => watch.disconnect();
  }, [frame]);

  // "2 min ago" and the stopped-extension warning count on between updates.
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, [saved]);

  const content = useMemo(() => parseMapContent(saved?.body ?? ""), [saved?.body]);
  const dark = mapIsDark(content.look, theme.palette.mode === "dark");
  // The route has its own colour, not the account's: map roads are orange, yellow and pink, water
  // blue and parks green, so a route in an orange or blue Look disappears into them. Magenta is
  // not used by the map; an outline (dark on a dark map, white on a light one) keeps it clear.
  const color = ROUTE_COLOUR;
  const casing = dark ? "#000000" : "#ffffff";
  const hasPlaces = content.markers.length > 0;

  const centre = (m: L.Map, markers: MapMarker[]) => {
    // Close in the first time; after that the zoom stays where the person put it.
    if (markers.length === 1) m.setView([markers[0].lat, markers[0].lon], shown.current.length ? m.getZoom() : CLOSE_ZOOM);
    else if (markers.length > 1) {
      m.fitBounds(L.latLngBounds(markers.map((p) => [p.lat, p.lon] as [number, number])), { padding: [40, 40] });
    }
  };

  useEffect(() => {
    if (!hasPlaces || !holder.current || map.current) return;
    const m = createMap(holder.current);
    layers.current = L.layerGroup().addTo(m);
    // Moving the map by hand stops it following until the location button is pressed.
    m.on("dragstart", () => {
      following.current = false;
      setWandered(true);
    });
    map.current = m;
    const sizeWatch = new ResizeObserver(() => m.invalidateSize());
    sizeWatch.observe(holder.current);
    return () => {
      sizeWatch.disconnect();
      m.remove();
      map.current = null;
      layers.current = null;
      shown.current = [];
    };
  }, [hasPlaces]);

  useEffect(() => {
    const m = map.current;
    const group = layers.current;
    if (!m || !group) return;
    group.clearLayers();
    if (content.trail.length > 1) {
      L.polyline(content.trail, { color: casing, weight: 7, opacity: 0.6, lineJoin: "round", lineCap: "round" }).addTo(group);
      L.polyline(content.trail, { color, weight: 4, opacity: 0.95, lineJoin: "round", lineCap: "round" }).addTo(group);
    }
    for (const place of content.markers) {
      L.marker([place.lat, place.lon], { icon: markerIcon(place), keyboard: false }).addTo(group);
    }
    if (following.current && !sameMarkers(shown.current, content.markers)) centre(m, content.markers);
    shown.current = content.markers;
  }, [content, color, casing]);

  if (!loaded) return null;
  if (!hasPlaces && !content.note) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
        Nothing yet. The map appears here when a tracker sends its location.
      </Typography>
    );
  }

  const stopped = saved ? now - Date.parse(saved.updatedAt) > STOPPED_MS : false;
  const warning = guardError || content.note || (stopped ? "Not updating. Check the extension in Extensions → Manage extensions." : "");

  return (
    <Box ref={setFrame} sx={{ display: "flex", width: "100%", height: "100%", minHeight: 0, overflow: "hidden", containerType: "size" }}>
      {/* The styles sit on this box, not on the map's own: a changed style renews the class name and would wipe the map's classes. */}
      <Box
        sx={{
          position: "relative",
          flex: "1 1 0",
          minWidth: 0,
          isolation: "isolate",
          overflow: "hidden",
          ...mapSx(dark),
          // With the bar beside the map, the map's source is named in the bar.
          ...(beside ? { "& .leaflet-control-attribution": { display: "none" } } : {}),
        }}
      >
        <div ref={holder} style={{ position: "absolute", inset: 0 }} />
        {wandered ? (
          <Tooltip title="Back to the location">
            <IconButton
              aria-label="Back to the location"
              size="small"
              onClick={() => {
                following.current = true;
                setWandered(false);
                if (map.current) centre(map.current, content.markers);
              }}
              sx={{
                position: "absolute",
                top: 32,
                right: 8,
                zIndex: 1000,
                bgcolor: "background.paper",
                boxShadow: 2,
                "&:hover": { bgcolor: "background.paper" },
              }}
            >
              <MyLocationIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        {/* One slim line per tracker along the bottom edge, so the map stays in view even on a small panel. */}
        <Stack
          sx={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 1000, pointerEvents: "none" }}
        >
          {(beside ? [] : content.markers).map((place) => (
            <Box key={place.id} sx={{ display: "flex", alignItems: "center", gap: 1, px: 1, py: 0.25, bgcolor: (t) => alpha(t.palette.background.paper, 0.85), borderTop: 1, borderColor: "divider" }}>
              <Typography variant="caption" component="div" noWrap sx={{ flex: "1 1 0", minWidth: 0 }} title={`${place.label} · ${trackerLine(place, now)}`}>
                <Box component="span" sx={{ fontWeight: "fontWeightBold" }}>
                  {place.label}
                </Box>
                <Box component="span" sx={{ color: "text.secondary" }}>
                  {` · ${trackerLine(place, now)}`}
                </Box>
              </Typography>
              {guardSwitch(place)}
            </Box>
          ))}
          {warning ? (
            // The Look's own message box; it sits on the same backdrop as the tracker lines, because a
            // Look's box fill may be see-through and the words would stand on the map.
            <Box sx={{ p: 0.5, bgcolor: (t) => alpha(t.palette.background.paper, 0.85), borderTop: 1, borderColor: "divider" }}>
              <Alert severity="warning" sx={{ py: 0, px: 1, "& .MuiAlert-icon, & .MuiAlert-message": { py: 0.5 } }}>
                <Typography variant="caption" component="div">
                  {warning}
                </Typography>
              </Alert>
            </Box>
          ) : null}
        </Stack>
      </Box>
      {beside && hasPlaces ? (
        // Text needs far less room than the map: about a third. In rem, so it grows with the letters on a wall display.
        <Stack
          sx={{
            flex: "none",
            width: "clamp(12.5rem, 35cqw, 17rem)",
            overflowY: "auto",
            px: 1,
            py: short ? 0.75 : 1,
            borderLeft: 1,
            borderColor: "divider",
          }}
        >
          <Stack spacing={short ? 1 : 2} sx={{ flex: "1 0 auto" }}>
            {content.markers.map((place) => (
              <Stack key={place.id} sx={{ flex: "1 0 auto" }}>
                <Typography variant="subtitle1" component="div" noWrap title={place.label} sx={{ fontWeight: "fontWeightBold", lineHeight: 1.4 }}>
                  {place.label}
                </Typography>
                {/* A long state, such as "Signal lost while moving", has the line to itself; Guard then goes below it. */}
                <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 1, mb: 0.5 }}>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: "center", minWidth: 0 }}>
                    <Box sx={{ flex: "none" }} dangerouslySetInnerHTML={{ __html: signSvg(place, 18, false) }} />
                    <Typography variant="body2">{place.moving ? "Moving" : place.detail}</Typography>
                  </Stack>
                  <Box sx={{ ml: "auto" }}>{guardSwitch(place)}</Box>
                </Box>
                {/* A table: names on the left, values on the right, a line between. The rows share the height there is. */}
                <Box component="dl" sx={{ m: 0, flex: "1 0 auto", display: "grid", gridAutoRows: "auto", maxHeight: trackerFacts(place, now).length * ROW_MAX_PX }}>
                  {trackerFacts(place, now).map((fact) => (
                    <Box key={fact.label} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center", columnGap: 0.5, py: 0.25, borderTop: 1, borderColor: "divider" }}>
                      <Typography variant="caption" component="dt" color="text.secondary" sx={{ lineHeight: 1.3 }}>
                        {fact.label}
                      </Typography>
                      <Typography variant="body2" component="dd" sx={{ m: 0, ml: "auto", textAlign: "right", lineHeight: 1.3, overflowWrap: "anywhere", fontWeight: "fontWeightMedium" }}>
                        {fact.value}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </Stack>
            ))}
          </Stack>
          <Typography variant="caption" component="div" color="text.secondary" sx={{ flex: "none", pt: 0.5, lineHeight: 1.3 }}>
            {"Map: © "}
            <Link href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" color="inherit">
              OpenStreetMap
            </Link>
          </Typography>
        </Stack>
      ) : null}
    </Box>
  );
}
