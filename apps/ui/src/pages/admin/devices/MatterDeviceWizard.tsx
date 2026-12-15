import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { api, type MatterConnectState, type MatterFoundItem } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { DevicesWifiForm } from "../../../components/DevicesWifi";
import { AREA } from "../../../lib/area-labels";
import { CODE_TEXT } from "../../../lib/appearance/type";
import { capabilityKindLabel } from "../../../lib/capability-kind-labels";
import { insetSx } from "../../../skins/surfaceStyles";
import { isDeviceControlKind } from "../../../widgets/control/control-view";
import { controlWord, readingValue, switchWord } from "./device-summary";

/**
 * Devices → Add device → Matter device, in two steps.
 * 1 Connect it: name, area and the setup code on the device. The Wi-Fi it joins is "Wi-Fi for devices".
 * 2 What it can do: everything the device offers, each with a tick and a name. It then becomes an
 *   ordinary device with ordinary items.
 */
export function MatterDeviceWizard(props: {
  areas: { id: string; name: string }[];
  onLeave: () => void;
  onFinished: (deviceId: string) => void;
}) {
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState("");
  const [code, setCode] = useState("");
  const [connect, setConnect] = useState<MatterConnectState | null>(null);
  const [rows, setRows] = useState<{ item: MatterFoundItem; ticked: boolean; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const working = connect?.step === "preparing" || connect?.step === "connecting";
  const found = connect?.step === "found" ? connect : null;

  // A device connected here but not added (the window closed or went back) is let go.
  const letGo = useRef(false);
  useEffect(
    () => () => {
      if (letGo.current) void api.matterConnectDrop().catch(() => undefined);
    },
    []
  );

  useEffect(() => {
    if (!working) return;
    let stopped = false;
    const look = async () => {
      try {
        const now = await api.matterConnectState();
        if (stopped) return;
        if (now.step === "found") setRows(now.items.map((item) => ({ item, ticked: true, name: item.name })));
        setConnect(now.step === "idle" ? { step: "failed", message: "Nexternel was restarted. Connect the device again.", bluetooth: now.bluetooth } : now);
      } catch {
        // Asked again in a second.
      }
    };
    const timer = window.setInterval(() => void look(), 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [working]);

  async function start() {
    setError(null);
    try {
      await api.matterConnect({ code, name: name.trim() });
      letGo.current = true;
      setConnect({ step: "preparing", bluetooth: null });
    } catch (err) {
      setConnect(null);
      setError(err instanceof Error ? err.message : "Could not connect the device");
    }
  }

  function back() {
    if (!connect) return props.onLeave();
    letGo.current = false;
    setConnect(null);
    setError(null);
    void api.matterConnectDrop().catch(() => undefined);
  }

  async function add() {
    setAdding(true);
    setError(null);
    try {
      const res = await api.matterDeviceAdd({
        name: name.trim(),
        roomId: areaId || null,
        items: rows.filter((r) => r.ticked).map((r) => ({ slug: r.item.slug, name: r.name.trim() })),
      });
      letGo.current = false;
      props.onFinished(res.device.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the device");
      setAdding(false);
    }
  }

  if (found) {
    const what = [found.about.maker, found.about.model].filter(Boolean).join(" ");
    return (
      <Stack gap={2}>
        <Typography variant="body2" color="text.secondary">
          Step 2 of 2 · What it can do
        </Typography>
        <Stack direction="row" gap={1} alignItems="center">
          <CheckCircleIcon color="success" fontSize="small" />
          <Typography sx={{ overflowWrap: "anywhere" }}>Connected{what ? ` · ${what}` : ""}</Typography>
        </Stack>
        {rows.length ? (
          <Stack gap={1.5}>
            {rows.map((r, i) => (
              <ItemRow key={r.item.slug} row={r} onChange={(patch) => setRows((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)))} />
            ))}
          </Stack>
        ) : (
          <Alert severity="info">Nexternel can't use this kind of device yet.</Alert>
        )}
        {error ? <Alert severity="error">{error}</Alert> : null}
        <ButtonRow justifyContent="space-between">
          <Button onClick={back} disabled={adding}>
            Back
          </Button>
          <Button variant="contained" onClick={() => void add()} disabled={adding || !rows.some((r) => r.ticked) || rows.some((r) => r.ticked && !r.name.trim())}>
            {adding ? "Adding…" : "Add device"}
          </Button>
        </ButtonRow>
      </Stack>
    );
  }

  return (
    <Stack gap={2}>
      <Typography variant="body2" color="text.secondary">
        Step 1 of 2 · Connect it
      </Typography>
      <Stack direction={{ xs: "column", sm: "row" }} gap={2}>
        <TextField id="matter-device-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} disabled={working} inputProps={{ maxLength: 100 }} fullWidth />
        <FormControl fullWidth disabled={working}>
          <InputLabel id="matter-device-area">{AREA.singular}</InputLabel>
          <Select labelId="matter-device-area" label={AREA.singular} value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <MenuItem value="">No {AREA.singular.toLowerCase()}</MenuItem>
            {props.areas.map((a) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>
      <TextField
        id="matter-device-code"
        label="Setup code"
        placeholder="1234-567-8901"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        disabled={working}
        autoComplete="off"
        inputProps={{ maxLength: 100, autoCapitalize: "characters", spellCheck: false }}
        sx={{ "& input": CODE_TEXT }}
        fullWidth
      />
      <WifiBox />
      {working ? (
        <Stack direction="row" gap={1.25} alignItems="center">
          <CircularProgress size={18} />
          <Typography>{connect?.step === "preparing" ? "Getting Matter ready" : "Connecting"}</Typography>
        </Stack>
      ) : null}
      {connect?.step === "failed" ? <Alert severity="error">{connect.message}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      <ButtonRow justifyContent="space-between">
        <Button onClick={working ? back : props.onLeave}>{working ? "Stop" : "Back"}</Button>
        <Button variant="contained" onClick={() => void start()} disabled={working || !name.trim() || !code.trim()}>
          Connect
        </Button>
      </ButtonRow>
    </Stack>
  );
}

/** The Wi-Fi a new device joins: its name, or the form to set it. */
function WifiBox() {
  const [wifi, setWifi] = useState<string | null | undefined>(undefined);
  const [change, setChange] = useState(false);
  const load = () =>
    api
      .devicesWifi()
      .then((w) => setWifi(w.ssid))
      .catch(() => undefined);
  useEffect(() => {
    void load();
  }, []);
  if (wifi === undefined) return null;
  return (
    <Stack gap={1.5} sx={[{ px: 2, py: 1.5 }, insetSx()]}>
      <Stack direction="row" gap={1} alignItems="center" justifyContent="space-between" flexWrap="wrap">
        <Typography sx={{ overflowWrap: "anywhere" }}>
          Wi-Fi for devices:{" "}
          <Box component="span" sx={{ fontWeight: "fontWeightBold" }}>
            {wifi ?? "Not set"}
          </Box>
        </Typography>
        <Button size="small" variant="outlined" onClick={() => setChange((v) => !v)}>
          {change ? "Close" : wifi ? "Change" : "Set"}
        </Button>
      </Stack>
      {change ? (
        <DevicesWifiForm
          idPrefix="matter-wifi"
          onSaved={() => {
            setChange(false);
            void load();
          }}
        />
      ) : null}
    </Stack>
  );
}

function valueWord(item: MatterFoundItem): string {
  const state = { value: item.value, updatedAt: new Date().toISOString(), quality: "good" as const };
  if (item.value === null || item.value === undefined) return "—";
  if (item.kind === "switch") return switchWord(typeof item.value === "boolean" ? (item.value ? "ON" : "OFF") : String(item.value));
  if (isDeviceControlKind(item.kind)) return controlWord(item.kind, { state });
  return readingValue({ state, unit: item.unit, kind: item.kind });
}

function ItemRow(props: { row: { item: MatterFoundItem; ticked: boolean; name: string }; onChange: (patch: { ticked?: boolean; name?: string }) => void }) {
  const { item, ticked, name } = props.row;
  const kind = capabilityKindLabel(item.kind);
  const value = valueWord(item);
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "36px minmax(0, 1fr)", sm: "36px 150px minmax(0, 1fr)" }, columnGap: 1.25, rowGap: 1, alignItems: "center" }}>
      <Checkbox checked={ticked} onChange={(e) => props.onChange({ ticked: e.target.checked })} size="small" inputProps={{ "aria-label": kind }} />
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" color="text.secondary">
          {kind}
        </Typography>
        <Typography fontWeight="fontWeightBold" noWrap title={value}>
          {value}
        </Typography>
      </Box>
      <TextField
        size="small"
        label="Name"
        value={name}
        disabled={!ticked}
        onChange={(e) => props.onChange({ name: e.target.value })}
        inputProps={{ maxLength: 100 }}
        sx={{ gridColumn: { xs: "2 / 3", sm: "auto" } }}
      />
    </Box>
  );
}
