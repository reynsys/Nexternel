import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { api, type MqttDeviceAdd, type MqttDeviceLogin, type MqttHeard, type MqttHeardMessage } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { AREA } from "../../../lib/area-labels";
import { CODE_TEXT } from "../../../lib/appearance/type";
import { capabilityKindLabel } from "../../../lib/capability-kind-labels";
import { copyTextToClipboard } from "../../../lib/copyText";
import { insetSx } from "../../../skins/surfaceStyles";
import {
  guessKind,
  guessName,
  guessOnOff,
  guessPresence,
  guessSendTo,
  ITEM_KINDS,
  ON_OFF,
  startsTicked,
  UNIT_OF,
  type ItemKind,
} from "./mqtt-guess";

/**
 * Devices → Add device → MQTT device: any device that speaks MQTT, added by its owner in three steps.
 * 1 Connect it: name, area, and its own login to type on the device's own page.
 * 2 Its messages: what Nexternel hears that no device owns yet; the owner ticks the device's own.
 * 3 What each one is: every value in those messages, with a kind, name and unit (a switch also gets
 *   where to send and its on / off words). It then becomes an ordinary device with ordinary items.
 */
export function MqttDeviceWizard(props: {
  areas: { id: string; name: string }[];
  onLeave: () => void;
  onFinished: (deviceId: string) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState("");
  const [login, setLogin] = useState<MqttDeviceLogin | null>(null);
  const [heard, setHeard] = useState<MqttHeard | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<Row[]>([]);
  const [presence, setPresence] = useState<Presence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // A login made here but not used for a device (the window closed or went back) stops working.
  const unusedLogin = useRef<string | null>(null);
  useEffect(() => {
    unusedLogin.current = login?.username ?? null;
  }, [login]);
  useEffect(
    () => () => {
      if (unusedLogin.current) void api.mqttDeviceForgetLogin(unusedLogin.current).catch(() => undefined);
    },
    []
  );

  // Listening runs from the moment a login is made (to show it connected) or step 2 is reached.
  const listening = login !== null || step > 1;
  useEffect(() => {
    if (!listening) return;
    let stopped = false;
    const look = () =>
      api
        .mqttDeviceListen()
        .then((h) => {
          if (!stopped) setHeard(h);
        })
        .catch(() => undefined);
    void look();
    const timer = window.setInterval(look, 2000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [listening]);

  const byTopic = useMemo(() => new Map((heard?.messages ?? []).map((m) => [m.topic, m])), [heard]);

  async function makeLogin() {
    setBusy(true);
    setError(null);
    try {
      setLogin(await api.mqttDeviceLogin(name.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make the login");
    } finally {
      setBusy(false);
    }
  }

  /** Step 3's rows from the ticked messages: an online / offline message, or one row per value. */
  function toStep3() {
    const next: Row[] = [];
    let pres: Presence | null = null;
    for (const topic of picked) {
      const m = byTopic.get(topic);
      if (!m) continue;
      const p = guessPresence(topic, m.payload);
      if (p && !pres) {
        pres = { topic, ...p };
        continue;
      }
      const switches = m.parts.filter((part) => guessKind(part.path, topic, part.value) === "switch").length;
      for (const part of m.parts) {
        const kind = guessKind(part.path, topic, part.value);
        const k: ItemKind = kind ?? "number";
        const words = ON_OFF.has(k) ? guessOnOff(part.value) : { on: "", off: "" };
        const existing = rows.find((r) => r.topic === topic && r.path.join("\0") === part.path.join("\0"));
        next.push(
          existing ?? {
            topic,
            path: part.path,
            ticked: startsTicked(kind),
            kind: k,
            // One switch on the device: it is called by the device's name.
            name: k === "switch" && switches === 1 ? name.trim() : guessName(part.path, topic),
            unit: UNIT_OF[k] ?? "",
            sendTo: guessSendTo(topic, part.path),
            on: words.on,
            off: words.off,
          }
        );
      }
    }
    setRows(next);
    setPresence(pres);
    setStep(3);
  }

  async function add() {
    const chosen = rows.filter((r) => r.ticked);
    const body: MqttDeviceAdd = {
      name: name.trim(),
      roomId: areaId || null,
      login: login?.username ?? null,
      presence: presence ? { topic: presence.topic, path: presence.path, online: presence.online, offline: presence.offline } : null,
      items: chosen.map((r) => ({
        kind: r.kind,
        name: r.name.trim(),
        unit: ON_OFF.has(r.kind) ? null : r.unit.trim() || null,
        stateTopic: r.topic,
        commandTopic: r.kind === "switch" ? r.sendTo.trim() : null,
        path: r.path,
        ...(ON_OFF.has(r.kind) ? { on: r.on.trim(), off: r.off.trim() } : {}),
      })),
    };
    setBusy(true);
    setError(null);
    try {
      const res = await api.mqttDeviceAdd(body);
      unusedLogin.current = null;
      props.onFinished(res.device.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the device");
      setBusy(false);
    }
  }

  const stepTitle = step === 1 ? "Connect it" : step === 2 ? "Its messages" : "What each one is";
  const chosenCount = rows.filter((r) => r.ticked).length;
  const missing = rows.some(
    (r) => r.ticked && (!r.name.trim() || (r.kind === "switch" && (!r.sendTo.trim() || !r.on.trim() || !r.off.trim() || r.sendTo.trim() === r.topic)))
  );

  return (
    <Stack gap={2}>
      <Typography variant="body2" color="text.secondary">
        Step {step} of 3 · {stepTitle}
      </Typography>

      {step === 1 ? (
        <>
          <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
            <TextField
              id="mqtt-device-name"
              label="Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              inputProps={{ maxLength: 100 }}
              fullWidth
            />
            <FormControl fullWidth>
              <InputLabel id="mqtt-device-area">{AREA.singular}</InputLabel>
              <Select labelId="mqtt-device-area" label={AREA.singular} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
                <MenuItem value="">No {AREA.singular.toLowerCase()}</MenuItem>
                {props.areas.map((a) => (
                  <MenuItem key={a.id} value={a.id}>
                    {a.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
          <Stack gap={1.5} sx={[{ px: 2, py: 1.75 }, insetSx()]}>
            <Typography fontWeight="fontWeightMedium">Type these on the device's own page</Typography>
            {login ? (
              <LoginRows login={login} connected={Boolean(heard?.logins.includes(login.username))} />
            ) : (
              <ButtonRow>
                <Button variant="outlined" onClick={() => void makeLogin()} disabled={busy || !name.trim()}>
                  {busy ? "Making…" : "Make a login"}
                </Button>
              </ButtonRow>
            )}
          </Stack>
        </>
      ) : null}

      {step === 2 ? <Messages heard={heard} picked={picked} onPicked={setPicked} /> : null}

      {step === 3 ? (
        <Stack gap={1.5}>
          {[...new Set(rows.map((r) => r.topic))].map((topic) => (
            <Stack key={topic} gap={1.25}>
              <Typography variant="body2" color="text.secondary" sx={{ ...CODE_TEXT, overflowWrap: "anywhere" }}>
                {topic}
              </Typography>
              {rows.map((r, i) =>
                r.topic === topic ? (
                  <ItemRow
                    key={`${r.topic}\0${r.path.join("\0")}`}
                    row={r}
                    now={valueNow(byTopic.get(r.topic), r.path)}
                    onChange={(next) => setRows((all) => all.map((x, j) => (j === i ? next : x)))}
                  />
                ) : null
              )}
            </Stack>
          ))}
          {presence ? (
            <Stack gap={1.25}>
              <Typography variant="body2" color="text.secondary" sx={{ ...CODE_TEXT, overflowWrap: "anywhere" }}>
                {presence.topic} · Online / offline
              </Typography>
              <Stack direction="row" gap={1.5} sx={{ pl: { sm: 5.5 } }}>
                <TextField
                  size="small"
                  label="Online"
                  value={presence.online}
                  onChange={(e) => setPresence({ ...presence, online: e.target.value })}
                  sx={{ flex: 1, "& input": CODE_TEXT }}
                />
                <TextField
                  size="small"
                  label="Offline"
                  value={presence.offline}
                  onChange={(e) => setPresence({ ...presence, offline: e.target.value })}
                  sx={{ flex: 1, "& input": CODE_TEXT }}
                />
              </Stack>
            </Stack>
          ) : null}
          {!rows.length ? <Alert severity="info">No values in these messages</Alert> : null}
        </Stack>
      ) : null}

      {error ? <Alert severity="error">{error}</Alert> : null}

      <ButtonRow justifyContent="space-between">
        <Button onClick={() => (step === 1 ? props.onLeave() : setStep(step === 3 ? 2 : 1))} disabled={busy}>
          Back
        </Button>
        {step === 1 ? (
          <Button variant="contained" onClick={() => setStep(2)} disabled={!name.trim()}>
            Next
          </Button>
        ) : step === 2 ? (
          <Button variant="contained" onClick={toStep3} disabled={picked.size === 0}>
            Next
          </Button>
        ) : (
          <Button variant="contained" onClick={() => void add()} disabled={busy || chosenCount === 0 || missing}>
            {busy ? "Adding…" : "Add device"}
          </Button>
        )}
      </ButtonRow>
    </Stack>
  );
}

type Row = {
  topic: string;
  path: string[];
  ticked: boolean;
  kind: ItemKind;
  name: string;
  unit: string;
  sendTo: string;
  on: string;
  off: string;
};

type Presence = { topic: string; path: string[]; online: string; offline: string };

function valueNow(m: MqttHeardMessage | undefined, path: string[]): string {
  const part = m?.parts.find((p) => p.path.join("\0") === path.join("\0"));
  return part === undefined ? "—" : String(part.value);
}

function CopyRow(props: { label: string; value: string; shown?: string; extra?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "96px minmax(0, 1fr) auto", gap: 1.5, alignItems: "center" }}>
      <Typography variant="body2" color="text.secondary">
        {props.label}
      </Typography>
      <Stack direction="row" gap={1} alignItems="center" sx={{ minWidth: 0 }}>
        <Typography sx={{ ...CODE_TEXT, overflowWrap: "anywhere" }}>{props.shown ?? props.value}</Typography>
        {props.extra}
      </Stack>
      <Button
        size="small"
        variant="outlined"
        onClick={() =>
          void copyTextToClipboard(props.value).then((r) => {
            if (!r.ok) return;
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          })
        }
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </Box>
  );
}

/** A hand-added MQTT device's page (Overview): a new password for its own login, shown once. */
export function MqttNewPassword(props: { deviceId: string }) {
  const [login, setLogin] = useState<MqttDeviceLogin | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    setError(null);
    try {
      setLogin(await api.mqttDeviceNewPassword(props.deviceId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not make a new password");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Box sx={{ mt: "auto", pt: 1 }}>
        <Button variant="outlined" onClick={() => void make()} disabled={busy}>
          {busy ? "Making…" : "Make a new password"}
        </Button>
      </Box>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Dialog open={login !== null} onClose={() => setLogin(null)} fullWidth maxWidth="sm">
        <DialogTitle>New password</DialogTitle>
        <DialogContent>
          <Stack gap={2} sx={{ mt: 0.5 }}>
            <Typography fontWeight="fontWeightMedium">Type these on the device's own page</Typography>
            {login ? <LoginRows login={login} /> : null}
            <ButtonRow justifyContent="flex-end">
              <Button variant="contained" onClick={() => setLogin(null)}>
                Done
              </Button>
            </ButtonRow>
          </Stack>
        </DialogContent>
      </Dialog>
    </>
  );
}

function LoginRows(props: { login: MqttDeviceLogin; connected?: boolean }) {
  const { login } = props;
  const [show, setShow] = useState(false);
  return (
    <Stack gap={1}>
      {login.address ? <CopyRow label="Address" value={login.address} /> : null}
      <CopyRow label={login.address ? "Or" : "Address"} value={login.name} />
      <CopyRow label="Port" value={String(login.port)} />
      <CopyRow label="User name" value={login.username} />
      <CopyRow
        label="Password"
        value={login.password}
        shown={show ? login.password : "••••••••••••"}
        extra={
          <Button size="small" onClick={() => setShow(!show)}>
            {show ? "Hide" : "Show"}
          </Button>
        }
      />
      {props.connected === undefined ? null : (
      <Stack direction="row" gap={1} alignItems="center" sx={{ pt: 0.5 }}>
        {props.connected ? (
          <>
            <CheckCircleIcon color="success" fontSize="small" />
            <Typography variant="body2" color="success.main">
              Connected
            </Typography>
          </>
        ) : (
          <>
            <CircularProgress size={14} />
            <Typography variant="body2" color="text.secondary">
              Waiting for it to connect
            </Typography>
          </>
        )}
      </Stack>
      )}
    </Stack>
  );
}

function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return `${m} min ago`;
}

function Messages(props: { heard: MqttHeard | null; picked: Set<string>; onPicked: (next: Set<string>) => void }) {
  const [find, setFind] = useState("");
  const now = Date.now();
  const all = props.heard?.messages ?? [];
  const f = find.trim().toLowerCase();
  // Ticked ones stay in the list whatever is typed in Find.
  const shown = all.filter((m) => !f || props.picked.has(m.topic) || m.topic.toLowerCase().includes(f) || m.payload.toLowerCase().includes(f));
  return (
    <Stack gap={1.5}>
      <Stack direction={{ xs: "column", sm: "row" }} gap={1.5} alignItems={{ xs: "stretch", sm: "center" }}>
        <TextField id="mqtt-device-find" size="small" label="Find" value={find} onChange={(e) => setFind(e.target.value)} sx={{ width: { sm: 260 } }} />
        {props.heard === null ? (
          <Stack direction="row" gap={1} alignItems="center">
            <CircularProgress size={14} />
            <Typography variant="body2" color="text.secondary">
              Listening
            </Typography>
          </Stack>
        ) : props.heard.listening ? (
          <Typography variant="body2" color="success.main">
            ● Listening · {all.length} heard
          </Typography>
        ) : (
          <Typography variant="body2" color="error.main">
            Not listening
          </Typography>
        )}
      </Stack>
      <Stack sx={[{ px: 1, py: 0.5, maxHeight: { xs: "none", sm: 380 }, overflowY: "auto" }, insetSx()]}>
        {shown.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
            Nothing heard yet
          </Typography>
        ) : (
          shown.map((m, i) => {
            const on = props.picked.has(m.topic);
            const isPresence = guessPresence(m.topic, m.payload) !== null;
            return (
              <Stack
                key={m.topic}
                direction="row"
                gap={1}
                alignItems="flex-start"
                sx={(t) => ({ py: 0.75, borderTop: i ? `1px solid ${t.palette.divider}` : "none", cursor: "pointer" })}
                onClick={() => {
                  const next = new Set(props.picked);
                  if (on) next.delete(m.topic);
                  else next.add(m.topic);
                  props.onPicked(next);
                }}
              >
                <Checkbox checked={on} size="small" sx={{ p: 0.5 }} inputProps={{ "aria-label": m.topic }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap">
                    <Typography sx={{ ...CODE_TEXT, overflowWrap: "anywhere" }}>{m.topic}</Typography>
                    {isPresence ? <Chip size="small" variant="outlined" label="Online / offline" /> : null}
                  </Stack>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ ...CODE_TEXT, overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                  >
                    {m.payload}
                  </Typography>
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap", pt: 0.25 }}>
                  {m.kept ? "Kept" : ago(m.at, now)}
                </Typography>
              </Stack>
            );
          })
        )}
      </Stack>
    </Stack>
  );
}

function ItemRow(props: { row: Row; now: string; onChange: (row: Row) => void }) {
  const { row } = props;
  const set = (patch: Partial<Row>) => props.onChange({ ...row, ...patch });
  const label = row.path.length ? row.path[row.path.length - 1]! : row.topic.split("/").pop() ?? "";
  const field = { size: "small" as const, disabled: !row.ticked };
  return (
    <Stack gap={1.25}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "36px minmax(0, 1fr) minmax(0, 1fr)", sm: "36px 96px 150px minmax(0, 1fr) 80px" },
          gap: 1.25,
          alignItems: "center",
        }}
      >
        <Checkbox checked={row.ticked} onChange={(e) => set({ ticked: e.target.checked })} size="small" inputProps={{ "aria-label": label }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
            {label}
          </Typography>
          <Typography variant="body2" fontWeight="fontWeightBold" noWrap title={props.now}>
            {props.now}
          </Typography>
        </Box>
        <FormControl {...field} fullWidth>
          <InputLabel>Kind</InputLabel>
          <Select
            label="Kind"
            value={row.kind}
            onChange={(e) => {
              const kind = e.target.value as ItemKind;
              const words = ON_OFF.has(kind) && !row.on ? guessOnOff(props.now) : { on: row.on, off: row.off };
              set({ kind, unit: UNIT_OF[kind] ?? (ON_OFF.has(kind) ? "" : row.unit), ...words });
            }}
          >
            {ITEM_KINDS.map((k) => (
              <MenuItem key={k} value={k}>
                {capabilityKindLabel(k)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <TextField {...field} label="Name" value={row.name} onChange={(e) => set({ name: e.target.value })} inputProps={{ maxLength: 100 }} sx={{ gridColumn: { xs: "2 / 4", sm: "auto" } }} />
        {ON_OFF.has(row.kind) ? (
          <Box sx={{ display: { xs: "none", sm: "block" } }} />
        ) : (
          <TextField {...field} label="Unit" value={row.unit} onChange={(e) => set({ unit: e.target.value })} inputProps={{ maxLength: 20 }} sx={{ gridColumn: { xs: "2 / 4", sm: "auto" } }} />
        )}
      </Box>
      {row.ticked && ON_OFF.has(row.kind) ? (
        <Stack direction={{ xs: "column", sm: "row" }} gap={1.25} sx={{ pl: { xs: 5.5, sm: 5.5 } }}>
          {row.kind === "switch" ? (
            <TextField
              size="small"
              label="Send to"
              value={row.sendTo}
              onChange={(e) => set({ sendTo: e.target.value })}
              error={row.sendTo.trim() === row.topic}
              helperText={row.sendTo.trim() === row.topic ? "Must differ from its message address" : undefined}
              sx={{ flex: 2, "& input": CODE_TEXT }}
            />
          ) : null}
          <TextField size="small" label="On" value={row.on} onChange={(e) => set({ on: e.target.value })} sx={{ flex: 1, "& input": CODE_TEXT }} />
          <TextField size="small" label="Off" value={row.off} onChange={(e) => set({ off: e.target.value })} sx={{ flex: 1, "& input": CODE_TEXT }} />
        </Stack>
      ) : null}
    </Stack>
  );
}
