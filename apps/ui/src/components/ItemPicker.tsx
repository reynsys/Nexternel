import { useMemo } from "react";
import { Autocomplete, Box, TextField, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import DevicesOtherIcon from "@mui/icons-material/DevicesOther";
import { deviceItemName } from "@nexternel/domain";
import type { Capability } from "../api";
import { capabilityWidgetTitle } from "../lib/capability-labels";
import { capabilityDeviceGroupLabel, capabilityMatchesSearch, sortCapabilitiesForPicker } from "../lib/capability-picker";
import { ICON_SIZE } from "../lib/appearance/type";
import { ItemIcon } from "../lib/icons/ItemIcon";
import { parseCapabilityReading } from "../panels/parse-capability-reading";

/**
 * Choose one reading or switch, searchable, as a real list: each device a heading bar with its icon,
 * each of its readings and switches a row with its icon, its name, and its value now on the right.
 * `problem`: what is wrong with the choice, shown in red under the box.
 */
export function ItemPicker({
  label,
  items,
  value,
  onChange,
  problem = null,
  maxWidth = 460,
}: {
  label: string;
  items: Capability[];
  value: string;
  onChange: (id: string) => void;
  problem?: string | null;
  maxWidth?: number;
}) {
  const sorted = useMemo(() => sortCapabilitiesForPicker(items), [items]);
  return (
    <Autocomplete
      size="small"
      options={sorted}
      value={sorted.find((c) => c.id === value) ?? null}
      onChange={(_e, c) => onChange(c?.id ?? "")}
      groupBy={capabilityDeviceGroupLabel}
      getOptionLabel={(c) => deviceItemName(c.deviceName ?? "", c.name ?? "", " · ")}
      getOptionKey={(c) => c.id}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(list, s) => list.filter((c) => capabilityMatchesSearch(c, s.inputValue))}
      renderGroup={(g) => (
        <Box component="li" key={g.key} sx={{ listStyle: "none" }}>
          <Box
            sx={(t) => ({
              position: "sticky",
              top: 0,
              zIndex: 1,
              display: "flex",
              alignItems: "center",
              gap: 1,
              px: 1.5,
              py: 0.75,
              backgroundColor: t.palette.background.paper,
              // Grey, so a heading never looks like the row under the pointer or the chosen one (those are in the main colour).
              backgroundImage: `linear-gradient(${alpha(t.palette.text.primary, 0.08)}, ${alpha(t.palette.text.primary, 0.08)})`,
              borderTop: `1px solid ${t.palette.divider}`,
              borderBottom: `1px solid ${t.palette.divider}`,
            })}
          >
            <DevicesOtherIcon fontSize="small" sx={{ color: "text.secondary" }} aria-hidden />
            <Typography variant="body2" sx={{ fontWeight: "fontWeightBold" }}>
              {g.group}
            </Typography>
          </Box>
          <Box component="ul" sx={{ p: 0, m: 0 }}>
            {g.children}
          </Box>
        </Box>
      )}
      renderOption={({ key, ...props }, c) => {
        const { value: now, unit } = parseCapabilityReading(c);
        return (
          <Box
            component="li"
            key={key}
            {...props}
            sx={(t) => ({
              display: "flex",
              alignItems: "center",
              gap: 1.25,
              pl: 2,
              pr: 1.5,
              minHeight: 40,
              "&:not(:last-of-type)": { borderBottom: `1px solid ${t.palette.divider}` },
            })}
          >
            <ItemIcon iconId={c.icon} kind={c.kind} sx={{ fontSize: ICON_SIZE.title, color: "text.secondary" }} />
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
              {(c.name ?? "").trim() || capabilityWidgetTitle(c)}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
              {now}
              {unit ? ` ${unit}` : ""}
            </Typography>
          </Box>
        );
      }}
      slotProps={{ listbox: { sx: { py: 0 } } }}
      noOptionsText="Nothing found"
      renderInput={(p) => <TextField {...p} label={label} error={Boolean(problem)} helperText={problem ?? undefined} />}
      sx={{ width: "100%", maxWidth }}
    />
  );
}
