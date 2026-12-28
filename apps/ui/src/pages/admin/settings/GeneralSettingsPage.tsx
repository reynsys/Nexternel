/**
 * Settings → General: what is the same for the whole home (Rey 16/12: one place for it, not spread over
 * pages), in three groups side by side. Each choice has its own window. The home's name is not here: that is
 * its Nexternel Anywhere name.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Autocomplete, Box, Button, Card, CardContent, FormControl, InputLabel, MenuItem, Paper, Select, TextField, Typography } from "@mui/material";
import { CLOCKS, CURRENCIES, currencyOf, DATE_ORDERS, TEMPERATURE_UNITS, WEEK_STARTS, WIND_UNITS, type HomeFormat } from "@nexternel/domain";
import { api, type DashboardSummary, type General } from "../../../api";
import { EditWindow } from "../../../components/EditWindow";
import { PlaceSearch, type ChosenPlace } from "../../../components/PlaceSearch";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";

type Data = { place: ChosenPlace | null; currency: string; general: General; dashboards: DashboardSummary[] };

const CLOCK_WORDS: Record<HomeFormat["clock"], string> = { "24": "24-hour (17:30)", "12": "12-hour (5:30 pm)" };
const DATE_WORDS: Record<HomeFormat["date"], string> = { dmy: "Day first (31/12/2026)", mdy: "Month first (12/31/2026)", ymd: "Year first (2026-12-31)" };
const DAY_WORDS: Record<HomeFormat["weekStart"], string> = { 1: "Monday", 0: "Sunday", 6: "Saturday" };
const zoneWords = (zone: string) => zone.replace(/_/g, " ");

type Open = "place" | "zone" | "dashboard" | "currency" | "clock" | "date" | "weekStart" | "wind" | "temperature";

export function GeneralSettingsPage() {
  const surfaceSx = useContentSurfaceSx();
  const { isAdmin, permissions } = useShellAuth();
  const canEdit = hasPermission(permissions, "editDevices", Boolean(isAdmin));
  const canDashboards = hasPermission(permissions, "editDashboards", Boolean(isAdmin));
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  const load = useCallback(async () => {
    try {
      const [{ place }, { currency }, { general }, { dashboards }] = await Promise.all([api.automations(), api.energySettings(), api.general(), api.dashboards()]);
      setData({ place, currency, general, dashboards });
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not load");
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveChanges(["energy", "automations", "general", "dashboards"], load);

  if (!data) return error ? <Alert severity="error">{error}</Alert> : null;
  const { general, dashboards } = data;
  const currency = currencyOf(data.currency);
  const first = dashboards.find((d) => d.isDefault) ?? null;
  const close = () => setOpen(null);
  const saved = async () => {
    await load();
    setOpen(null);
  };
  const row = (what: Open, label: string, value: ReactNode, may = canEdit) => <Choice label={label} value={value} onEdit={may ? () => setOpen(what) : undefined} />;
  /** One of a few: the same window for each. */
  const pick = <K extends keyof HomeFormat>(key: K, label: string, options: readonly HomeFormat[K][], words: (v: HomeFormat[K]) => string) => (
    <PickWindow
      label={label}
      value={String(general[key])}
      options={options.map((v) => ({ value: String(v), text: words(v) }))}
      onClose={close}
      save={async (v) => {
        await api.generalChange({ [key]: options.find((o) => String(o) === v) });
        await saved();
      }}
    />
  );

  return (
    <>
      <Card sx={surfaceSx}>
        <CardContent>
          {error ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          ) : null}
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 2, alignItems: "start" }}>
            <Group title="Home">
              {row("place", "Location", data.place?.name ?? "Not set")}
              {row("zone", "Time zone", zoneWords(general.timeZone))}
              {row("dashboard", "First dashboard", first?.name ?? "Not set", canDashboards)}
            </Group>
            <Group title="Date and time">
              {row("clock", "Clock", CLOCK_WORDS[general.clock])}
              {row("date", "Date", DATE_WORDS[general.date])}
              {row("weekStart", "Week starts on", DAY_WORDS[general.weekStart])}
            </Group>
            <Group title="Units">
              {row("currency", "Currency", `${currency.name} (${currency.symbol})`)}
              {row("wind", "Wind speed", general.wind)}
              {row("temperature", "Temperature", general.temperature)}
            </Group>
          </Box>
        </CardContent>
      </Card>
      {open === "place" ? <PlaceWindow place={data.place} onClose={close} onSaved={saved} /> : null}
      {open === "zone" ? <ZoneWindow zone={general.timeZone} onClose={close} onSaved={saved} /> : null}
      {open === "currency" ? (
        <PickWindow
          label="Currency"
          value={currency.code}
          options={CURRENCIES.map((c) => ({ value: c.code, text: `${c.name} (${c.symbol})` }))}
          onClose={close}
          save={async (code) => {
            await api.energyCurrency(code);
            await saved();
          }}
        />
      ) : null}
      {open === "dashboard" ? (
        <PickWindow
          label="First dashboard"
          value={first?.id ?? ""}
          options={dashboards.map((d) => ({ value: d.id, text: d.name }))}
          onClose={close}
          save={async (id) => {
            await api.saveDashboard(id, { isDefault: true });
            await saved();
          }}
        />
      ) : null}
      {open === "clock" ? pick("clock", "Clock", CLOCKS, (v) => CLOCK_WORDS[v]) : null}
      {open === "date" ? pick("date", "Date", DATE_ORDERS, (v) => DATE_WORDS[v]) : null}
      {open === "weekStart" ? pick("weekStart", "Week starts on", WEEK_STARTS, (v) => DAY_WORDS[v]) : null}
      {open === "wind" ? pick("wind", "Wind speed", WIND_UNITS, (v) => v) : null}
      {open === "temperature" ? pick("temperature", "Temperature", TEMPERATURE_UNITS, (v) => v) : null}
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="inset" component="section" sx={{ px: 2, pt: 1.5, pb: 0.5, minWidth: 0 }}>
      <Typography variant="subtitle1" component="h2" fontWeight="fontWeightBold" sx={{ mb: 0.5 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  );
}

function Choice({ label, value, onEdit }: { label: string; value: ReactNode; onEdit?: () => void }) {
  return (
    <Box sx={{ py: 1.25, minWidth: 0, display: "flex", alignItems: "center", gap: 1.5, borderTop: 1, borderColor: "divider" }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {label}
        </Typography>
        <Typography component="div" fontWeight="fontWeightBold" sx={{ overflowWrap: "anywhere" }}>
          {value}
        </Typography>
      </Box>
      {onEdit ? (
        <Button variant="outlined" size="small" aria-label={`Edit ${label}`} onClick={onEdit}>
          Edit
        </Button>
      ) : null}
    </Box>
  );
}

function PickWindow({ label, value: was, options, onClose, save }: { label: string; value: string; options: { value: string; text: string }[]; onClose: () => void; save: (value: string) => Promise<void> }) {
  const [value, setValue] = useState(was);
  return (
    <EditWindow title={label} ready={Boolean(value)} onClose={onClose} save={() => save(value)}>
      <FormControl size="small" fullWidth>
        <InputLabel id="general-pick">{label}</InputLabel>
        <Select labelId="general-pick" label={label} value={value} onChange={(e) => setValue(e.target.value)}>
          {options.map((o) => (
            <MenuItem key={o.value} value={o.value}>
              {o.text}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    </EditWindow>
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

function ZoneWindow({ zone: was, onClose, onSaved }: { zone: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [zone, setZone] = useState<string | null>(was);
  const zones = useMemo(() => [...new Set([was, ...Intl.supportedValuesOf("timeZone")])].sort(), [was]);
  return (
    <EditWindow
      title="Time zone"
      ready={zone !== null}
      onClose={onClose}
      save={async () => {
        await api.generalChange({ timeZone: zone! });
        await onSaved();
      }}
    >
      <Autocomplete size="small" options={zones} value={zone} onChange={(_, v) => setZone(v)} getOptionLabel={zoneWords} renderInput={(params) => <TextField {...params} label="Time zone" />} />
    </EditWindow>
  );
}
