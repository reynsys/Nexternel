import { useEffect, useState, type ReactNode } from "react";
import { PanelEditorShell } from "../components/panel-editor/PanelEditorShell";
import {
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Switch,
  Typography,
} from "@mui/material";
import { api, type CameraRecord, type WidgetInstance } from "../api";
import {
  generalWidgetHeading,
  isGeneralWidgetType,
  parseCameraConfig,
  parseDeviceStatusConfig,
  parseWeatherConfig,
  type GeneralWidgetType,
} from "./general/config";
import {
  parseClockConfig,
  type ClockColor,
  type ClockDial,
  type ClockFace,
} from "./general/clock-config";
import { PanelTitleFields, type AutomaticTitle } from "../components/PanelTitleFields";
import { readTitleIcon, writeTitleIcon } from "../lib/panel-title-icon";
import { PanelMotionField } from "../components/PanelMotionField";
import { readPanelMotion, writePanelMotion, type PanelMotion } from "../lib/motion";
import { PlaceSearch, type ChosenPlace } from "../components/PlaceSearch";
import { PanelListFields } from "../components/PanelListFields";
import { readListId } from "./general/list-config";
import { energyPanelTitle, readEnergyPanel, type EnergyPanelChoice } from "../lib/energy";
import { EnergyPanelFields } from "../components/energy/EnergyPanelFields";
import { RADIO_SHOW_LABELS, readRadioShow, type RadioShow } from "./general/radio-config";
import { readFloorPlanPanel, type FloorPlanPanelChoice } from "../lib/floor-plan-panel";
import { FloorPlanPanelFields } from "../components/floor-plan/FloorPlanPanelFields";

/** A weather panel that has never had a place chosen shows London (as before). */
const DEFAULT_PLACE: ChosenPlace = { name: "London", latitude: 51.5074, longitude: -0.1278 };

type Props = {
  open: boolean;
  widget: WidgetInstance | null;
  onClose: () => void;
  onSave: (patch: Partial<WidgetInstance>) => void;
  /** The title and icon the panel shows when none are set. */
  automatic?: AutomaticTitle;
  /** Draws the panel as it would look with these unsaved changes (the Edit menu's preview). */
  renderPreview?: (patch: Partial<WidgetInstance>) => ReactNode;
};

const TYPE_LABELS: Record<GeneralWidgetType, string> = {
  calendar: "Calendar",
  list: "To-do list",
  radio: "Radio",
  floor_plan: "Floor plan",
  energy_use: "Energy",
  security: "Security",
  clock: "Clock",
  weather: "Weather",
  system_info: "System",
  device_status: "Devices",
  camera: "Camera",
};

export function GeneralWidgetEditor({ open, widget, onClose, onSave, automatic, renderPreview }: Props) {
  const [title, setTitle] = useState("");
  const [titleIcon, setTitleIcon] = useState("auto");
  const [motion, setMotion] = useState<PanelMotion>(readPanelMotion(widget?.config));
  const [weatherPlace, setWeatherPlace] = useState<ChosenPlace>(DEFAULT_PLACE);
  const [offlineOnly, setOfflineOnly] = useState(false);
  const [cameraId, setCameraId] = useState("");
  const [listId, setListId] = useState("");
  const [listName, setListName] = useState<string | null>(null);
  const [radioShow, setRadioShow] = useState<RadioShow>(() => readRadioShow(undefined));
  const [energy, setEnergy] = useState<EnergyPanelChoice>(() => readEnergyPanel(undefined));
  const [floorPlan, setFloorPlan] = useState<FloorPlanPanelChoice>(() => readFloorPlanPanel(undefined));
  const [cameras, setCameras] = useState<CameraRecord[]>([]);
  const [clockFace, setClockFace] = useState<ClockFace>("digital");
  const [clockDial, setClockDial] = useState<ClockDial>("classic");
  const [clockColor, setClockColor] = useState<ClockColor>("accent");
  const [clockBold, setClockBold] = useState(true);
  const [clockItalic, setClockItalic] = useState(false);

  useEffect(() => {
    if (!open || !widget || !isGeneralWidgetType(widget.type)) return;
    const type = widget.type as GeneralWidgetType;
    if (type === "weather") {
      const w = parseWeatherConfig(widget.config);
      const loc = w.weatherLocation === "Weather" ? "London" : w.weatherLocation;
      setWeatherPlace({ name: loc, latitude: w.weatherLat, longitude: w.weatherLon });
      setTitle(widget.title ?? "");
    } else {
      setTitle(widget.title ?? "");
    }
    setOfflineOnly(parseDeviceStatusConfig(widget.config).offlineOnly);
    setTitleIcon(readTitleIcon(widget.config));
    setMotion(readPanelMotion(widget.config));
    setCameraId(parseCameraConfig(widget.config).cameraId);
    setListId(readListId(widget.config));
    setRadioShow(readRadioShow(widget.config));
    setEnergy(readEnergyPanel(widget.config));
    setFloorPlan(readFloorPlanPanel(widget.config));
    if (type === "clock") {
      const clock = parseClockConfig(widget.config);
      setClockFace(clock.face);
      setClockDial(clock.dial);
      setClockColor(clock.color);
      setClockBold(clock.bold);
      setClockItalic(clock.italic);
    }
  }, [open, widget?.id]);

  useEffect(() => {
    if (!open || widget?.type !== "camera") return;
    void api
      .cameras()
      .then((r) => setCameras(r.cameras.filter((c) => c.enabled)))
      .catch(() => setCameras([]));
  }, [open, widget?.type]);

  if (!widget || !isGeneralWidgetType(widget.type)) return null;

  const type = widget.type;
  // A List panel is called by its list's name unless it has its own title.
  const label = type === "list" && listName ? listName : type === "energy_use" ? energyPanelTitle(energy) : TYPE_LABELS[type];

  function buildPatch(): Partial<WidgetInstance> {
    if (!widget) return {};
    const config: Record<string, unknown> = writePanelMotion(writeTitleIcon({ ...(widget.config ?? {}) }, titleIcon), motion);
    if (type === "weather") {
      config.weatherLocation = weatherPlace.name;
      config.weatherLat = weatherPlace.latitude;
      config.weatherLon = weatherPlace.longitude;
    }
    if (type === "device_status") {
      config.offlineOnly = offlineOnly;
    }
    if (type === "camera") {
      config.cameraId = cameraId;
    }
    if (type === "radio") {
      config.radioShow = radioShow;
    }
    if (type === "energy_use") {
      config.energyShow = energy.show;
      config.energyPeriod = energy.period;
    }
    if (type === "floor_plan") {
      config.floorPlanView = floorPlan.view;
      config.floorPlanLight = floorPlan.light;
      config.floorPlanFurniture = floorPlan.furniture;
    }
    if (type === "list") {
      config.listId = listId;
    }
    if (type === "clock") {
      config.clockFace = clockFace;
      config.clockDial = clockDial;
      // Clocks use the dashboard font (Appearance → Font); an older own font choice is dropped.
      delete config.clockFont;
      config.clockColor = clockColor;
      config.clockBold = clockBold;
      config.clockItalic = clockItalic;
    }
    const trimmed = title.trim();
    return {
      title: trimmed || undefined,
      config,
    };
  }

  function handleApply() {
    if (!widget) return;
    onSave(buildPatch());
    onClose();
  }

  if (!widget) return null;
  return (
    <PanelEditorShell
      open={open}
      title={`Edit ${title.trim() || label}`}
      kindLabel={TYPE_LABELS[type]}
      preview={open && renderPreview ? renderPreview(buildPatch()) : null}
      onCancel={onClose}
      onApply={handleApply}
      tabs={[
        {
          id: "content",
          label: "Content",
          content:
            type === "weather" || type === "device_status" || type === "camera" || type === "list" || type === "radio" || type === "energy_use" ? (
              <>
        {type === "weather" && (
          <>
            <PlaceSearch value={weatherPlace} onChange={(p) => p && setWeatherPlace(p)} search={api.weatherGeocode} label="Town or postcode" />
            <Typography variant="caption" color="text.secondary">
              Forecast: Open-Meteo
            </Typography>
          </>
        )}

        {type === "list" && <PanelListFields value={listId} onChange={setListId} onName={setListName} />}

        {type === "radio" &&
          (Object.keys(RADIO_SHOW_LABELS) as (keyof RadioShow)[]).map((k) => (
            <FormControlLabel
              key={k}
              control={<Switch checked={radioShow[k]} onChange={(e) => setRadioShow((s) => ({ ...s, [k]: e.target.checked }))} />}
              label={RADIO_SHOW_LABELS[k]}
            />
          ))}

        {type === "energy_use" && <EnergyPanelFields value={energy} onChange={setEnergy} />}

        {type === "device_status" && (
          <FormControlLabel
            control={
              <Switch
                checked={offlineOnly}
                onChange={(e) => setOfflineOnly(e.target.checked)}
              />
            }
            label="Show offline devices only"
          />
        )}

        {type === "camera" && (
          <FormControl fullWidth size="small">
            <InputLabel id="camera-pick">Camera</InputLabel>
            <Select
              labelId="camera-pick"
              label="Camera"
              value={cameraId}
              onChange={(e) => setCameraId(e.target.value)}
            >
              <MenuItem value="">
                <em>Select…</em>
              </MenuItem>
              {cameras.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.name}
                  {c.areaName ? ` · ${c.areaName}` : ""}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

              </>
            ) : null,
        },
        {
          id: "look",
          label: "Look",
          content: (
            <>
        <PanelTitleFields
          title={title}
          onTitleChange={setTitle}
          icon={titleIcon}
          onIconChange={setTitleIcon}
          automatic={
            automatic ?? {
              title: type === "weather" ? weatherPlace.name || "Weather" : generalWidgetHeading(widget, label),
              icon: { iconId: "auto", kind: null },
            }
          }
        />
        <PanelMotionField value={motion} onChange={setMotion} moves={type === "energy_use" && energy.show === "live"} />

        {type === "floor_plan" && <FloorPlanPanelFields value={floorPlan} onChange={setFloorPlan} />}

        {type === "clock" && (
          <>
            <FormControl fullWidth size="small">
              <InputLabel id="clock-face">Display</InputLabel>
              <Select
                labelId="clock-face"
                label="Display"
                value={clockFace}
                onChange={(e) => setClockFace(e.target.value as ClockFace)}
              >
                <MenuItem value="digital">Digital</MenuItem>
                <MenuItem value="analog">Analog</MenuItem>
              </Select>
            </FormControl>
            {clockFace === "analog" && (
              <FormControl fullWidth size="small">
                <InputLabel id="clock-dial">Dial</InputLabel>
                <Select
                  labelId="clock-dial"
                  label="Dial"
                  value={clockDial}
                  onChange={(e) => setClockDial(e.target.value as ClockDial)}
                >
                  <MenuItem value="classic">Classic</MenuItem>
                  <MenuItem value="minimal">Minimal</MenuItem>
                  <MenuItem value="roman">Roman numerals</MenuItem>
                </Select>
              </FormControl>
            )}
            <FormControl fullWidth size="small">
              <InputLabel id="clock-color">Colour</InputLabel>
              <Select
                labelId="clock-color"
                label="Colour"
                value={clockColor}
                onChange={(e) => setClockColor(e.target.value as ClockColor)}
              >
                <MenuItem value="text">Text colour</MenuItem>
                <MenuItem value="accent">Value colour</MenuItem>
              </Select>
            </FormControl>
            <FormControlLabel
              control={<Switch checked={clockBold} onChange={(e) => setClockBold(e.target.checked)} />}
              label="Bold"
            />
            <FormControlLabel
              control={<Switch checked={clockItalic} onChange={(e) => setClockItalic(e.target.checked)} />}
              label="Italic"
            />
          </>
        )}

            </>
          ),
        },
      ]}
    />
  );
}
