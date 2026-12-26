import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, CircularProgress, FormControl, InputLabel, MenuItem, Select, Stack, Typography } from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import { api, type ZigbeeConnectState, type ZigbeeSticks } from "../../../api";
import { ButtonRow } from "../../../components/ButtonRow";
import { insetSx } from "../../../skins/surfaceStyles";
import { FoundItemRow, rowsOf, type FoundRow } from "./FoundItems";
import { NameAreaFields } from "./NameAreaFields";

const WORKING_WORD = { preparing: "Getting Zigbee ready", looking: "Looking for the device. Put it in pairing mode now.", connecting: "Device found. Connecting" } as const;

/**
 * Devices → Add device → Zigbee device, in two steps.
 * 1 Connect it: name, area, the Zigbee stick, then the device joins while Nexternel looks for it.
 * 2 What it can do: everything the device offers, each with a tick and a name. It then becomes an
 *   ordinary device with ordinary items.
 */
export function ZigbeeDeviceWizard(props: {
  areas: { id: string; name: string }[];
  onLeave: () => void;
  onFinished: (deviceId: string) => void;
}) {
  const [name, setName] = useState("");
  const [areaId, setAreaId] = useState("");
  const [sticks, setSticks] = useState<ZigbeeSticks | null>(null);
  const [stick, setStick] = useState("");
  const [connect, setConnect] = useState<ZigbeeConnectState | null>(null);
  const [rows, setRows] = useState<FoundRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const working = connect?.step === "preparing" || connect?.step === "looking" || connect?.step === "connecting" ? connect.step : null;
  const found = connect?.step === "found" ? connect : null;
  const missing = sticks !== null && (!sticks.sticks.length || (sticks.locked && !sticks.sticks.some((s) => s.id === sticks.using)));

  // A device that joined here but was not added (the window closed or went back) is let go.
  const letGo = useRef(false);
  useEffect(
    () => () => {
      if (letGo.current) void api.zigbeeConnectDrop().catch(() => undefined);
    },
    []
  );

  // The stick can be plugged in while the window is open.
  const watchSticks = !working && !found;
  useEffect(() => {
    if (!watchSticks) return;
    let stopped = false;
    const look = () =>
      api
        .zigbeeSticks()
        .then((now) => {
          if (stopped) return;
          setSticks(now);
          setStick((s) => (now.sticks.some((x) => x.id === s) ? s : (now.sticks.find((x) => x.id === now.using) ?? now.sticks[0])?.id ?? ""));
        })
        .catch(() => undefined);
    void look();
    const timer = window.setInterval(() => void look(), 3000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [watchSticks]);

  // While it connects, and after: its first values can arrive a little later.
  const watching = working !== null || found !== null;
  useEffect(() => {
    if (!watching || adding) return;
    let stopped = false;
    const look = async () => {
      try {
        const now = await api.zigbeeConnectState();
        if (stopped) return;
        if (now.step === "found")
          setRows((before) => (before.length ? before.map((r) => ({ ...r, item: now.items.find((i) => i.slug === r.item.slug) ?? r.item })) : rowsOf(now.items)));
        setConnect(now.step === "idle" ? { step: "failed", message: "Nexternel was restarted. Connect the device again." } : now);
      } catch {
        // Asked again in a second.
      }
    };
    const timer = window.setInterval(() => void look(), 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [watching, adding]);

  async function start() {
    setError(null);
    setRows([]);
    try {
      await api.zigbeeConnect({ name: name.trim(), stick: stick || null });
      letGo.current = true;
      setConnect({ step: "preparing" });
    } catch (err) {
      setConnect(null);
      setError(err instanceof Error ? err.message : "Could not connect the device");
    }
  }

  function back() {
    letGo.current = false;
    setConnect(null);
    setRows([]);
    setError(null);
    void api.zigbeeConnectDrop().catch(() => undefined);
  }

  async function add() {
    setAdding(true);
    setError(null);
    try {
      const res = await api.zigbeeDeviceAdd({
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
        {found.items.length ? (
          <Stack gap={1.5}>
            {rows.map((r, i) => (
              <FoundItemRow key={r.item.slug} row={r} onChange={(patch) => setRows((all) => all.map((x, j) => (j === i ? { ...x, ...patch } : x)))} />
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
      <NameAreaFields idPrefix="zigbee-device" areas={props.areas} name={name} areaId={areaId} onName={setName} onArea={setAreaId} disabled={working !== null} />
      {sticks === null ? null : missing ? (
        <Alert severity="warning">No Zigbee stick found. Plug it into the Nexternel server.</Alert>
      ) : sticks.sticks.length > 1 && !sticks.locked ? (
        <FormControl fullWidth disabled={working !== null}>
          <InputLabel id="zigbee-stick">Zigbee stick</InputLabel>
          <Select labelId="zigbee-stick" label="Zigbee stick" value={stick} onChange={(e) => setStick(e.target.value)}>
            {sticks.sticks.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      ) : (
        <Box sx={[{ px: 2, py: 1.5 }, insetSx()]}>
          <Typography sx={{ overflowWrap: "anywhere" }}>
            Zigbee stick:{" "}
            <Box component="span" sx={{ fontWeight: "fontWeightBold" }}>
              {(sticks.sticks.find((s) => s.id === (sticks.locked ? sticks.using : stick)) ?? sticks.sticks[0])?.name}
            </Box>
          </Typography>
        </Box>
      )}
      {working ? (
        <Stack direction="row" gap={1.25} alignItems="center">
          <CircularProgress size={18} />
          <Typography>{WORKING_WORD[working]}</Typography>
        </Stack>
      ) : null}
      {connect?.step === "failed" ? <Alert severity="error">{connect.message}</Alert> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      <ButtonRow justifyContent="space-between">
        <Button onClick={working ? back : props.onLeave}>{working ? "Stop" : "Back"}</Button>
        <Button variant="contained" onClick={() => void start()} disabled={working !== null || sticks === null || missing || !name.trim()}>
          Connect
        </Button>
      </ButtonRow>
    </Stack>
  );
}
