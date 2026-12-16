/**
 * Settings → General: what is the same for the whole home (Rey 16/12: one place for it, not spread over
 * pages). Small tiles, each with its own window. The clock (12 or 24 hours) and the first day of the week
 * belong here too; until then the browser decides the clock and weeks start on Monday.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Box, Button, Card, CardContent, FormControl, InputLabel, MenuItem, Paper, Select, Typography } from "@mui/material";
import { CURRENCIES, currencyOf } from "@nexternel/domain";
import { api } from "../../../api";
import { EditWindow } from "../../../components/EditWindow";
import { PlaceSearch, type ChosenPlace } from "../../../components/PlaceSearch";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";

type General = { place: ChosenPlace | null; currency: string };

export function GeneralSettingsPage() {
  const surfaceSx = useContentSurfaceSx();
  const { isAdmin, permissions } = useShellAuth();
  const canEdit = hasPermission(permissions, "editDevices", Boolean(isAdmin));
  const [data, setData] = useState<General | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<"place" | "currency" | null>(null);

  const load = useCallback(async () => {
    try {
      const [{ place }, { currency }] = await Promise.all([api.automations(), api.energySettings()]);
      setData({ place, currency });
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not load");
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveChanges(["energy", "automations"], load);

  if (!data) return error ? <Alert severity="error">{error}</Alert> : null;
  const currency = currencyOf(data.currency);
  const close = () => setOpen(null);
  const saved = async () => {
    await load();
    setOpen(null);
  };
  return (
    <>
      <Card sx={surfaceSx}>
        <CardContent>
          {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 240px), 1fr))", gap: 1.5 }}>
            <Choice label="Location" value={data.place?.name ?? "Not set"} onEdit={canEdit ? () => setOpen("place") : undefined} />
            <Choice label="Currency" value={`${currency.name} (${currency.symbol})`} onEdit={canEdit ? () => setOpen("currency") : undefined} />
          </Box>
        </CardContent>
      </Card>
      {open === "place" ? <PlaceWindow place={data.place} onClose={close} onSaved={saved} /> : null}
      {open === "currency" ? <CurrencyWindow code={currency.code} onClose={close} onSaved={saved} /> : null}
    </>
  );
}

function Choice({ label, value, onEdit }: { label: string; value: ReactNode; onEdit?: () => void }) {
  return (
    <Paper variant="inset" sx={{ p: 1.5, minWidth: 0, display: "flex", alignItems: "center", gap: 1.5 }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="subtitle1" component="div" fontWeight="fontWeightBold" sx={{ overflowWrap: "anywhere" }}>
          {value}
        </Typography>
      </Box>
      {onEdit ? (
        <Button variant="outlined" size="small" aria-label={`Edit ${label}`} onClick={onEdit}>
          Edit
        </Button>
      ) : null}
    </Paper>
  );
}

function PlaceWindow({ place: was, onClose, onSaved }: { place: ChosenPlace | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [place, setPlace] = useState(was);
  return (
    <EditWindow
      title="Location"
      ready={place !== null && place !== was}
      onClose={onClose}
      save={async () => {
        await api.setAutomationPlace({ name: place!.name, latitude: place!.latitude, longitude: place!.longitude });
        await onSaved();
      }}
    >
      <PlaceSearch value={place} onChange={setPlace} search={api.weatherGeocode} />
    </EditWindow>
  );
}

function CurrencyWindow({ code: was, onClose, onSaved }: { code: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [code, setCode] = useState(was);
  return (
    <EditWindow
      title="Currency"
      onClose={onClose}
      save={async () => {
        await api.energyCurrency(code);
        await onSaved();
      }}
    >
      <FormControl size="small" fullWidth>
        <InputLabel id="energy-currency">Currency</InputLabel>
        <Select labelId="energy-currency" label="Currency" value={code} onChange={(e) => setCode(e.target.value)}>
          {CURRENCIES.map((c) => (
            <MenuItem key={c.code} value={c.code}>
              {c.name} ({c.symbol})
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </EditWindow>
  );
}
