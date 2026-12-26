import { Box, Checkbox, TextField, Typography } from "@mui/material";
import type { FoundDeviceItem } from "../../../api";
import { capabilityKindLabel } from "../../../lib/capability-kind-labels";
import { isDeviceControlKind } from "../../../widgets/control/control-view";
import { controlWord, readingValue, switchWord } from "./device-summary";

/** What a device just connected can do (Matter, Zigbee), before it is added: each with a tick and a name. */
export type FoundRow = { item: FoundDeviceItem; ticked: boolean; name: string };
export const rowsOf = (items: FoundDeviceItem[]): FoundRow[] => items.map((item) => ({ item, ticked: true, name: item.name }));

function valueWord(item: FoundDeviceItem): string {
  const state = { value: item.value, updatedAt: new Date().toISOString(), quality: "good" as const };
  if (item.value === null || item.value === undefined) return "—";
  if (item.kind === "switch") return switchWord(typeof item.value === "boolean" ? (item.value ? "ON" : "OFF") : String(item.value));
  if (isDeviceControlKind(item.kind)) return controlWord(item.kind, { state });
  return readingValue({ state, unit: item.unit, kind: item.kind });
}

export function FoundItemRow(props: { row: FoundRow; onChange: (patch: { ticked?: boolean; name?: string }) => void }) {
  const { item, ticked, name } = props.row;
  const kind = capabilityKindLabel(item.kind);
  const value = valueWord(item);
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "36px minmax(0, 1fr)", sm: "36px 150px minmax(0, 1fr)" }, columnGap: 1.25, rowGap: 1, alignItems: "center" }}>
      <Checkbox checked={ticked} onChange={(e) => props.onChange({ ticked: e.target.checked })} size="small" inputProps={{ "aria-label": kind }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {kind}
        </Typography>
        <Typography fontWeight="fontWeightBold" noWrap title={value}>
          {value}
        </Typography>
      </Box>
      <TextField
        size="small"
        label="Name"
        value={name}
        disabled={!ticked}
        onChange={(e) => props.onChange({ name: e.target.value })}
        inputProps={{ maxLength: 100 }}
        sx={{ gridColumn: { xs: "2 / 3", sm: "auto" } }}
      />
    </Box>
  );
}
