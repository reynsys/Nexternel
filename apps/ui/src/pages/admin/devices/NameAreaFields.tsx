import { FormControl, InputLabel, MenuItem, Select, TextField } from "@mui/material";
import { AREA } from "../../../lib/area-labels";

/** The name and area of something made in Nexternel or being added to it. */
export function NameAreaFields({
  idPrefix,
  areas,
  name,
  areaId,
  onName,
  onArea,
  disabled = false,
}: {
  idPrefix: string;
  areas: { id: string; name: string }[];
  name: string;
  areaId: string;
  onName: (name: string) => void;
  onArea: (areaId: string) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <TextField id={`${idPrefix}-name`} label="Name" value={name} onChange={(e) => onName(e.target.value)} disabled={disabled} inputProps={{ maxLength: 100 }} fullWidth />
      <FormControl fullWidth disabled={disabled}>
        <InputLabel id={`${idPrefix}-area`}>{AREA.singular}</InputLabel>
        <Select labelId={`${idPrefix}-area`} label={AREA.singular} value={areaId} onChange={(e) => onArea(e.target.value)}>
          <MenuItem value="">No {AREA.singular.toLowerCase()}</MenuItem>
          {areas.map((a) => (
            <MenuItem key={a.id} value={a.id}>
              {a.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </>
  );
}
