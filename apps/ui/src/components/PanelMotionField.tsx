import { FormControl, InputLabel, MenuItem, Select } from "@mui/material";
import type { PanelMotion } from "../lib/motion";
import { useHasDecor } from "../skins/looks/LookDecor";

/**
 * Edit → Look: this panel's Animations — follow Settings → Appearance, or always on / off.
 * Only offered when something in the panel can move: the Look draws moving panel frames, or the
 * panel has switches (whose styles can animate). Otherwise the choice would change nothing.
 */
export function PanelMotionField({
  value,
  onChange,
  switches = false,
  moves = false,
}: {
  value: PanelMotion;
  onChange: (v: PanelMotion) => void;
  /** The panel shows switches. */
  switches?: boolean;
  /** The panel itself moves (Live power). */
  moves?: boolean;
}) {
  const lookMoves = useHasDecor("panel");
  if (!lookMoves && !switches && !moves) return null;
  return (
    <FormControl fullWidth size="small">
      <InputLabel id="panel-motion">Animations</InputLabel>
      <Select labelId="panel-motion" label="Animations" value={value} onChange={(e) => onChange(e.target.value as PanelMotion)}>
        <MenuItem value="follow">As in Settings → Appearance</MenuItem>
        <MenuItem value="on">On for this panel</MenuItem>
        <MenuItem value="off">Off for this panel</MenuItem>
      </Select>
    </FormControl>
  );
}
