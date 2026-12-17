/**
 * Settings → Energy, in tabs like Settings → System: Live power, the picture itself with the devices to show
 * in it beside it (LivePowerTab); and Meters, with their prices. A meter is changed in a window with
 * Cancel and Save (Rey 16/12).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  FormControl,
  FormControlLabel,
  FormLabel,
  InputAdornment,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import BoltRoundedIcon from "@mui/icons-material/BoltRounded";
import { Link, useSearchParams } from "react-router-dom";
import {
  currencyOf,
  ENERGY_KIND_WORDS,
  ENERGY_KINDS,
  energyUnitFor,
  GAS_KWH_PER_M3,
  measuresEnergy,
  moneyText,
  priceOn,
  STANDING_EVERY,
  type Currency,
  type EnergyKind,
  type EnergyPrice,
  type StandingEvery,
} from "@nexternel/domain";
import { api, type EnergyReading, type EnergySettings, type EnergySource, type EnergySourceBody } from "../../../api";
import { useConfirm } from "../../../components/confirm";
import { EditWindow, errorText } from "../../../components/EditWindow";
import { PageActions } from "../../../components/PageHeader";
import { ICON_SIZE } from "../../../lib/appearance/type";
import { SOURCE_COLOURS } from "../../../lib/energy";
import { leaveThen } from "../../../lib/leave-guard";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { insetSx } from "../../../skins/surfaceStyles";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";
import { EnergyOnDashboardWindow } from "./EnergyOnDashboardWindow";
import { LivePowerTab } from "./LivePowerTab";
import { Rows } from "./system-parts";

const EVERY_WORDS: Record<StandingEvery, string> = { day: "Every day", month: "Every month", year: "Every year" };
const pad = (n: number) => String(n).padStart(2, "0");
const dayText = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const readingName = (r: EnergyReading) => (r.device === r.name ? r.name : `${r.device} · ${r.name}`);

/** Offered for a new meter. District heating is not (Rey 16/12: nobody knows the word); Other takes a heat meter too. */
const ADD_KINDS = ENERGY_KINDS.filter((k) => k !== "heating");

type Open = { what: "meter"; source: EnergySource | null } | { what: "dashboard" };

export function EnergySettingsPage() {
  const surfaceSx = useContentSurfaceSx();
  const { confirm } = useConfirm();
  const { isAdmin, permissions } = useShellAuth();
  const canEdit = hasPermission(permissions, "editDevices", Boolean(isAdmin));
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<EnergySettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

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

  const currency = currencyOf(data.currency);
  // Live power first (Rey 16/12); without a meter there is nothing to see there yet.
  const asked = params.get("tab");
  const tab = asked === "live" || asked === "meters" ? asked : data.sources.length ? "live" : "meters";
  const close = () => setOpen(null);
  const saved = async () => {
    await load();
    setOpen(null);
  };

  async function showCosts(costs: boolean) {
    setData({ ...data!, costs });
    try {
      await api.energyCosts(costs);
      setError(null);
    } catch (err) {
      setError(errorText(err));
      await load();
    }
  }

  async function remove(source: EnergySource) {
    if (!(await confirm({ title: `Remove ${source.name}?`, message: "Its totals are removed too.", confirmLabel: "Remove" }))) return;
    try {
      await api.energySourceRemove(source.id);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <>
      {canEdit ? (
        <PageActions>
          {data.sources.length ? (
            <Button variant="outlined" onClick={() => setOpen({ what: "dashboard" })}>
              Show on a dashboard
            </Button>
          ) : null}
          {tab === "meters" ? (
            <Button variant="contained" onClick={() => setOpen({ what: "meter", source: null })}>
              Add meter
            </Button>
          ) : null}
        </PageActions>
      ) : null}
      <Card sx={surfaceSx}>
        <CardContent>
          <Tabs value={tab} onChange={(_, v: string) => leaveThen(() => setParams({ tab: v }, { replace: true }))} aria-label="Energy" sx={{ mb: 3 }}>
            <Tab value="live" label="Live power" />
            <Tab value="meters" label="Meters" />
          </Tabs>
          <Stack spacing={2}>
            {error ? <Alert severity="error">{error}</Alert> : null}
            {tab === "meters" ? (
              data.sources.length ? (
                <>
                  <FormControlLabel
                    sx={{ m: 0, alignSelf: "flex-start" }}
                    control={<Switch checked={data.costs} disabled={!canEdit} onChange={(e) => void showCosts(e.target.checked)} />}
                    label="Show costs"
                  />
                  <Rows
                    rows={data.sources.map((s) => ({
                      key: s.id,
                      name: (
                        <Box component="span" sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                          <Box component="span" sx={{ width: 12, height: 12, borderRadius: 0.4, bgcolor: SOURCE_COLOURS[s.kind], flexShrink: 0 }} />
                          <Box component="span" sx={{ minWidth: 0, overflowWrap: "anywhere" }}>{s.name}</Box>
                        </Box>
                      ),
                      what: <MeterText source={s} data={data} currency={currency} />,
                      buttons: canEdit ? (
                        <>
                          <Button variant="outlined" size="small" aria-label={`Remove ${s.name}`} onClick={() => void remove(s)}>
                            Remove
                          </Button>
                          <Button variant="outlined" size="small" aria-label={`Edit ${s.name}`} onClick={() => setOpen({ what: "meter", source: s })}>
                            Edit
                          </Button>
                        </>
                      ) : undefined,
                    }))}
                  />
                </>
              ) : (
                <Empty text="No meters yet">
                  {canEdit && !data.readings.length ? (
                    <Button component={Link} to="/admin/devices?add=1" variant="outlined">
                      Add device
                    </Button>
                  ) : null}
                </Empty>
              )
            ) : (
              <LivePowerTab devices={data.devices} canEdit={canEdit} onSaved={load} />
            )}
          </Stack>
        </CardContent>
      </Card>

      {open?.what === "meter" ? <MeterWindow source={open.source} data={data} currency={currency} onClose={close} onSaved={saved} /> : null}
      {open?.what === "dashboard" ? <EnergyOnDashboardWindow withDevices={data.devices.some((d) => d.on)} onClose={close} /> : null}
    </>
  );
}

function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <Stack alignItems="center" spacing={1.5} sx={{ py: 4 }}>
      <BoltRoundedIcon sx={{ fontSize: ICON_SIZE.empty, color: "primary.main" }} />
      <Typography variant="h6">{text}</Typography>
      {children}
    </Stack>
  );
}

const readingValue = (r: EnergyReading | undefined) => (!r ? "" : r.value === null ? "—" : `${r.value.toLocaleString(undefined, { maximumFractionDigits: r.unit === "W" ? 0 : 1 })} ${r.unit ?? ""}`.trim());

/** With two devices: the one that counts, and the one that takes over when it stops (Rey 17/12: "Device in use" said nothing). */
const roleWord = (main: boolean) => (main ? "Main" : "Backup");

/** A source in the list: the devices that measure it and what each shows now, then the price it has today. */
function MeterText({ source, data, currency }: { source: EnergySource; data: EnergySettings; currency: Currency }) {
  const price = priceOn(source.prices, dayText(new Date()));
  const unit = source.unit === "m³" && source.kwhPerM3 !== null ? "kWh" : source.unit;
  const small = (n: number) => `${numberText(n * 100)}${currency.minor}`;
  const perUnit = price ? `${unit === "kWh" && currency.minor ? small(price.unitPrice) : moneyText(price.unitPrice, currency)} per ${unit}` : null;
  const standing = price?.standing ? `Standing charge ${price.every === "day" && currency.minor ? small(price.standing) : moneyText(price.standing, currency)} ${EVERY_WORDS[price.every].toLowerCase()}` : null;
  const devices = [{ id: source.itemId, why: source.why }, ...(source.secondItemId ? [{ id: source.secondItemId, why: source.secondWhy }] : [])].map((d) => ({ ...d, reading: data.readings.find((r) => r.id === d.id) }));
  return (
    <Box sx={{ display: "grid", gap: 0.5 }}>
      {devices.map((d, i) => (
        <Box key={d.id} sx={{ display: "grid", columnGap: 2, alignItems: "baseline", gridTemplateColumns: { xs: "minmax(0, 1fr) auto", md: "minmax(0, 5fr) minmax(90px, 2fr) minmax(0, 6fr)" } }}>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{d.reading ? readingName(d.reading) : "—"}</Typography>
          <Typography variant="body2" fontWeight="fontWeightBold" noWrap sx={{ fontVariantNumeric: "tabular-nums" }}>{readingValue(d.reading)}</Typography>
          <Typography variant="body2" sx={{ gridColumn: { xs: "1 / -1", md: "auto" }, color: d.why ? "warning.main" : "text.secondary" }}>
            {[devices.length > 1 ? roleWord(i === 0) : null, d.why ?? (i > 0 && d.id === source.inUse ? "In use now" : null)].filter(Boolean).join(" · ")}
          </Typography>
        </Box>
      ))}
      {source.kind === "solar" || source.kind === "battery" || !data.costs ? null : (
        <Typography variant="body2" color="text.secondary">
          {[perUnit, standing].filter(Boolean).join(" · ") || "No price"}
        </Typography>
      )}
    </Box>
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

function MeterWindow({ source, data, currency, onClose, onSaved }: { source: EnergySource | null; data: EnergySettings; currency: Currency; onClose: () => void; onSaved: () => Promise<void> }) {
  const used = new Set(data.sources.filter((s) => s.id !== source?.id).flatMap((s) => [s.itemId, s.secondItemId ?? "", s.sentItemId ?? ""]));
  /** Adding: the source of this kind that is there already, so the new device joins it. */
  const joins = (k: EnergyKind) => (source || k === "other" ? undefined : data.sources.find((s) => s.kind === k));
  /** The readings that can measure it: a second device counts in the same unit as the first. */
  const choicesFor = (k: EnergyKind) => {
    const there = joins(k);
    const first = there && data.readings.find((r) => r.id === there.itemId);
    return data.readings.filter((r) => measuresEnergy(k, r.unit) && !used.has(r.id) && (!there || (energyUnitFor(r.unit) === there.unit && r.device !== first?.device)));
  };
  /** Why no device can be added to it; null when one can. */
  const full = (k: EnergyKind) => {
    const there = joins(k);
    return !there ? null : there.secondItemId ? "2 devices" : k === "battery" ? "Already there" : null;
  };
  // The first that something here can measure (Rey 17/12: a second meter for electricity is added here too).
  const [kind, setKind] = useState<EnergyKind>(source?.kind ?? ADD_KINDS.find((k) => k !== "other" && !full(k) && choicesFor(k).length) ?? ADD_KINDS.find((k) => k === "other" || !joins(k))!);
  const joined = joins(kind);
  const [name, setName] = useState(source?.name ?? "");
  const [itemId, setItemId] = useState(source?.itemId ?? "");
  const [sentItemId, setSentItemId] = useState(source?.sentItemId ?? "");
  const [secondItemId, setSecondItemId] = useState(source?.secondItemId ?? "");
  /** Joining a source: the new device is the one in use. */
  const [newInUse, setNewInUse] = useState(false);
  const [chargeItemId, setChargeItemId] = useState(source?.chargeItemId ?? "");
  const [fills, setFills] = useState(source?.fillsAboveZero ?? true);
  const [inKwh, setInKwh] = useState(source ? source.kwhPerM3 !== null : true);
  const [perM3, setPerM3] = useState(numberText(source?.kwhPerM3 ?? GAS_KWH_PER_M3));
  const nextKey = useRef(1);
  /** The two keep their places in the list when the other one is chosen. */
  const firstOrder = [source?.itemId ?? "", source?.secondItemId ?? ""];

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

  const choices = choicesFor(kind);
  const wrong = (text: string) => Boolean(text.trim()) && typedNumber(text) === null;
  /** A new price, or a standing charge, without its price would count as free. */
  const missing = (r: PriceRow) => !r.price.trim() && (rows.length > 1 || Boolean(r.standing.trim()));
  const ready = Boolean(itemId) && (kind !== "other" || Boolean(name.trim())) && !(gasInM3 && inKwh && !typedNumber(perM3)) && !rows.some((r) => wrong(r.price) || missing(r) || wrong(r.standing) || !/^\d{4}-\d{2}-\d{2}$/.test(r.from));

  async function save() {
    if (joined) {
      // Everything else about it stays as it is.
      const [first, second] = newInUse ? [itemId, joined.itemId] : [joined.itemId, itemId];
      await api.energySourceChange(joined.id, { kind, name: joined.name, itemId: first, secondItemId: second, sentItemId: joined.sentItemId, chargeItemId: joined.chargeItemId, fillsAboveZero: joined.fillsAboveZero, kwhPerM3: joined.kwhPerM3, prices: joined.prices });
      await onSaved();
      return;
    }
    const prices = rows.flatMap((r): EnergyPrice[] => {
      const price = typedNumber(r.price);
      const standing = typedNumber(r.standing);
      if (price === null) return [];
      const money = (n: number | null, times: number) => Number(((n ?? 0) / times).toFixed(8));
      return [{ from: r.from, unitPrice: money(price, unitTimes), standing: money(standing, standingTimes(r.every)), every: r.every }];
    });
    const body: EnergySourceBody = { kind, name: name.trim(), itemId, sentItemId: sentItemId || null, secondItemId: secondItemId || null, chargeItemId: chargeItemId || null, fillsAboveZero: fills, kwhPerM3: inKwh ? typedNumber(perM3) || GAS_KWH_PER_M3 : null, prices: kind === "solar" || kind === "battery" ? [] : prices };
    if (source) await api.energySourceChange(source.id, body);
    else await api.energySourceAdd(body);
    await onSaved();
  }

  const change = (key: number, patch: Partial<PriceRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  function newPrice() {
    const today = new Date();
    const taken = new Set(rows.map((r) => r.from));
    let from = dayText(today);
    for (let i = 1; taken.has(from); i++) from = dayText(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i));
    const last = rows[0];
    setRows([{ key: nextKey.current++, price: "", standing: last?.standing ?? "", every: last?.every ?? "day", from }, ...rows]);
  }

  const field = { size: "small", fullWidth: true } as const;
  const half = { display: "grid", gap: 2, gridTemplateColumns: { xs: "minmax(0, 1fr)", md: "repeat(2, minmax(0, 1fr))" } } as const;

  return (
    <EditWindow title={source ? source.name : "Add meter"} saveLabel={source ? "Save" : "Add meter"} ready={ready} wide onClose={onClose} save={save}>
      {source ? null : (
        <FormControl {...field}>
          <InputLabel id="energy-kind">What it measures</InputLabel>
          <Select
            labelId="energy-kind"
            label="What it measures"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as EnergyKind);
              setItemId("");
              setSentItemId("");
              setSecondItemId("");
              setNewInUse(false);
              setChargeItemId("");
            }}
          >
            {ADD_KINDS.map((k) => (
              <MenuItem key={k} value={k} disabled={Boolean(full(k))}>
                {ENERGY_KIND_WORDS[k]}
                {full(k) ? ` (${full(k)})` : ""}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      )}
      <Box sx={half}>
        {kind === "other" ? <TextField {...field} label="Name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} /> : null}
        {source && secondItemId ? null : (
        <Box>
          <ReadingSelect
            label={kind === "battery" ? "Power" : joined ? "Device to add" : "Device"}
            value={itemId}
            readings={choices}
            gone={source?.why === "Removed"}
            onChange={setItemId}
          />
          {!choices.length && !itemId ? (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
              {joined ? "No other device measures this yet." : "No device measures this yet."}
            </Typography>
          ) : source?.why ? (
            <Typography variant="caption" color="warning.main" component="div" sx={{ mt: 0.5 }}>
              {source.why}
            </Typography>
          ) : null}
        </Box>
        )}
        {kind === "solar" && !joined ? (
          <ReadingSelect
            label="Sent to the grid"
            value={sentItemId}
            readings={data.readings.filter((r) => measuresEnergy("electricity", r.unit) && r.id !== itemId && !used.has(r.id))}
            none="Not measured"
            onChange={setSentItemId}
          />
        ) : null}
        {kind === "battery" && !joined ? (
          <>
            <ReadingSelect label="How full it is" value={chargeItemId} readings={data.readings.filter((r) => r.unit?.trim() === "%")} none="Not measured" onChange={setChargeItemId} />
            <FormControl {...field}>
              <InputLabel id="battery-way">Power above 0 W</InputLabel>
              <Select labelId="battery-way" label="Power above 0 W" value={fills ? "fills" : "empties"} onChange={(e) => setFills(e.target.value === "fills")}>
                <MenuItem value="fills">Filling the battery</MenuItem>
                <MenuItem value="empties">Emptying the battery</MenuItem>
              </Select>
            </FormControl>
          </>
        ) : null}
        {gasInM3 && !joined ? (
          <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
            <FormControl {...field}>
              <InputLabel id={`show-${source?.id ?? "new"}`}>Shown in</InputLabel>
              <Select
                labelId={`show-${source?.id ?? "new"}`}
                label="Shown in"
                value={inKwh ? "kWh" : "m³"}
                onChange={(e) => setInKwh(e.target.value === "kWh")}
              >
                <MenuItem value="kWh">kWh</MenuItem>
                <MenuItem value="m³">m³</MenuItem>
              </Select>
            </FormControl>
            {inKwh ? <TextField {...field} label="1 m³ is" value={perM3} onChange={(e) => setPerM3(e.target.value)} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">kWh</InputAdornment> } }} /> : null}
          </Box>
        ) : null}
      </Box>
      {source && secondItemId ? (
        <MainMeter
          devices={[itemId, secondItemId].sort((a, b) => firstOrder.indexOf(a) - firstOrder.indexOf(b)).map((id) => ({ id, reading: data.readings.find((r) => r.id === id) }))}
          value={itemId}
          onChange={(id) => {
            setSecondItemId(id === itemId ? secondItemId : itemId);
            setItemId(id);
          }}
          onRemove={(id) => {
            if (id === itemId) setItemId(secondItemId);
            setSecondItemId("");
          }}
        />
      ) : null}
      {joined && itemId ? (
        <MainMeter devices={[joined.itemId, itemId].map((id) => ({ id, reading: data.readings.find((r) => r.id === id) }))} value={newInUse ? itemId : joined.itemId} onChange={(id) => setNewInUse(id === itemId)} />
      ) : null}

      {kind === "solar" || kind === "battery" || !data.costs || joined
        ? null
        : rows.map((r) => (
            <Box
              key={r.key}
              sx={{ display: "grid", gap: 2, alignItems: "center", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))", md: `repeat(4, minmax(0, 1fr))${rows.length > 1 ? " auto" : ""}` } }}
            >
              <TextField {...field} label="Price" required={missing(r)} value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} error={Boolean(r.price.trim()) && typedNumber(r.price) === null} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">{`${minor ?? currency.symbol} per ${unit}`}</InputAdornment> } }} />
              <TextField {...field} label="Standing charge" value={r.standing} onChange={(e) => change(r.key, { standing: e.target.value })} error={Boolean(r.standing.trim()) && typedNumber(r.standing) === null} slotProps={{ htmlInput: { inputMode: "decimal" }, input: { endAdornment: <InputAdornment position="end">{r.every === "day" && currency.minor ? currency.minor : currency.symbol}</InputAdornment> } }} />
              <FormControl {...field}>
                <InputLabel id={`every-${source?.id ?? "new"}-${r.key}`}>Standing charge paid</InputLabel>
                <Select
                  labelId={`every-${source?.id ?? "new"}-${r.key}`}
                  label="Standing charge paid"
                  value={r.every}
                  onChange={(e) => {
                    const every = e.target.value as StandingEvery;
                    // The amount stays the same money: 52 p becomes £0.52.
                    const n = typedNumber(r.standing);
                    change(r.key, { every, standing: n === null ? r.standing : numberText((n / standingTimes(r.every)) * standingTimes(every)) });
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
              {rows.length > 1 ? (
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                >
                  Remove
                </Button>
              ) : null}
            </Box>
          ))}
      {kind !== "solar" && kind !== "battery" && data.costs && source?.prices.length ? (
        <Box>
          <Button variant="outlined" size="small" onClick={newPrice}>
            New price
          </Button>
        </Box>
      ) : null}
    </EditWindow>
  );
}

/** Two devices measure the same: the main one counts; the other takes over when it stops. */
function MainMeter({ devices, value, onChange, onRemove }: { devices: { id: string; reading: EnergyReading | undefined }[]; value: string; onChange: (id: string) => void; onRemove?: (id: string) => void }) {
  return (
    <FormControl>
      <FormLabel id="main-meter" sx={{ typography: "body2", mb: 1 }}>
        Main meter
      </FormLabel>
      <RadioGroup aria-labelledby="main-meter" value={value} onChange={(_, id) => onChange(id)} sx={[insetSx(), { p: 0, flexWrap: "nowrap" }]}>
        {devices.map(({ id, reading }) => (
          <Box key={id} sx={{ display: "flex", flexWrap: { xs: "wrap", sm: "nowrap" }, justifyContent: "flex-end", alignItems: "center", columnGap: 1.5, rowGap: 0.5, px: 1.5, py: 0.75, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
            <FormControlLabel value={id} control={<Radio size="small" />} label={reading ? readingName(reading) : "Not available"} sx={{ flex: { xs: "1 1 100%", sm: 1 }, minWidth: 0, m: 0, "& .MuiFormControlLabel-label": { overflowWrap: "anywhere" } }} />
            <Box sx={{ flex: { xs: 1, sm: "0 0 auto" }, pl: { xs: 4, sm: 0 }, display: "flex", alignItems: "center", columnGap: 2 }}>
              <Typography variant="body2" color="text.secondary" sx={{ minWidth: { sm: 56 } }}>
                {roleWord(id === value)}
              </Typography>
              <Typography variant="body2" fontWeight="fontWeightBold" noWrap sx={{ minWidth: { sm: 72 }, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                {readingValue(reading)}
              </Typography>
            </Box>
            {onRemove ? (
              <Button variant="outlined" size="small" aria-label={`Remove ${reading?.device ?? "device"}`} onClick={() => onRemove(id)}>
                Remove
              </Button>
            ) : null}
          </Box>
        ))}
      </RadioGroup>
    </FormControl>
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
