import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { api } from "../../../api";
import { IconPicker } from "../../../components/IconPicker";
import { ItemIcon } from "../../../lib/icons/ItemIcon";
import { StatusLimitsDialog, readingCanHaveLight } from "../../../components/status-light/StatusLightFields";
import { ButtonRow } from "../../../components/ButtonRow";

export type ReadingToEdit = {
  capabilityId: string;
  /** The name the device reports. */
  originalName: string;
  customName: string | null;
  icon: string | null;
  kind: string;
  unit?: string | null;
  difference?: boolean;
  /** Its name is set somewhere else (a calculated reading, a Nexternel switch: Change). */
  nameElsewhere?: boolean;
};

/**
 * A reading's own name and icon, used everywhere it appears. Device updates never change them;
 * "Reset name" goes back to what the device reports.
 */
export function ReadingSettingsDialog({
  reading,
  onClose,
  onSaved,
}: {
  reading: ReadingToEdit | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("auto");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!reading) return;
    setName(reading.customName ?? reading.originalName);
    setIcon(reading.icon || "auto");
    setError(null);
  }, [reading]);

  async function save() {
    if (!reading) return;
    setBusy(true);
    setError(null);
    try {
      const trimmed = name.trim();
      await api.updateCapability(reading.capabilityId, {
        ...(reading.nameElsewhere ? {} : { name: trimmed && trimmed !== reading.originalName ? trimmed : null }),
        icon,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(reading)} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{reading?.nameElsewhere ? (readingCanHaveLight(reading.kind) ? "Icon & status light" : "Icon") : "Name & icon"}</DialogTitle>
      <DialogContent>
        <ButtonRow sx={{ pt: 1 }}>
          {reading?.nameElsewhere ? null : (
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            autoFocus
            inputProps={{ maxLength: 100 }}
            helperText={`Device's name: ${reading?.originalName ?? ""}`}
          />
          )}
          {reading && !reading.nameElsewhere && name.trim() !== reading.originalName && (
            <Button size="small" sx={{ alignSelf: "flex-start" }} onClick={() => setName(reading.originalName)}>
              Use the device's name
            </Button>
          )}
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="body2" color="text.secondary" sx={{ width: 40 }}>
              Icon
            </Typography>
            <Button
              variant="outlined"
              onClick={() => setPickerOpen(true)}
              startIcon={<ItemIcon iconId={icon} kind={reading?.kind} />}
            >
              Change icon
            </Button>
          </Stack>
          {reading && readingCanHaveLight(reading.kind) ? (
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
                Status light
              </Typography>
              <Button size="small" onClick={() => setLimitsOpen(true)} sx={{ flex: "none" }}>
                Change limits
              </Button>
            </Stack>
          ) : null}
          {error && <Alert severity="error">{error}</Alert>}
        </ButtonRow>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={busy}>
          Save
        </Button>
      </DialogActions>
      <IconPicker
        open={pickerOpen}
        value={icon}
        kind={reading?.kind}
        autoLabel="Automatic"
        onChange={setIcon}
        onClose={() => setPickerOpen(false)}
      />
      {limitsOpen && reading ? (
        <StatusLimitsDialog
          reading={{
            id: reading.capabilityId,
            name: name.trim() || reading.originalName,
            unit: reading.unit ?? null,
            difference: reading.difference,
            kind: reading.kind,
          }}
          onClose={() => setLimitsOpen(false)}
        />
      ) : null}
    </Dialog>
  );
}
