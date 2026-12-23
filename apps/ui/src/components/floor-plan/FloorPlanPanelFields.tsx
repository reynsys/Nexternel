/** A Floor plan panel's View, Time of day and Furniture: in Add panel (Look step) and in the panel's Edit window (Look tab). */
import { FormControl, FormControlLabel, InputLabel, MenuItem, Select, Switch } from "@mui/material";
import {
  FLOOR_PLAN_LIGHT_LABELS,
  FLOOR_PLAN_VIEW_LABELS,
  type FloorPlanPanelChoice,
  type FloorPlanPanelLight,
  type FloorPlanPanelView,
} from "../../lib/floor-plan-panel";

export function FloorPlanPanelFields({ value, onChange }: { value: FloorPlanPanelChoice; onChange: (v: FloorPlanPanelChoice) => void }) {
  return (
    <>
      <FormControl fullWidth size="small">
        <InputLabel id="floor-plan-view">View</InputLabel>
        <Select labelId="floor-plan-view" label="View" value={value.view} onChange={(e) => onChange({ ...value, view: e.target.value as FloorPlanPanelView })}>
          {(Object.keys(FLOOR_PLAN_VIEW_LABELS) as FloorPlanPanelView[]).map((v) => (
            <MenuItem key={v} value={v}>{FLOOR_PLAN_VIEW_LABELS[v]}</MenuItem>
          ))}
        </Select>
      </FormControl>
      <FormControl fullWidth size="small">
        <InputLabel id="floor-plan-light">Time of day</InputLabel>
        <Select labelId="floor-plan-light" label="Time of day" value={value.light} onChange={(e) => onChange({ ...value, light: e.target.value as FloorPlanPanelLight })}>
          {(Object.keys(FLOOR_PLAN_LIGHT_LABELS) as FloorPlanPanelLight[]).map((l) => (
            <MenuItem key={l} value={l}>{FLOOR_PLAN_LIGHT_LABELS[l]}</MenuItem>
          ))}
        </Select>
      </FormControl>
      <FormControlLabel control={<Switch checked={value.furniture} onChange={(e) => onChange({ ...value, furniture: e.target.checked })} />} label="Furniture" />
    </>
  );
}
