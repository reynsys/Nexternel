import { useMemo, useState } from "react";
import { Alert, Box, Button, Checkbox, CircularProgress, FormControl, InputLabel, ListItemButton, MenuItem, Paper, Select, Stack, TextField, Typography } from "@mui/material";
import {
  CALC_MIN_SOURCES,
  CALC_OP_WORDS,
  calcOpsFor,
  calculate,
  calcWhenMissingDefault,
  isMadeFrom,
  unitFamily,
  type CalcOp,
  type CalcWhenMissing,
} from "@nexternel/domain";
import { api, type CalcReading, type DeviceRecord } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { AREA } from "../../../lib/area-labels";
import { capabilityKindLabel } from "../../../lib/capability-kind-labels";
import { calcReadingName, calcValueText, useCalcReadings } from "./use-calc-readings";

/** Readings that go together: one kind, and units of one family (W with kW, % only with %). */
const groupOf = (r: Pick<CalcReading, "kind" | "unit">) => `${r.kind}|${unitFamily(r.unit)}`;

/**
 * Add or change a calculated reading, in one window: its name and area, what to calculate, the readings
 * to use and what to do while one is offline. The result is shown before it is saved.
 * `device`: the one being changed (its kind stays); null: a new one.
 */
export function CalculatedReadingForm(props: {
  areas: { id: string; name: string }[];
  device: DeviceRecord | null;
  onLeave: () => void;
  onSaved: (deviceId: string) => void;
}) {
  const own = props.device?.calculated ?? null;
  const ownItem = props.device?.sensors[0] ?? null;
  const [name, setName] = useState(props.device?.name ?? "");
  const [areaId, setAreaId] = useState(props.device?.roomId ?? "");
  const [group, setGroup] = useState(ownItem ? groupOf({ kind: ownItem.sensorType, unit: ownItem.unit }) : "");
  const [op, setOp] = useState<CalcOp | null>(own?.op ?? null);
  const [whenMissing, setWhenMissing] = useState<CalcWhenMissing | null>(own?.whenMissing ?? null);
  const [ticked, setTicked] = useState<string[]>(own?.op === "difference" ? own.sources.slice(1) : (own?.sources ?? []));
  /** Difference: the reading the others are taken from. */
  const [first, setFirst] = useState(own?.op === "difference" ? (own.sources[0] ?? "") : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = useCalcReadings();

  // Never itself, nor one made from it.
  const usable = useMemo(() => {
    const madeFrom = new Map((all ?? []).map((r) => [r.id, r.madeFrom]));
    const me = ownItem?.capabilityId;
    return (all ?? []).filter((r) => !me || !isMadeFrom(r.id, me, (id) => madeFrom.get(id)));
  }, [all, ownItem?.capabilityId]);

  const groups = useMemo(() => {
    const found = new Map<string, CalcReading[]>();
    for (const r of usable) found.set(groupOf(r), [...(found.get(groupOf(r)) ?? []), r]);
    return [...found].map(([key, list]) => {
      const kind = list[0]!.kind;
      const several = [...found.values()].filter((l) => l[0]!.kind === kind).length > 1;
      return { key, kind, label: `${capabilityKindLabel(kind)}${several && list[0]!.unit ? ` (${list[0]!.unit})` : ""}`, list };
    });
  }, [usable]);
  // One reading alone gives nothing to calculate.
  const offered = groups.filter((g) => g.list.length >= CALC_MIN_SOURCES || g.key === group);
  const chosen = groups.find((g) => g.key === group) ?? (own ? null : (offered[0] ?? null));

  if (!all) {
    return (
      <Stack alignItems="center" sx={{ py: 4 }}>
        <CircularProgress size={28} />
      </Stack>
    );
  }
  if (!chosen) {
    return (
      <Stack gap={2}>
        <Alert severity="info">There are no two readings of the same kind yet.</Alert>
        <ButtonRow justifyContent="flex-end">
          <Button onClick={props.onLeave}>Back</Button>
        </ButtonRow>
      </Stack>
    );
  }

  const list = chosen.list;
  const ops = calcOpsFor(chosen.kind);
  const opNow = op && ops.includes(op) ? op : ops[0]!;
  const missingNow = whenMissing ?? calcWhenMissingDefault(opNow);
  const difference = opNow === "difference";
  const rows = difference ? list.filter((r) => r.id !== first) : list;
  const used = rows.filter((r) => ticked.includes(r.id));
  const start = difference ? list.find((r) => r.id === first) : undefined;
  const sources = difference ? (start ? [start, ...used] : []) : used;
  const unit = ownItem?.unit ?? sources[0]?.unit ?? null;
  const ready = sources.length >= CALC_MIN_SOURCES;
  const result = ready ? calculate(opNow, missingNow, unit, sources).value : null;

  async function save() {
    setSaving(true);
    setError(null);
    const body = { name: name.trim(), roomId: areaId || null, op: opNow, whenMissing: missingNow, sources: sources.map((r) => r.id) };
    try {
      if (props.device) {
        await api.calculatedChange(props.device.id, body);
        props.onSaved(props.device.id);
      } else {
        props.onSaved((await api.calculatedAdd(body)).device.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setSaving(false);
    }
  }

  const pair = { display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr)", sm: "repeat(2, minmax(0, 1fr))" }, gap: 2 } as const;

  return (
    <Stack gap={2} sx={{ pt: 1 }}>
      <Box sx={pair}>
        <TextField id="calc-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} inputProps={{ maxLength: 100 }} fullWidth />
        <FormControl fullWidth>
          <InputLabel id="calc-area">{AREA.singular}</InputLabel>
          <Select labelId="calc-area" label={AREA.singular} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <MenuItem value="">No {AREA.singular.toLowerCase()}</MenuItem>
            {props.areas.map((a) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl fullWidth disabled={Boolean(own)}>
          <InputLabel id="calc-kind">Kind of reading</InputLabel>
          <Select
            labelId="calc-kind"
            label="Kind of reading"
            value={chosen.key}
            onChange={(e) => {
              setGroup(e.target.value);
              setTicked([]);
              setFirst("");
              setOp(null);
              setWhenMissing(null);
            }}
          >
            {offered.map((g) => (
              <MenuItem key={g.key} value={g.key}>
                {g.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <FormControl fullWidth>
          <InputLabel id="calc-op">Calculate</InputLabel>
          <Select
            labelId="calc-op"
            label="Calculate"
            value={opNow}
            onChange={(e) => {
              setOp(e.target.value as CalcOp);
              setWhenMissing(null);
            }}
          >
            {ops.map((o) => (
              <MenuItem key={o} value={o}>
                {CALC_OP_WORDS[o]}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>

      {difference ? (
        <FormControl fullWidth>
          <InputLabel id="calc-first">Start with</InputLabel>
          <Select labelId="calc-first" label="Start with" value={start ? first : ""} onChange={(e) => setFirst(e.target.value)}>
            {list.map((r) => (
              <MenuItem key={r.id} value={r.id}>
                {calcReadingName(r, list)} · {r.value === null ? r.short : calcValueText(r.value, r.unit, r.kind)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      ) : null}

      <Stack gap={0.75}>
        <Typography variant="subtitle2">
          {difference ? "Take away" : "Readings"} ({used.length} chosen)
        </Typography>
        <Paper variant="inset" sx={{ borderRadius: 1.5, maxHeight: 320, overflow: "auto", "& > * + *": { borderTop: 1, borderColor: "divider" } }}>
          {rows.map((r) => {
            const on = ticked.includes(r.id);
            return (
              <ListItemButton
                key={r.id}
                role="checkbox"
                aria-checked={on}
                onClick={() => setTicked((t) => (on ? t.filter((id) => id !== r.id) : [...t, r.id]))}
                sx={{ gap: 1, py: 0.25, px: 1 }}
              >
                <Checkbox checked={on} size="small" tabIndex={-1} disableRipple slotProps={{ input: { "aria-hidden": true } }} />
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                  {calcReadingName(r, list)}
                  {r.areaName ? (
                    <Box component="span" sx={{ color: "text.secondary" }}>
                      {" · "}
                      {r.areaName}
                    </Box>
                  ) : null}
                </Typography>
                <Typography variant="body2" color={r.value === null ? "warning.main" : "text.secondary"} sx={{ flexShrink: 0, pr: 1, fontVariantNumeric: "tabular-nums" }}>
                  {r.value === null ? r.short : calcValueText(r.value, r.unit, r.kind)}
                </Typography>
              </ListItemButton>
            );
          })}
        </Paper>
      </Stack>

      <FormControl fullWidth>
        <InputLabel id="calc-missing">When one is offline</InputLabel>
        <Select labelId="calc-missing" label="When one is offline" value={missingNow} onChange={(e) => setWhenMissing(e.target.value as CalcWhenMissing)}>
          <MenuItem value="others">Use the others</MenuItem>
          <MenuItem value="none">Show no value</MenuItem>
        </Select>
      </FormControl>

      <Paper variant="inset" sx={{ borderRadius: 1.5, px: 2, py: 1.25, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2 }}>
        <Typography>Result now</Typography>
        <Typography variant="h6" data-testid="calc-result">
          {ready && result === null ? "No value" : calcValueText(result, unit, chosen.kind)}
        </Typography>
      </Paper>

      {error ? <Alert severity="error">{error}</Alert> : null}
      <ButtonRow justifyContent="space-between">
        <Button onClick={props.onLeave} disabled={saving}>
          {own ? "Cancel" : "Back"}
        </Button>
        <Button variant="contained" onClick={() => void save()} disabled={saving || !name.trim() || !ready}>
          {own ? "Save" : "Add"}
        </Button>
      </ButtonRow>
    </Stack>
  );
}
