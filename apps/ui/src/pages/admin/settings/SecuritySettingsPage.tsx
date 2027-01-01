/**
 * Settings → Security: the sensors and when each counts, what happens at an alarm, the times and the codes.
 * Each card is changed in a window with Cancel and Save; nothing can be changed while it is armed.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControl,
  InputAdornment,
  InputLabel,
  ListItemText,
  MenuItem,
  OutlinedInput,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import SearchIcon from "@mui/icons-material/Search";
import { SECURITY_CODE, SECURITY_LIMITS, type SecurityConfig, type SecurityNow, type SecuritySensor } from "@nexternel/domain";
import { api, type SecurityChoice, type SecuritySettings } from "../../../api";
import { ActivityList } from "../../../components/ActivityList";
import { useConfirm } from "../../../components/confirm";
import { EditWindow, errorText } from "../../../components/EditWindow";
import { useLiveChanges } from "../../../lib/live-changes";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { insetSx } from "../../../skins/surfaceStyles";
import { useContentSurfaceSx } from "../../../skins/useSurfaceStyles";

type Open = "sensors" | "alarm" | "times" | "codes";
/** With more than this, a search is there. */
const SEARCH_FROM = 10;
const COLUMNS = [
  { key: "home", label: "Home" },
  { key: "away", label: "Away" },
  { key: "wait", label: "Time to come in" },
] as const;

const names = (list: { id: string; name: string }[], ids: readonly string[]) => ids.flatMap((id) => list.find((x) => x.id === id)?.name ?? []).join(", ");

export function SecuritySettingsPage() {
  const { isAdmin, permissions } = useShellAuth();
  const may = (key: "editDevices" | "controlRelays" | "manageUsers") => hasPermission(permissions, key, Boolean(isAdmin));
  const [data, setData] = useState<SecuritySettings | null>(null);
  const [now, setNow] = useState<SecurityNow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);

  const load = useCallback(async () => {
    try {
      const [settings, state] = await Promise.all([api.securitySettings(), api.security()]);
      setData(settings);
      setNow(state);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useLiveChanges(["security", "devices", "capabilities", "users"], load);

  if (!data) return error ? <Alert severity="error">{error}</Alert> : null;
  const { config } = data;
  const you = data.accounts.find((a) => a.you);
  // A screen on the wall that asks for a code is not where this is changed.
  const mayChange = !data.armed && !you?.asks;
  const canEdit = may("editDevices") && may("controlRelays") && mayChange;
  const canCode = may("controlRelays") && mayChange;
  const edit = (what: Open, label: string, can = canEdit) => (can ? <Button variant="outlined" size="small" onClick={() => setOpen(what)}>{label}</Button> : null);
  const done = async () => {
    await load();
    setOpen(null);
  };
  const save = async (change: Partial<SecurityConfig>) => {
    await api.securityChange(change);
    await done();
  };
  const windowFor = { data, onClose: () => setOpen(null), onSave: save };
  const sirenName = config.siren ? names(data.sirens, [config.siren]) : "";

  return (
    <Stack spacing={2}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {data.armed ? <Alert severity="info">Disarm to change Security</Alert> : null}
      <Box sx={{ display: "grid", gap: 2, alignItems: "start", gridTemplateColumns: { xs: "minmax(0, 1fr)", lg: "minmax(0, 1.32fr) minmax(0, 1fr)" } }}>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          <Part title="Sensors" action={edit("sensors", data.config.sensors.length ? "Edit sensors" : "Choose sensors")}>
            {config.sensors.length ? <SensorTable data={data} now={now} /> : <Typography variant="body2" color="text.secondary">No sensors yet</Typography>}
          </Part>
          <Part title="Activity">
            <Box sx={{ maxHeight: 420, overflowY: "auto" }}>
              <ActivityList kind="security" showFilters={false} pageSize={30} />
            </Box>
          </Part>
        </Stack>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          <Part title="When the alarm goes off" action={edit("alarm", "Edit alarm")}>
            <Line label="Siren" value={sirenName || "None"} />
            {sirenName ? <Line label="Siren stays on" value={`${config.sirenMin} min`} /> : null}
            <Line label="Message to" value={names(data.people, config.to) || "Everyone"} />
            <Line label="Camera picture" value={(config.camera && names(data.cameras, [config.camera])) || "None"} />
            <Line label="Lights" value={names(data.lights, config.lights) || "None"} />
          </Part>
          <Part title="Times" action={edit("times", "Edit times")}>
            <Line label="Time to leave" value={`${config.leaveSec} s`} />
            <Line label="Time to come in" value={`${config.enterSec} s`} />
          </Part>
          <Part title="Codes" action={edit("codes", "Edit codes", canCode)}>
            {data.accounts.filter((a) => !a.asks).map((a) => <Line key={a.id} label={a.name} value={a.code ? "Set" : "Not set"} />)}
            <Line label="Ask for a code on" value={data.accounts.filter((a) => a.asks).map((a) => a.name).join(", ") || "None"} />
          </Part>
        </Stack>
      </Box>
      {open === "sensors" ? <SensorsWindow {...windowFor} /> : null}
      {open === "alarm" ? <AlarmWindow {...windowFor} /> : null}
      {open === "times" ? <TimesWindow {...windowFor} /> : null}
      {open === "codes" ? <CodesWindow data={data} everyone={may("manageUsers")} canAsk={canEdit} onClose={() => setOpen(null)} onDone={done} onChanged={load} /> : null}
    </Stack>
  );
}

function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const surfaceSx = useContentSurfaceSx();
  return (
    <Card sx={surfaceSx}>
      <CardContent>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, minHeight: 34, mb: 1 }}>
          <Typography variant="h6">{title}</Typography>
          {action}
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 1, borderTop: 1, borderColor: "divider" }}>
      <Typography variant="body2" color="text.secondary" sx={{ flexShrink: 0, maxWidth: "55%" }}>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight="fontWeightBold" sx={{ minWidth: 0, textAlign: "right", overflowWrap: "anywhere" }}>
        {value}
      </Typography>
    </Box>
  );
}

const Yes = ({ on, label }: { on: boolean; label: string }) => (on ? <CheckRoundedIcon color="primary" fontSize="small" titleAccess={label} sx={{ display: "block" }} /> : null);

/** What was chosen; on a phone each sensor is two lines. */
function SensorTable({ data, now }: { data: SecuritySettings; now: SecurityNow | null }) {
  const rows = data.config.sensors.map((s) => ({ ...s, item: data.sensors.find((x) => x.id === s.itemId), state: now?.sensors.find((x) => x.id === s.itemId) }));
  const nowText = (r: (typeof rows)[number]) => (
    <Typography variant="body2" component="span" color={r.state?.active === null ? "warning.main" : undefined} fontWeight={r.state?.active === null ? "fontWeightBold" : undefined}>
      {r.state?.text ?? ""}
    </Typography>
  );
  return (
    <Box sx={{ maxHeight: 480, overflowY: "auto" }}>
      <Table size="small" stickyHeader sx={{ display: { xs: "none", sm: "table" }, "& th, & td": { px: 1 }, "& th": { bgcolor: "background.paper" } }}>
        <TableHead>
          <TableRow>
            <TableCell>Sensor</TableCell>
            <TableCell>Area</TableCell>
            {COLUMNS.map((c) => <TableCell key={c.key}>{c.label}</TableCell>)}
            <TableCell>Now</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.itemId}>
              <TableCell sx={{ fontWeight: "fontWeightBold" }}>{r.item?.name}</TableCell>
              <TableCell>{r.item?.area ?? "—"}</TableCell>
              {COLUMNS.map((c) => <TableCell key={c.key}><Yes on={r[c.key]} label={c.label} /></TableCell>)}
              <TableCell sx={{ whiteSpace: "nowrap" }}>{nowText(r)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Box sx={{ display: { xs: "block", sm: "none" } }}>
        {rows.map((r) => (
          <Box key={r.itemId} sx={{ py: 1, borderTop: 1, borderColor: "divider" }}>
            <Box sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
              <Typography variant="body2" fontWeight="fontWeightBold">{r.item?.name}</Typography>
              {nowText(r)}
            </Box>
            <Typography variant="body2" color="text.secondary">
              {COLUMNS.filter((c) => r[c.key]).map((c) => c.label).join(" · ")}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

type WindowProps = { data: SecuritySettings; onClose: () => void; onSave: (change: Partial<SecurityConfig>) => Promise<void> };

const matches = (query: string, c: SecurityChoice) => {
  const text = `${c.name} ${c.area ?? ""} ${c.device}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
};

/** Its area, and its device when the name does not say it. */
const whereText = (c: SecurityChoice) => [c.area, c.name.includes(c.device) ? null : c.device].filter(Boolean).join(" · ");

function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <TextField
      size="small"
      fullWidth
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      slotProps={{ htmlInput: { "aria-label": label }, input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
    />
  );
}

function SensorsWindow({ data, onClose, onSave }: WindowProps) {
  const [chosen, setChosen] = useState(() => new Map(data.config.sensors.map((s) => [s.itemId, s])));
  const [query, setQuery] = useState("");
  const shown = useMemo(() => data.sensors.filter((c) => matches(query, c)), [data.sensors, query]);
  const set = (id: string, key: "home" | "away" | "wait", on: boolean) =>
    setChosen((was) => {
      const next = new Map(was);
      const s: SecuritySensor = { itemId: id, home: false, away: false, wait: false, ...was.get(id), [key]: on };
      // Ticked first as the way in: it has to count somewhere.
      if (key === "wait" && on && !s.home && !s.away) s.away = true;
      if (!s.home && !s.away) next.delete(id);
      else next.set(id, s);
      return next;
    });
  return (
    <EditWindow title="Edit sensors" wide onClose={onClose} save={() => onSave({ sensors: data.sensors.flatMap((c) => chosen.get(c.id) ?? []) })}>
      {data.sensors.length > SEARCH_FROM ? <SearchBox value={query} onChange={setQuery} label="Search sensors" /> : null}
      {data.sensors.length ? (
        <Box sx={[insetSx(), { p: 0, maxHeight: 420, overflowY: "auto" }]}>
          {shown.map((c) => (
            <Box key={c.id} sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, px: 2, py: 0.75, borderBottom: 1, borderColor: "divider", "&:last-of-type": { borderBottom: 0 } }}>
              <Box sx={{ flex: "1 1 200px", minWidth: 0 }}>
                <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{c.name}</Typography>
                <Typography variant="caption" color="text.secondary">{whereText(c)}</Typography>
              </Box>
              <Box sx={{ display: "flex", flexShrink: 0 }}>
                {COLUMNS.map((col) => (
                  <Box component="label" key={col.key} sx={{ display: "flex", alignItems: "center", cursor: "pointer", pr: 1 }}>
                    <Checkbox size="small" sx={{ p: 0.75 }} checked={chosen.get(c.id)?.[col.key] ?? false} onChange={(e) => set(c.id, col.key, e.target.checked)} slotProps={{ input: { "aria-label": `${c.name}: ${col.label}` } }} />
                    <Typography variant="body2">{col.label}</Typography>
                  </Box>
                ))}
              </Box>
            </Box>
          ))}
          {shown.length ? null : <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>Nothing matches your search.</Typography>}
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary">No door, motion or presence sensor in Nexternel yet</Typography>
      )}
    </EditWindow>
  );
}

/** One or several of a list. `none`: what is shown when nothing is chosen. */
function Many({ label, none, list, value, onChange }: { label: string; none: string; list: { id: string; name: string; note?: string | null }[]; value: string[]; onChange: (ids: string[]) => void }) {
  const id = `security-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <FormControl size="small" fullWidth>
      <InputLabel id={id} shrink>{label}</InputLabel>
      <Select
        multiple
        displayEmpty
        labelId={id}
        value={value}
        input={<OutlinedInput label={label} notched />}
        onChange={(e) => onChange(typeof e.target.value === "string" ? e.target.value.split(",") : e.target.value)}
        renderValue={(ids) => names(list, ids) || none}
        MenuProps={{ PaperProps: { sx: { maxHeight: 360 } } }}
      >
        {list.length ? null : <MenuItem disabled value="">None in Nexternel</MenuItem>}
        {list.map((x) => (
          <MenuItem key={x.id} value={x.id} dense>
            <Checkbox size="small" checked={value.includes(x.id)} tabIndex={-1} />
            <ListItemText primary={x.name} secondary={x.note} />
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}
function One({ label, list, value, onChange }: { label: string; list: { id: string; name: string; note?: string | null }[]; value: string | null; onChange: (id: string | null) => void }) {
  const id = `security-${label.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <FormControl size="small" fullWidth>
      <InputLabel id={id} shrink>{label}</InputLabel>
      <Select displayEmpty labelId={id} value={value ?? ""} input={<OutlinedInput label={label} notched />} onChange={(e) => onChange(e.target.value || null)} renderValue={(v) => (v && names(list, [v])) || "None"} MenuProps={{ PaperProps: { sx: { maxHeight: 360 } } }}>
        <MenuItem value="">None</MenuItem>
        {list.map((x) => (
          <MenuItem key={x.id} value={x.id}>
            <ListItemText primary={x.name} secondary={x.note} />
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

const whole = (text: string, least: number, most: number): number | null => {
  const n = Number(text.trim());
  return /^\d+$/.test(text.trim()) && n >= least && n <= most ? n : null;
};

function AlarmWindow({ data, onClose, onSave }: WindowProps) {
  const c = data.config;
  const [siren, setSiren] = useState(c.siren);
  const [minutes, setMinutes] = useState(String(c.sirenMin));
  const [to, setTo] = useState(c.to);
  const [camera, setCamera] = useState(c.camera);
  const [lights, setLights] = useState(c.lights);
  const sirenMin = whole(minutes, 1, SECURITY_LIMITS.sirenMin);
  const withArea = (list: SecurityChoice[]) => list.map((x) => ({ id: x.id, name: x.name, note: whereText(x) }));
  return (
    <EditWindow title="Edit alarm" ready={!siren || sirenMin !== null} onClose={onClose} save={() => onSave({ siren, ...(sirenMin !== null ? { sirenMin } : {}), to, camera, lights })}>
      <One label="Siren" list={withArea(data.sirens)} value={siren} onChange={setSiren} />
      {siren ? <TextField size="small" label="Siren stays on (min)" value={minutes} onChange={(e) => setMinutes(e.target.value)} error={sirenMin === null} helperText={`1 to ${SECURITY_LIMITS.sirenMin}`} slotProps={{ htmlInput: { inputMode: "numeric" } }} /> : null}
      <Many label="Message to" none="Everyone" list={data.people.map((p) => ({ id: p.id, name: p.name, note: p.phones ? null : "No phone yet" }))} value={to} onChange={setTo} />
      <One label="Camera picture" list={data.cameras} value={camera} onChange={setCamera} />
      <Many label="Lights" none="None" list={withArea(data.lights)} value={lights} onChange={setLights} />
    </EditWindow>
  );
}

function TimesWindow({ data, onClose, onSave }: WindowProps) {
  const [leave, setLeave] = useState(String(data.config.leaveSec));
  const [enter, setEnter] = useState(String(data.config.enterSec));
  const leaveSec = whole(leave, 0, SECURITY_LIMITS.sec);
  const enterSec = whole(enter, 0, SECURITY_LIMITS.sec);
  const box = (label: string, value: string, set: (v: string) => void, ok: boolean) => (
    <TextField size="small" label={`${label} (s)`} value={value} onChange={(e) => set(e.target.value)} error={!ok} helperText={`0 to ${SECURITY_LIMITS.sec}`} slotProps={{ htmlInput: { inputMode: "numeric" } }} />
  );
  return (
    <EditWindow title="Edit times" ready={leaveSec !== null && enterSec !== null} onClose={onClose} save={() => onSave({ leaveSec: leaveSec!, enterSec: enterSec! })}>
      {box("Time to leave", leave, setLeave, leaveSec !== null)}
      {box("Time to come in", enter, setEnter, enterSec !== null)}
    </EditWindow>
  );
}

/** Your own code; who manages users, everyone's. And the accounts that ask for one. */
function CodesWindow({ data, everyone, canAsk, onClose, onDone, onChanged }: { data: SecuritySettings; everyone: boolean; canAsk: boolean; onClose: () => void; onDone: () => Promise<void>; onChanged: () => Promise<void> }) {
  const { confirm } = useConfirm();
  const was = data.accounts.filter((a) => a.asks).map((a) => a.id);
  const [askOn, setAskOn] = useState(was);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const people = data.accounts.filter((a) => !askOn.includes(a.id) && (a.you || everyone));
  const codes = people.flatMap((a) => (typed[a.id] ? [[a.id, typed[a.id]!] as const] : []));
  const ready = codes.every(([, code]) => SECURITY_CODE.test(code));
  const askChanged = askOn.length !== was.length || askOn.some((id) => !was.includes(id));

  async function save() {
    for (const [id, code] of codes) {
      await api.securityCode(id, code);
      // Saved: not sent again when a later one fails.
      setTyped((t) => ({ ...t, [id]: "" }));
    }
    if (askChanged) await api.securityChange({ askOn });
    await onDone();
  }
  async function remove(id: string, name: string) {
    if (!(await confirm({ title: `Remove the code of ${name}?`, confirmLabel: "Remove" }))) return;
    setFailed(null);
    try {
      await api.securityCode(id, null);
      await onChanged();
    } catch (err) {
      setFailed(errorText(err));
    }
  }
  return (
    <EditWindow title="Edit codes" ready={ready} onClose={onClose} save={save}>
      {failed ? <Alert severity="error">{failed}</Alert> : null}
      {people.map((a) => (
        <Box key={a.id} sx={{ display: "flex", alignItems: "flex-start", gap: 1.5 }}>
          <TextField
            size="small"
            fullWidth
            type="password"
            label={a.name}
            placeholder={a.code ? "Set" : "Not set"}
            value={typed[a.id] ?? ""}
            onChange={(e) => setTyped({ ...typed, [a.id]: e.target.value.replace(/\D/g, "").slice(0, 8) })}
            error={Boolean(typed[a.id]) && !SECURITY_CODE.test(typed[a.id]!)}
            helperText="4 to 8 digits"
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: "numeric", autoComplete: "new-password", "aria-label": `Code of ${a.name}` } }}
          />
          {a.code ? (
            <Button variant="outlined" aria-label={`Remove the code of ${a.name}`} onClick={() => void remove(a.id, a.name)}>
              Remove
            </Button>
          ) : null}
        </Box>
      ))}
      {canAsk ? <Many label="Ask for a code on" none="None" list={data.accounts.filter((a) => !a.you).map((a) => ({ id: a.id, name: a.name, note: a.wall ? "Wall screen" : null }))} value={askOn} onChange={setAskOn} /> : null}
    </EditWindow>
  );
}
