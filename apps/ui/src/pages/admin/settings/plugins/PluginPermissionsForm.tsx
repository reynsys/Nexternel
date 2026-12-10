import { useEffect, useState } from "react";
import {
  Autocomplete,
  Box,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Segmented } from "../../../../components/Segmented";
import { api, type Capability, type PluginGrants, type PluginPermissionKey } from "../../../../api";

const LABELS: Record<PluginPermissionKey, string> = {
  devices: "Add its own devices and readings",
  read: "See your readings and history",
  control: "Switch your devices on or off",
  notify: "Post notifications",
  calendar: "Show dates in the Calendar",
};

/** Sensible starting point when installing: everything asked for, except control. */
export function defaultGrants(requested: Partial<Record<PluginPermissionKey, string>>): PluginGrants {
  return {
    devices: Boolean(requested.devices),
    read: requested.read ? "all" : null,
    control: [],
    notify: Boolean(requested.notify),
    calendar: Boolean(requested.calendar),
  };
}

type Area = { id: string; name: string };

type Props = {
  requested: Partial<Record<PluginPermissionKey, string>>;
  grants: PluginGrants;
  onChange: (grants: PluginGrants) => void;
  /** Hide the device picker for control (on the install screen it is set afterwards). */
  controlPickerLater?: boolean;
};

/** One row per permission the plugin asks for, with the plugin's reason underneath. */
export function PluginPermissionsForm({ requested, grants, onChange, controlPickerLater }: Props) {
  const [areas, setAreas] = useState<Area[]>([]);
  const [switches, setSwitches] = useState<Capability[]>([]);
  const keys = (Object.keys(LABELS) as PluginPermissionKey[]).filter((k) => requested[k]);

  useEffect(() => {
    if (requested.read) void api.rooms().then((r) => setAreas(r.rooms.map((a) => ({ id: a.id, name: a.name })))).catch(() => {});
    if (requested.control && !controlPickerLater) {
      void api
        .capabilities()
        .then((r) => setSwitches(r.capabilities.filter((c) => c.kind === "switch" && c.hasCommand)))
        .catch(() => {});
    }
  }, [requested.read, requested.control, controlPickerLater]);

  if (keys.length === 0) {
    return <Typography color="text.secondary">This extension does not ask for any permissions.</Typography>;
  }

  return (
    <Stack spacing={1.5}>
      {keys.map((key) => {
        const reason = requested[key];
        const on =
          key === "devices" ? grants.devices
          : key === "notify" ? grants.notify
          : key === "calendar" ? grants.calendar
          : key === "read" ? grants.read !== null
          : grants.control.length > 0;
        return (
          <Box key={key}>
            {key === "control" ? (
              <Typography variant="body2" sx={{ fontWeight: "fontWeightBold" }}>
                {LABELS[key]}
              </Typography>
            ) : (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={on}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      if (key === "devices") onChange({ ...grants, devices: checked });
                      if (key === "notify") onChange({ ...grants, notify: checked });
                      if (key === "calendar") onChange({ ...grants, calendar: checked });
                      if (key === "read") onChange({ ...grants, read: checked ? "all" : null });
                    }}
                  />
                }
                label={<Typography variant="body2" sx={{ fontWeight: "fontWeightBold" }}>{LABELS[key]}</Typography>}
              />
            )}
            <Typography variant="body2" color="text.secondary" sx={{ pl: key === "control" ? 0 : 4 }}>
              {reason}
            </Typography>

            {key === "read" && grants.read !== null ? (
              <Box sx={{ pl: 4, pt: 0.5 }}>
                <Segmented<"all" | "chosen">
                  label="Which areas"
                  value={grants.read === "all" ? "all" : "chosen"}
                  onChange={(v) => onChange({ ...grants, read: v === "all" ? "all" : [] })}
                  options={[
                    { value: "all", label: "All areas" },
                    { value: "chosen", label: "Only these areas" },
                  ]}
                />
                {grants.read !== "all" ? (
                  <Autocomplete
                    multiple
                    size="small"
                    options={areas}
                    getOptionLabel={(a) => a.name}
                    value={areas.filter((a) => (grants.read as string[]).includes(a.id))}
                    onChange={(_, v) => onChange({ ...grants, read: v.map((a) => a.id) })}
                    renderInput={(params) => <TextField {...params} label="Areas it may see" />}
                  />
                ) : null}
              </Box>
            ) : null}

            {key === "control" ? (
              controlPickerLater ? (
                <Typography variant="body2" color="text.secondary" sx={{ pt: 0.5 }}>
                  Choose its devices after installing, under Permissions.
                </Typography>
              ) : (
                <Autocomplete
                  multiple
                  size="small"
                  sx={{ pt: 1 }}
                  options={switches}
                  getOptionLabel={(c) => (c.roomName ? `${c.name} (${c.roomName})` : c.name)}
                  value={switches.filter((c) => grants.control.includes(c.id))}
                  onChange={(_, v) => onChange({ ...grants, control: v.map((c) => c.id) })}
                  renderInput={(params) => (
                    <TextField {...params} label="Devices it may switch" />
                  )}
                />
              )
            ) : null}
          </Box>
        );
      })}
    </Stack>
  );
}
