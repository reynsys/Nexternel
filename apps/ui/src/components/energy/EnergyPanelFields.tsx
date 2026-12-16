import { FormControl, InputLabel, MenuItem, Select } from "@mui/material";
import { ENERGY_SHOW_WORDS, PERIOD_WORDS, type EnergyPanelChoice } from "../../lib/energy";

/** What an Energy panel shows: in Add a panel, and in its Edit menu → Content. */
export function EnergyPanelFields({ value, onChange }: { value: EnergyPanelChoice; onChange: (v: EnergyPanelChoice) => void }) {
  return (
    <>
      <FormControl fullWidth size="small">
        <InputLabel id="energy-show">Show</InputLabel>
        <Select labelId="energy-show" label="Show" value={value.show} onChange={(e) => onChange({ ...value, show: e.target.value as EnergyPanelChoice["show"] })}>
          {(Object.keys(ENERGY_SHOW_WORDS) as EnergyPanelChoice["show"][]).map((k) => (
            <MenuItem key={k} value={k}>
              {ENERGY_SHOW_WORDS[k]}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {value.show !== "live" && (
        <FormControl fullWidth size="small">
          <InputLabel id="energy-period">Period</InputLabel>
          <Select labelId="energy-period" label="Period" value={value.period} onChange={(e) => onChange({ ...value, period: e.target.value as EnergyPanelChoice["period"] })}>
            {(Object.keys(PERIOD_WORDS) as EnergyPanelChoice["period"][]).map((k) => (
              <MenuItem key={k} value={k}>
                {PERIOD_WORDS[k]}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}
    </>
  );
}
