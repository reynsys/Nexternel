import { Box, Button } from "@mui/material";
import WeekendOutlinedIcon from "@mui/icons-material/WeekendOutlined";
import type { Capability, HistoryRange, PanelInstance, PanelResolveResult, ResolvedPanelCapability } from "../../api";
import { SampleDataProvider, type PanelData } from "../../lib/sample-data";
import { DashboardDataRuntimeProvider } from "../../lib/dashboard-data-runtime/DashboardDataRuntimeContext";
import type { PanelResolveBatchFetch } from "../../lib/dashboard-data-runtime/panel-resolver-batcher";
import type { CapabilityStatus } from "../../lib/dashboard-data-runtime/status-store";
import { decodePanelInstance } from "../../lib/panel-compatibility/normalize-panel";
import { listSkins } from "../../skins/registry";
import type { SkinControls } from "../../skins/SkinProvider";
import { DashboardSectionFrame } from "../DashboardSectionFrame";
import { SectionGrid } from "../SectionGrid";

/**
 * What the Appearance previews show, with sample readings (nothing here reaches a device or saves
 * anything): a dashboard section of real panels (the preview), two of them (a Look tile) or one
 * button (a button style tile). Drawn in whatever Appearance is around it (LookLayer).
 */

export type LookSampleShow = "dashboard" | "look" | "sample" | "buttons";

const AREA = "Living Room";
const now = new Date().toISOString();

function sample(id: string, kind: string, name: string, unit: string | null, value: unknown, hasCommand = false): Capability {
  return {
    id,
    deviceId: "look-preview",
    deviceName: "Sample device",
    roomId: null,
    roomName: AREA,
    kind,
    name,
    icon: "auto",
    unit,
    sourceType: hasCommand ? "relay" : "sensor",
    hasCommand,
    features: null,
    statusLight: null,
    systemId: null,
    areaId: "look-preview-area",
    groupId: null,
    serviceId: null,
    state: { value, quality: "good", updatedAt: now },
  } as Capability;
}

const T = "look-preview-temperature";
const POWER = "look-preview-power";
const ENERGY = "look-preview-energy";
const HEATING = "look-preview-heating";
const LIGHT = "look-preview-light";
const BLINDS = "look-preview-blinds";
const LAMP = "look-preview-lamp";
const FAN = "look-preview-fan";

const CAPABILITIES: Capability[] = [
  sample(T, "temperature", "Temperature", "°C", 21.4),
  sample(POWER, "power", "Power now", "W", 1240),
  sample(ENERGY, "energy", "Energy", "kWh", 9.6),
  { ...sample(HEATING, "thermostat", "Heating", null, { on: true, target: 21.5, current: 20.8, heating: true, humidity: 48 }, true), features: { min: 10, max: 30, step: 0.5 } },
  { ...sample(LIGHT, "light", "Ceiling light", null, { on: true, brightness: 70, color: { h: 32, s: 55 } }, true), features: { brightness: true, color: true } },
  sample(BLINDS, "cover", "Blinds", null, { position: 60 }, true),
  sample(LAMP, "switch", "Lamp", null, true, true),
  sample(FAN, "switch", "Fan", null, false, true),
];

const STATUSES: CapabilityStatus[] = [{ capabilityId: T, state: "ok", since: now, settings: null, custom: false }];

const scope = (capabilityIds: string[]) => ({
  areaIds: [],
  groupIds: [],
  cameraIds: [],
  systemIds: [],
  contentMode: capabilityIds.length ? "manual" : "auto",
  capabilityIds,
  inheritSectionArea: false,
});

const card = { layout: "card", direction: "across", itemStyle: "auto" };
const at = (i: string, x: number, y: number, w: number, h: number) => ({ i, x, y, w, h });
const control = (id: string, title: string, cap: string, layout: ReturnType<typeof at>) => ({
  id, type: "panel.controls", title, config: { appearance: card, panelScope: scope([cap]), configSchemaVersion: 1 }, layout, bindings: {},
});
const gauge = (id: string, title: string, cap: string, presetId: string, max: number, layout: ReturnType<typeof at>) => ({
  id, type: "panel.gauge", title, config: { max, presetId, panelScope: scope([]), configSchemaVersion: 1 }, layout, bindings: { sourceType: "sensor", sourceId: "look-preview", capabilityId: cap },
});
const chart = (id: string, title: string, cap: string, presetId: string, chartRange: string, layout: ReturnType<typeof at>) => ({
  id, type: "panel.charts", title, config: { appearance: { layout: "card" }, chartRange, chartPresetId: presetId, panelScope: scope([cap]), configSchemaVersion: 1 }, layout, bindings: {},
});

/** A showcase of good-looking panels, five places to a row like a laptop dashboard: heating, a light, a gauge and a chart; the weather, power, energy and blinds below. */
const PANELS = (
  [
    control("p-heating", "Heating", HEATING, at("p-heating", 0, 0, 12, 3)),
    control("p-light", "Ceiling light", LIGHT, at("p-light", 12, 0, 12, 3)),
    gauge("p-gauge", "Temperature", T, "gauge-temperature", 40, at("p-gauge", 24, 0, 12, 3)),
    chart("p-chart", "Temperature today", T, "area-gradient", "24h", at("p-chart", 36, 0, 24, 3)),
    { id: "p-weather", type: "panel.weather", config: { appearance: { layout: "card" }, panelScope: scope([]), weatherLat: 51.5, weatherLon: -0.12, weatherLocation: "London", configSchemaVersion: 1 }, layout: at("p-weather", 0, 3, 12, 3), bindings: {} },
    gauge("p-power", "Power now", POWER, "gauge-progress", 3000, at("p-power", 12, 3, 12, 3)),
    chart("p-energy", "Energy this week", ENERGY, "bar-rounded", "7d", at("p-energy", 24, 3, 24, 3)),
    control("p-blinds", "Blinds", BLINDS, at("p-blinds", 48, 3, 12, 3)),
  ] as unknown as PanelInstance[]
).map(decodePanelInstance);

/**
 * A Look's tile: two of the same panels side by side, at the size they have on a dashboard (each two
 * squares across and two down), so the tile shows them as they really look.
 */
const TILE_PANELS = PANELS.filter((p) => p.id === "p-heating" || p.id === "p-gauge").map((p, i) => ({
  ...p,
  layout: { ...p.layout, x: i * 12, y: 0, w: 12, h: 2 },
}));

/**
 * The Look tab's one sample: six square panels, three across and two down (each two squares across and
 * two down), on a grid of six squares across. Mostly controls, as those change most from Look to Look:
 * heating, two switches (Neon ring and ON / OFF pair), the ceiling light; the radio, a Double arc gauge
 * and the blinds.
 */
export const SAMPLE_GRID_COLS = 36;
const SAMPLE_PANELS = (
  [
    control("s-heating", "Heating", HEATING, at("s-heating", 0, 0, 12, 2)),
    {
      ...control("s-switches", "Switches", LAMP, at("s-switches", 12, 0, 12, 2)),
      config: { appearance: { ...card, direction: "down", switchStyle: "neon" }, itemOverrides: { [FAN]: { switchStyle: "pair" } }, panelScope: scope([LAMP, FAN]), configSchemaVersion: 1 },
    },
    control("s-light", "Ceiling light", LIGHT, at("s-light", 24, 0, 12, 2)),
    { id: "s-radio", type: "panel.radio", title: "Radio", config: { configSchemaVersion: 1 }, layout: at("s-radio", 0, 2, 12, 2), bindings: {} },
    gauge("s-gauge", "Temperature", T, "gauge-double", 40, at("s-gauge", 12, 2, 12, 2)),
    control("s-blinds", "Blinds", BLINDS, at("s-blinds", 24, 2, 12, 2)),
  ] as unknown as PanelInstance[]
).map(decodePanelInstance);

/** Sample history for the charts and a sample forecast: the previews ask the server nothing. */
const HOUR = 3600_000;
function samplePoints(range: HistoryRange, cap: string): { t: string; v: number }[] {
  const end = Date.now();
  if (cap === ENERGY || range === "7d")
    return [8.2, 11.4, 9.1, 12.8, 10.3, 7.6, 9.6].map((v, i) => ({ t: new Date(end - (6 - i) * 24 * HOUR).toISOString(), v }));
  return Array.from({ length: 25 }, (_, i) => {
    const h = i - 24;
    return { t: new Date(end + h * HOUR).toISOString(), v: Math.round((20 + 1.6 * Math.sin(((h + 9) / 24) * 2 * Math.PI) + 0.3 * Math.sin(i * 1.7)) * 10) / 10 };
  });
}
function sampleSeries(id: string, range: HistoryRange) {
  const cap = CAPABILITIES.find((c) => c.id === id);
  return { capabilityId: id, name: cap?.name ?? id, unit: cap?.unit ?? null, aggregateEvery: range === "7d" ? "1d" : "1h", points: samplePoints(range, id) };
}
const day = (d: number, code: number, description: string, max: number, min: number) => ({
  date: new Date(Date.now() + d * 24 * HOUR).toISOString().slice(0, 10), weatherCode: code, description, tempMax: max, tempMin: min, precipProbability: code > 50 ? 60 : 5,
});
const SAMPLE_DATA: PanelData = {
  history: async (id, range) => ({ ...sampleSeries(id, range), range }),
  historyBatch: async (ids, range) => ({ range, series: ids.map((id) => sampleSeries(id, range)) }),
  calendar: async () => ({ sources: [] }),
  weather: async () => ({
    temperature: 14, humidity: 62, windSpeed: 11, weatherCode: 1, description: "Mainly clear", time: new Date().toISOString(), source: "sample",
    forecast: [day(0, 1, "Mainly clear", 15, 8), day(1, 3, "Cloudy", 13, 7), day(2, 61, "Light rain", 12, 6), day(3, 2, "Partly cloudy", 14, 7), day(4, 0, "Clear", 16, 8)],
  }),
};

/** Panels ask what they show; the preview answers with its sample readings. */
const resolveSamples: PanelResolveBatchFetch = async (requests) =>
  requests.map(({ requestId, request }) => {
    const ids = request.panelScope?.capabilityIds ?? [];
    const capabilities: ResolvedPanelCapability[] = CAPABILITIES.filter((c) => ids.includes(c.id)).map((c) => ({
      id: c.id,
      deviceId: c.deviceId,
      deviceName: c.deviceName,
      kind: c.kind,
      name: c.name,
      icon: c.icon,
      unit: c.unit,
      sourceType: c.sourceType,
      sourceEntityId: null,
      hasCommand: c.hasCommand,
      features: c.features,
      systemId: null,
      areaId: c.areaId ?? null,
      groupId: null,
      areaName: AREA,
      state: c.state,
    }));
    const result: PanelResolveResult = {
      panelKind: request.panelKind,
      panelScope: { areaIds: [], systemIds: [], groupIds: [], contentMode: "manual", capabilityIds: ids, cameraIds: [] },
      capabilities,
    };
    return { requestId, result };
  });

const noLive = () => () => undefined;
const nothing = () => undefined;

/** Appearance controls for a sample: none (it only shows a Look). */
export const NO_CONTROLS: SkinControls = {
  skins: listSkins(),
  setSkinId: nothing,
  setThemePrefs: nothing,
  tryThemePrefs: nothing,
  trySkinId: nothing,
  trying: false,
  applyTrial: nothing,
  cancelTrial: nothing,
  applyAccountPrefs: nothing,
  onPhone: false,
  phoneOwnLook: false,
  dropPhoneLook: nothing,
};


/**
 * The sample: only to look at, so a switch in it does nothing. A button tile shows the normal button
 * (the outlined one, used most), whose hover each button style changes; pointing at it shows that.
 */
export function LookSample({ show }: { show: LookSampleShow }) {
  if (show === "buttons") {
    return (
      <Button variant="outlined" component="span" tabIndex={-1} aria-hidden>
        Apply
      </Button>
    );
  }
  const panels = show === "look" ? TILE_PANELS : show === "sample" ? SAMPLE_PANELS : PANELS;
  return (
    <SampleDataProvider data={SAMPLE_DATA}>
    <DashboardDataRuntimeProvider connectLive={noLive} resolvePanels={resolveSamples} statuses={STATUSES}>
      <Box sx={{ p: show === "sample" ? 0 : 2, pointerEvents: "none", userSelect: "none" }} aria-hidden>
        <DashboardSectionFrame id="look-preview" title={AREA} icon={WeekendOutlinedIcon} panelCount={panels.length} collapsed={false} onCollapsedChange={nothing}>
          <SectionGrid
            gridCols={show === "sample" ? SAMPLE_GRID_COLS : 60}
            sectionId="look-preview"
            sectionTitle={AREA}
            panels={panels}
            capabilities={CAPABILITIES}
            editMode={false}
            onLayoutChange={nothing}
            onRemovePanel={nothing}
            onUpdatePanel={nothing}
          />
        </DashboardSectionFrame>
      </Box>
    </DashboardDataRuntimeProvider>
    </SampleDataProvider>
  );
}
