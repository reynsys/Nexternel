import { useState, type FormEvent } from "react";
import { Alert, Box, Button, Stack } from "@mui/material";
import { api, type DeviceRecord } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { NameAreaFields } from "./NameAreaFields";

/** Add or change a Nexternel switch. `device`: the one being changed; null: a new one. */
export function NexternelSwitchForm(props: {
  areas: { id: string; name: string }[];
  device: DeviceRecord | null;
  onLeave: () => void;
  onSaved: (deviceId: string) => void;
}) {
  const [name, setName] = useState(props.device?.name ?? "");
  const [areaId, setAreaId] = useState(props.device?.roomId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (saving || !name.trim()) return;
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), roomId: areaId || null };
    try {
      if (props.device) {
        await api.nexternelSwitchChange(props.device.id, body);
        props.onSaved(props.device.id);
      } else {
        props.onSaved((await api.nexternelSwitchAdd(body)).device.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => void save(e)}>
      <Stack gap={2} sx={{ pt: 1 }}>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" }, gap: 2 }}>
          <NameAreaFields idPrefix="nexternel-switch" areas={props.areas} name={name} areaId={areaId} onName={setName} onArea={setAreaId} />
        </Box>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <ButtonRow justifyContent="space-between">
          <Button onClick={props.onLeave} disabled={saving}>
            {props.device ? "Cancel" : "Back"}
          </Button>
          <Button type="submit" variant="contained" disabled={saving || !name.trim()}>
            {props.device ? "Save" : "Add"}
          </Button>
        </ButtonRow>
      </Stack>
    </form>
  );
}
