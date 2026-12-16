import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import BarChartRoundedIcon from "@mui/icons-material/BarChartRounded";
import ViewListRoundedIcon from "@mui/icons-material/ViewListRounded";
import { Box, FormControl, InputLabel, MenuItem, Select } from "@mui/material";
import { ICON_SIZE } from "../../lib/appearance/type";
import { ENERGY_SHOW_WORDS, PERIOD_WORDS, type EnergyPanelChoice, type EnergyShow } from "../../lib/energy";
import { EnergyPanel } from "../../panels/EnergyPanel";
import { ChoiceTile } from "../../skins/ThemePresetTile";
import { useContentSurfaceSx } from "../../skins/useSurfaceStyles";

const SHOW_ICON = { use: BarChartRoundedIcon, live: BoltRoundedIcon, devices: ViewListRoundedIcon } as const;

/**
 * What an Energy panel shows: in Add a panel, and in its Edit menu → Content. All three are in sight
 * (Rey 16/12: Live power was not found in a drop-down); `sample` shows the chosen one under them.
 */
export function EnergyPanelFields({ value, onChange, sample = false }: { value: EnergyPanelChoice; onChange: (v: EnergyPanelChoice) => void; sample?: boolean }) {
  const surfaceSx = useContentSurfaceSx();
  return (
    <>
      <Box role="group" aria-label="Show" sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "var(--nx-control-gap)" }}>
        {(Object.keys(ENERGY_SHOW_WORDS) as EnergyShow[]).map((k) => {
          const Icon = SHOW_ICON[k];
          return (
            <ChoiceTile key={k} selected={value.show === k} onClick={() => onChange({ ...value, show: k })} title={ENERGY_SHOW_WORDS[k]}>
              <Icon color="primary" sx={{ fontSize: ICON_SIZE.feature, mb: 0.25 }} />
            </ChoiceTile>
          );
        })}
      </Box>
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
      {sample ? (
        <Box sx={[...(Array.isArray(surfaceSx) ? surfaceSx : [surfaceSx]), { height: 420, overflow: "hidden" }]}>
          <EnergyPanel config={{ energyShow: value.show, energyPeriod: value.period }} />
        </Box>
      ) : null}
    </>
  );
}
