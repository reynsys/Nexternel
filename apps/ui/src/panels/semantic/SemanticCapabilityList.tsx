import { ICON_SIZE, LIST_VALUE_SIZE, VALUE_WEIGHT } from "../../lib/appearance/type";
import { Box, Switch, Typography } from "@mui/material";
import { PanelTile } from "../../components/PanelTile";
import { StatusLight } from "../../components/status-light/StatusLight";
import { useDashboardTileChrome } from "../../lib/dashboard-tile-context";
import { ItemIcon } from "../../lib/icons/ItemIcon";
import { ITEM_NEEDS } from "../../lib/panel-item-grid";
import { useNarrowScreen, useReportPanelItems } from "../../lib/panel-items-context";
import { resolveItemHeading } from "../../lib/panel-item-display";
import { useSwitchControl } from "../../widgets/switch/useSwitchControl";
import { useMetricAppearance } from "../../skins/useMetricAppearance";
import { itemNameSx } from "../PanelItemChrome";
import { asSwitchCapability } from "../panel-capabilities";
import { controlIsOn, controlSummary, controlToggle, isDeviceControlKind } from "../../widgets/control/control-view";
import { useDeviceControl } from "../../widgets/control/useDeviceControl";
import { TimerButton, useShowsTimer } from "../../widgets/control/TimerButton";
import { parseCapabilityReading } from "../parse-capability-reading";
import type { SemanticCapabilityView } from "./types";

const ROW_MIN_HEIGHT_PX = 36;
/** Rows are pressed with a finger on a narrow screen. */
const ROW_MIN_HEIGHT_NARROW_PX = 44;

function RowShell({ item, children }: { item: SemanticCapabilityView; children: React.ReactNode }) {
  const { titleTile, itemDisplay } = useDashboardTileChrome();
  const narrow = useNarrowScreen();
  const { name, iconId } = resolveItemHeading({
    itemId: item.source.id,
    title: item.label,
    readingIcon: "icon" in item.source ? item.source.icon : null,
    prefix: titleTile?.itemPrefix ?? null,
    display: itemDisplay,
  });
  return (
    <Box
      role="group"
      aria-label={name ?? item.label}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        minHeight: narrow ? ROW_MIN_HEIGHT_NARROW_PX : ROW_MIN_HEIGHT_PX,
        px: "10px",
        "& + &": { borderTop: "1px solid", borderColor: "divider" },
      }}
    >
      {iconId !== null ? (
        <ItemIcon iconId={iconId} kind={item.source.kind} sx={{ fontSize: ICON_SIZE.title, color: "primary.main", flexShrink: 0 }} />
      ) : null}
      <Box component="p" title={name ?? undefined} sx={{ ...itemNameSx, flex: 1 }}>
        {name}
      </Box>
      {children}
    </Box>
  );
}

function ReadingRow({ item }: { item: SemanticCapabilityView }) {
  const { valueColor } = useMetricAppearance();
  const { value, unit } = parseCapabilityReading(item.source);
  // A row has no tile of its own, so its light always sits at the end of the row. A panel with
  // one reading already shows its light in the title.
  const { statusLook, titleTile } = useDashboardTileChrome();
  const look = titleTile?.item
    ? null
    : statusLook?.style === "glow"
      ? { ...statusLook, style: "pill" as const }
      : statusLook;
  return (
    <RowShell item={item}>
      <Typography
        component="span"
        sx={{
          flexShrink: 0,
          fontWeight: VALUE_WEIGHT,
          fontSize: LIST_VALUE_SIZE,
          fontVariantNumeric: "tabular-nums",
          color: valueColor ?? "text.primary",
          whiteSpace: "nowrap",
        }}
      >
        {value}
        {unit ? (
          <Typography component="span" sx={{ ml: "4px", typography: "caption", fontWeight: "fontWeightBold", color: "text.secondary" }}>
            {unit}
          </Typography>
        ) : null}
      </Typography>
      {look && look.style !== "off" ? (
        <StatusLight capabilityId={item.source.id} kind={item.source.kind} unit={item.source.unit} difference={item.source.difference} look={look} placement="inline" />
      ) : null}
    </RowShell>
  );
}

/** A device control in the compact list: its state in a few characters, and on or off. */
function DeviceControlRow({ item }: { item: SemanticCapabilityView }) {
  const cap = item.source;
  const { state, error, change } = useDeviceControl(cap);
  const narrow = useNarrowScreen();
  const showsTimer = useShowsTimer(cap);
  return (
    <RowShell item={item}>
      <Typography variant="caption" color={error ? "error" : "text.primary"} noWrap title={error ?? undefined} sx={{ minWidth: 0 }}>
        {error ? "No answer" : controlSummary(cap.kind, state)}
      </Typography>
      {showsTimer ? <TimerButton item={cap} /> : null}
      <Switch size={narrow ? "medium" : "small"} checked={controlIsOn(cap.kind, state)} onChange={() => void change(controlToggle(cap.kind, state))} inputProps={{ "aria-label": `${item.label} on or off` }} />
    </RowShell>
  );
}

function ControlRow({ item }: { item: SemanticCapabilityView }) {
  const cap = item.source;
  const { on, error, toggle } = useSwitchControl(asSwitchCapability(cap), false);
  const narrow = useNarrowScreen();
  const showsTimer = useShowsTimer(cap);
  return (
    <RowShell item={item}>
      {error ? (
        <Typography variant="caption" color="error" noWrap title={error} sx={{ minWidth: 0 }}>
          No answer
        </Typography>
      ) : null}
      {showsTimer ? <TimerButton item={cap} /> : null}
      <Switch
        size={narrow ? "medium" : "small"}
        checked={on}
        disabled={!cap.hasCommand}
        onChange={() => toggle()}
        inputProps={{ "aria-label": `${item.label} switch` }}
      />
    </RowShell>
  );
}

/** Several readings or switches as rows in one tile — used when tiles would not fit. */
export function SemanticCapabilityList({ items }: { items: SemanticCapabilityView[] }) {
  useReportPanelItems({ ...ITEM_NEEDS.listRow, count: items.length, across: 1 });
  return (
    <PanelTile sx={{ overflowY: "auto", py: "4px" }}>
      {/* Centred while it fits; scrolls from the first row when it does not. */}
      <Box sx={{ my: "auto" }}>
        {items.map((item) =>
          item.presentationClass === "control" && isDeviceControlKind(item.source.kind) ? (
            <DeviceControlRow key={item.id} item={item} />
          ) : item.presentationClass === "control" ? (
            <ControlRow key={item.id} item={item} />
          ) : (
            <ReadingRow key={item.id} item={item} />
          )
        )}
      </Box>
    </PanelTile>
  );
}
