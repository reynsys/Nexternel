/**
 * Settings → Energy: the meters and their prices, and the devices shown on Energy panels. Everything saves
 * by itself; a new meter from the moment its reading is chosen.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControl,
  FormControlLabel,
  InputAdornment,
  InputLabel,
  Menu,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import { Link } from "react-router-dom";
import {
  CURRENCIES,
  currencyOf,
  ENERGY_KIND_WORDS,
  ENERGY_KINDS,
  energyUnitFor,
  GAS_KWH_PER_M3,
  measuresEnergy,
  STANDING_EVERY,
  type Currency,
  type EnergyKind,
  type EnergyPrice,
  type StandingEvery,
} from "@nexternel/domain";
import { api, type EnergyReading, type EnergySettings, type EnergySource, type EnergySourceBody } from "../../../api";
import { useConfirm } from "../../../components/confirm";
import { PageActions } from "../../../components/PageHeader";
import { ICON_SIZE } from "../../../lib/appearance/type";
import { SOURCE_COLOURS, wattsText } from "../../../lib/energy";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Could not save");
const EVERY_WORDS: Record<StandingEvery, string> = { day: "Day", month: "Month", year: "Year" };
const pad = (n: number) => String(n).padStart(2, "0");
const dayText = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const readingName = (r: EnergyReading) => (r.device === r.name ? r.name : `${r.device} · ${r.name}`);

export function EnergySettingsPage() {
  const surfaceSx = useContentSurfaceSx();
  const { isAdmin, permissions } = useShellAuth();
  const canEdit = hasPermission(permissions, "editDevices", Boolean(isAdmin));
  const [data, setData] = useState<EnergySettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<EnergyKind | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.energySettings());
      setError(null);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Could not load");
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveChanges(["energy", "devices", "capabilities"], load);

  if (!data) return error ? <Alert severity="error">{error}</Alert> : null;

  const there = new Set(data.sources.map((s) => s.kind));
  const currency = currencyOf(data.currency);

  return (
    <Stack spacing={2}>
      {canEdit ? (
        <PageActions>
          <Button variant="contained" disabled={adding !== null} onClick={(e) => setMenu(e.currentTarget)}>
            Add
          </Button>
        </PageActions>
      ) : null}
      <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
        {ENERGY_KINDS.map((k) => (
          <MenuItem
            key={k}
            disabled={k !== "other" && there.has(k)}
            onClick={() => {
              setMenu(null);
              setAdding(k);
            }}
          >
            {ENERGY_KIND_WORDS[k]}
          </MenuItem>
        ))}
      </Menu>

      {error ? <Alert severity="error">{error}</Alert> : null}

      {data.sources.map((s) => (
        <SourceCard key={s.id} kind={s.kind} source={s} data={data} currency={currency} canEdit={canEdit} onChanged={load} />
      ))}
      {adding ? (
        <SourceCard
          key={`new-${adding}`}
          kind={adding}
          source={null}
          data={data}
          currency={currency}
          canEdit
          onChanged={async () => {
            await load();
            setAdding(null);
          }}
          onDrop={() => setAdding(null)}
        />
      ) : null}

      {!data.sources.length && !adding ? (
        <Card sx={surfaceSx}>
          <CardContent>
            <Stack alignItems="center" spacing={1.5} sx={{ py: 4 }}>
              <BoltRoundedIcon sx={{ fontSize: ICON_SIZE.empty, color: "primary.main" }} />
              <Typography variant="h6">No meters yet</Typography>
              {canEdit && !data.readings.length ? (
                <Button component={Link} to="/admin/devices?add=1" variant="outlined">
                  Add device
                </Button>
              ) : null}
            </Stack>
          </CardContent>
        </Card>
      ) : null}

      {data.devices.length ? <DevicesCard devices={data.devices} canEdit={canEdit} onSaved={load} /> : null}

      {data.sources.length ? (
        <Card sx={surfaceSx}>
          <CardContent>
            <FormControl size="small" sx={{ width: { xs: "100%", sm: 260 } }} disabled={!canEdit}>
              <InputLabel id="energy-currency">Currency</InputLabel>
              <Select
                labelId="energy-currency"
                label="Currency"
                value={currency.code}
                onChange={(e) => {
                  const code = e.target.value;
                  setData({ ...data, currency: code });
                  void api.energyCurrency(code).catch((err) => setError(errorText(err)));
                }}
              >
                {CURRENCIES.map((c) => (
                  <MenuItem key={c.code} value={c.code}>
                    {c.name} ({c.symbol})
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </CardContent>
        </Card>
      ) : null}
    </Stack>
  );
}

/** A price as it is typed. */
type PriceRow = { key: number; price: string; standing: string; every: StandingEvery; from: string };

const numberText = (n: number) => String(Number(n.toFixed(6)));
function typedNumber(text: string): number | null {
  const t = text.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function SourceCard({
  kind,
  source,
  data,
  currency,
  canEdit,
  onChanged,
  onDrop,
}: {
  kind: EnergyKind;
  source: EnergySource | null;
  data: EnergySettings;
  currency: Currency;
  canEdit: boolean;
  onChanged: () => Promise<void>;
  /** A new one that was not added after all. */
  onDrop?: () => void;
}) {
  const surfaceSx = useContentSurfaceSx();
  const { confirm } = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(source?.name ?? "");
  const [itemId, setItemId] = useState(source?.itemId ?? "");
  const [sentItemId, setSentItemId] = useState(source?.sentItemId ?? "");
  const [inKwh, setInKwh] = useState(source ? source.kwhPerM3 !== null : true);
  const [perM3, setPerM3] = useState(numberText(source?.kwhPerM3 ?? GAS_KWH_PER_M3));
  const nextKey = useRef(1);
  const saving = useRef(false);
  const saved = useRef("");

  const reading = data.readings.find((r) => r.id === itemId);
  const ownUnit = reading ? energyUnitFor(reading.unit) : (source?.unit ?? (kind === "water" ? "m³" : "kWh"));
  const gasInM3 = kind === "gas" && ownUnit === "m³";
  const unit = gasInM3 && inKwh ? "kWh" : ownUnit;
  // On bills: 26.3 p per kWh, but £1.90 per m³.
  const minor = unit === "kWh" ? currency.minor : null;
  const unitTimes = minor ? 100 : 1;
  const standingTimes = (every: StandingEvery) => (every === "day" && currency.minor ? 100 : 1);

  const rowOf = (p: EnergyPrice): PriceRow => ({
    key: nextKey.current++,
    price: numberText(p.unitPrice * unitTimes),
    standing: p.standing ? numberText(p.standing * standingTimes(p.every)) : "",
    every: p.every,
    from: p.from,
  });
  const firstDay = source?.since ?? dayText(new Date(Date.now() - 30 * 24 * 3_600_000));
  const [rows, setRows] = useState<PriceRow[]>(() => (source?.prices.length ? source.prices.map(rowOf) : [{ key: 0, price: "", standing: "", every: "day", from: firstDay }]));

  const used = new Set(data.sources.filter((s) => s.id !== source?.id).map((s) => s.itemId));
  const choices = data.readings.filter((r) => measuresEnergy(kind, r.unit) && !used.has(r.id));

  /** Saves what is on the card, with `now` already changed. */
  async function save(now: { name?: string; itemId?: string; sentItemId?: string; inKwh?: boolean; perM3?: string; rows?: PriceRow[] } = {}) {
    const item = now.itemId ?? itemId;
    const called = (now.name ?? name).trim();
    if (!item || (kind === "other" && !called)) return;
    const factor = typedNumber(now.perM3 ?? perM3);
    const prices = (now.rows ?? rows).flatMap((r): EnergyPrice[] => {
      const price = typedNumber(r.price);
      const standing = typedNumber(r.standing);
      if ((price === null && standing === null) || !/^\d{4}-\d{2}-\d{2}$/.test(r.from)) return [];
      const money = (n: number | null, times: number) => Number(((n ?? 0) / times).toFixed(8));
      return [{ from: r.from, unitPrice: money(price, unitTimes), standing: money(standing, standingTimes(r.every)), every: r.every }];
    });
    const body: EnergySourceBody = { kind, name: called, itemId: item, sentItemId: (now.sentItemId ?? sentItemId) || null, kwhPerM3: (now.inKwh ?? inKwh) ? factor || GAS_KWH_PER_M3 : null, prices };
    const text = JSON.stringify(body);
    if (text === saved.current || (!source && saving.current)) return;
    saving.current = true;
    try {
      if (source) await api.energySourceChange(source.id, body);
      else await api.energySourceAdd(body);
      saved.current = text;
      setError(null);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      saving.current = false;
    }
  }

  async function remove() {
    if (!source) return onDrop?.();
    if (!(await confirm({ title: `Remove ${source.name}?`, message: "Its totals are removed too.", confirmLabel: "Remove" }))) return;
    try {
      await api.energySourceRemove(source.id);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const change = (key: number, patch: Partial<PriceRow>) => {
    const next = rows.map((r) => (r.key === key ? { ...r, ...patch } : r));
    setRows(next);
    return next;
  };
  function newPrice() {
    const today = new Date();
    const taken = new Set(rows.map((r) => r.from));
    let from = dayText(today);
    for (let i = 1; taken.has(from); i++) from = dayText(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
    const last = rows[0];
    setRows([{ key: nextKey.current++, price: "", standing: last?.standing ?? "", every: last?.every ?? "day", from }, ...rows]);
  }

  const field = { size: "small", disabled: !canEdit, fullWidth: true } as const;
  const title = source && kind === "other" ? source.name : ENERGY_KIND_WORDS[kind];
  const half = { display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" } } as const;

  return (
    <Card sx={surfaceSx}>
      <CardContent>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
          <Box sx={{ width: 12, height: 12, borderRadius: 0.4, bgcolor: SOURCE_COLOURS[kind], flexShrink: 0 }} />
          <Typography variant="h6" noWrap sx={{ flex: 1, minWidth: 0 }}>
            {title}
          </Typography>
          {canEdit ? (
            <Button variant="outlined" size="small" onClick={() => void remove()}>
              {source ? "Remove" : "Cancel"}
            </Button>
          ) : null}
        </Stack>
        <Stack spacing={2}>
          {error ? <Alert severity="error">{error}</Alert> : null}
          <Box sx={half}>
            {kind === "other" ? <TextField {...field} label="Name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() !== source?.name && void save()} slotProps={{ htmlInput: { maxLength: 40 } }} /> : null}
            <Box>
              <ReadingSelect
                label="Meter"
                value={itemId}
                readings={choices}
                gone={source?.why === "Removed"}
                disabled={!canEdit}
                onChange={(id) => {
                  setItemId(id);
                  void save({ itemId: id });
                }}
              />
              {!choices.length && !itemId ? (
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
                  No device measures this yet.
                </Typography>
              ) : source?.why ? (
                <Typography variant="caption" color="warning.main" component="div" sx={{ mt: 0.5 }}>
                  {source.why}
                </Typography>
              ) : null}
            </Box>
            {kind === "solar" ? (
              <ReadingSelect
                label="Sent to the grid"
                value={sentItemId}
                readings={data.readings.filter((r) => measuresEnergy("electricity", r.unit) && r.id !== itemId && !used.has(r.id))}
                none="Not measured"
                disabled={!canEdit}
                onChange={(id) => {
                  setSentItemId(id);
                  void save({ sentItemId: id });
                }}
              />
            ) : null}
            {gasInM3 ? (
              <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                <FormControl {...field}>
                  <InputLabel id={`show-${source?.id ?? "new"}`}>Shown in</InputLabel>
                  <Select
                    labelId={`show-${source?.id ?? "new"}`}
                    label="Shown in"
                    value={inKwh ? "kWh" : "m³"}
                    onChange={(e) => {
                      setInKwh(e.target.value === "kWh");
                      void save({ inKwh: e.target.value === "kWh" });
                    }}
                  >
                    <MenuItem value="kWh">kWh</MenuItem>
                    <MenuItem value="m³">m³</MenuItem>
                  </Select>
                </FormControl>
                {inKwh ? <TextField {...field} label="1 m³ is" value={perM3} onChange={(e) => setPerM3(e.target.value)} onBlur={() => void save()} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">kWh</InputAdornment> } }} /> : null}
              </Box>
            ) : null}
          </Box>

          {kind === "solar"
            ? null
            : rows.map((r) => (
                <Box
                  key={r.key}
                  onBlur={(e) => {
                    // Saved when the whole row is left, not between its fields.
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void save();
                  }}
                  sx={{ display: "grid", gap: 2, alignItems: "center", gridTemplateColumns: { xs: "repeat(2, minmax(0, 1fr))", md: `repeat(4, minmax(0, 1fr))${rows.length > 1 ? " auto" : ""}` } }}
                >
                  <TextField {...field} label="Price" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} error={Boolean(r.price.trim()) && typedNumber(r.price) === null} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">{`${minor ?? currency.symbol} per ${unit}`}</InputAdornment> } }} />
                  <TextField {...field} label="Standing charge" value={r.standing} onChange={(e) => change(r.key, { standing: e.target.value })} error={Boolean(r.standing.trim()) && typedNumber(r.standing) === null} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">{r.every === "day" && currency.minor ? currency.minor : currency.symbol}</InputAdornment> } }} />
                  <FormControl {...field}>
                    <InputLabel id={`every-${source?.id ?? "new"}-${r.key}`}>Every</InputLabel>
                    <Select
                      labelId={`every-${source?.id ?? "new"}-${r.key}`}
                      label="Every"
                      value={r.every}
                      onChange={(e) => {
                        const every = e.target.value as StandingEvery;
                        // The amount stays the same money: 52 p becomes £0.52.
                        const n = typedNumber(r.standing);
                        void save({ rows: change(r.key, { every, standing: n === null ? r.standing : numberText((n / standingTimes(r.every)) * standingTimes(every)) }) });
                      }}
                    >
                      {STANDING_EVERY.map((k) => (
                        <MenuItem key={k} value={k}>
                          {EVERY_WORDS[k]}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <TextField {...field} type="date" label="From" value={r.from} onChange={(e) => change(r.key, { from: e.target.value })} error={!r.from} slotProps={{ inputLabel: { shrink: true } }} />
                  {rows.length > 1 && canEdit ? (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => {
                        const next = rows.filter((x) => x.key !== r.key);
                        setRows(next);
                        void save({ rows: next });
                      }}
                    >
                      Remove
                    </Button>
                  ) : null}
                </Box>
              ))}
          {kind !== "solar" && canEdit && source?.prices.length ? (
            <Box>
              <Button variant="outlined" size="small" onClick={newPrice}>
                New price
              </Button>
            </Box>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

function ReadingSelect({ label, value, readings, onChange, none, gone, disabled }: { label: string; value: string; readings: EnergyReading[]; onChange: (id: string) => void; none?: string; gone?: boolean; disabled?: boolean }) {
  const id = `reading-${label.replace(/\W+/g, "-")}`;
  const known = readings.some((r) => r.id === value);
  return (
    <FormControl size="small" fullWidth disabled={disabled}>
      <InputLabel id={id} shrink={none ? true : undefined}>
        {label}
      </InputLabel>
      <Select labelId={id} label={label} notched={none ? true : undefined} displayEmpty={Boolean(none)} value={value} onChange={(e) => onChange(e.target.value)}>
        {none ? <MenuItem value="">{none}</MenuItem> : null}
        {value && !known ? (
          <MenuItem value={value} disabled>
            {gone ? "Removed" : "Not available"}
          </MenuItem>
        ) : null}
        {readings.map((r) => (
          <MenuItem key={r.id} value={r.id} sx={{ whiteSpace: "normal" }}>
            {readingName(r)}
            {r.value === null ? "" : ` (${r.value.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${r.unit ?? ""})`}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

function DevicesCard({ devices, canEdit, onSaved }: { devices: EnergySettings["devices"]; canEdit: boolean; onSaved: () => Promise<void> }) {
  const surfaceSx = useContentSurfaceSx();
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState<Set<string>>(() => new Set(devices.filter((d) => d.on).map((d) => d.id)));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  useEffect(() => {
    if (!waiting.current) setOn(new Set(devices.filter((d) => d.on).map((d) => d.id)));
  }, [devices]);

  function tick(id: string, yes: boolean) {
    const next = new Set(on);
    if (yes) next.add(id);
    else next.delete(id);
    setOn(next);
    setError(null);
    waiting.current++;
    queue.current = queue.current
      .then(() => api.energyDevices([...next]))
      .catch((err) => setError(errorText(err)))
      .then(() => {
        waiting.current--;
        if (!waiting.current) return onSaved();
      });
  }

  return (
    <Card sx={surfaceSx}>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Devices
        </Typography>
        {error ? <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert> : null}
        <Box sx={{ display: "grid", columnGap: 2, rowGap: 1, gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 230px), 1fr))" }}>
          {devices.map((d) => (
            <FormControlLabel
              key={d.id}
              sx={{ m: 0, minWidth: 0 }}
              control={<Checkbox checked={on.has(d.id)} disabled={!canEdit} onChange={(e) => tick(d.id, e.target.checked)} />}
              label={
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2">{d.name}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {[d.room, d.watts === null ? null : wattsText(d.watts)].filter(Boolean).join(" · ")}
                  </Typography>
                </Box>
              }
            />
          ))}
        </Box>
      </CardContent>
    </Card>
  );
}
