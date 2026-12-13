/**
 * The Sound window: the Area this screen is in (its name in "Play on"), which of this screen's
 * speakers plays (where the screen allows choosing; both belong to this screen), then the home
 * radio's equaliser (where the screen allows choosing), the equaliser with its
 * ready settings and your own, balance, Night mode, Fade in and out, Same volume on every station.
 * The radio's sound settings are the same on every screen; so are your own equaliser settings.
 */
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  ListSubheader,
  MenuItem,
  Slider,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { api, type AreaRecord, type RadioPreset } from "../../api";
import { useLiveChanges } from "../../lib/live-changes";
import { EQ_BANDS, EQ_LIMIT, EQ_PRESETS, sameGains } from "../../lib/radio/eq";
import { canChooseSpeaker, setOutput, setScreenArea, setSound, speakers, useOutput, useRadio, useScreenArea, type Speaker } from "../../lib/radio/player";

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Can’t reach Nexternel right now.");
const db = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)} dB`;
const MINE = "mine:";

function useOwnPresets() {
  const [presets, setPresets] = useState<RadioPreset[]>([]);
  const load = useCallback(() => {
    api
      .radioPresets()
      .then((r) => setPresets(r.presets))
      .catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  useLiveChanges(["radio"], load, true);
  return { presets, load };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: "112px 1fr 64px", alignItems: "center", gap: 1.5, minHeight: 40 }}>
      <Typography variant="body2">{label}</Typography>
      {children}
    </Box>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Box
      component="label"
      sx={(t) => ({ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 48, borderTop: `1px solid ${t.palette.divider}`, cursor: "pointer" })}
    >
      <Typography variant="body2">{label}</Typography>
      <Switch checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </Box>
  );
}

export function RadioSoundDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { radio } = useRadio();
  const sound = radio?.sound ?? { preset: "Normal", gains: [0, 0, 0, 0, 0], balance: 0, night: false, fade: true, sameVolume: true };
  const area = useScreenArea();
  const output = useOutput();
  const [areas, setAreas] = useState<AreaRecord[]>([]);
  const { presets, load } = useOwnPresets();
  const [outputs, setOutputs] = useState<Speaker[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void speakers().then(setOutputs);
    api
      .rooms()
      .then((r) => setAreas(r.rooms))
      .catch(() => undefined);
  }, [open]);

  // The drop-down shows the chosen setting while its sliders are unchanged.
  const ready = EQ_PRESETS.find((p) => p.name === sound.preset && sameGains(p.gains, sound.gains));
  const own = presets.find((p) => `${MINE}${p.name}` === sound.preset && sameGains(p.gains, sound.gains));
  const chosen = ready ? ready.name : own ? `${MINE}${own.name}` : "";

  function choose(value: string) {
    if (value.startsWith(MINE)) {
      const p = presets.find((x) => `${MINE}${x.name}` === value);
      if (p) setSound({ preset: value, gains: [...p.gains] });
      return;
    }
    const p = EQ_PRESETS.find((x) => x.name === value);
    if (p) setSound({ preset: p.name, gains: [...p.gains] });
  }

  function band(i: number, v: number) {
    const gains = [...sound.gains];
    gains[i] = v;
    setSound({ gains });
  }

  async function saveMine() {
    const name = (naming ?? "").replace(/\s+/g, " ").trim();
    if (!name) return;
    try {
      await api.saveRadioPreset(name, sound.gains);
      setSound({ preset: `${MINE}${name}` });
      setNaming(null);
      setError(null);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function deleteMine() {
    if (!own) return;
    try {
      await api.deleteRadioPreset(own.id);
      setSound({ preset: "" });
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const speakerChoice = canChooseSpeaker() && outputs.length > 1;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth scroll="paper">
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1 }}>
        <Box sx={{ flex: 1 }}>Sound</Box>
        <IconButton aria-label="Close" onClick={onClose}>
          <CloseRoundedIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 1.5, "& > *": { flexShrink: 0 } }}>
        <TextField
          select
          size="small"
          label="This screen’s Area"
          value={areas.some((a) => a.id === area) ? area : ""}
          onChange={(e) => setScreenArea(e.target.value)}
          SelectProps={{ displayEmpty: true }}
          InputLabelProps={{ shrink: true }}
          sx={{ mt: 0.5 }}
        >
          <MenuItem value="">Not set</MenuItem>
          {areas.map((a) => (
            <MenuItem key={a.id} value={a.id}>
              {a.name}
            </MenuItem>
          ))}
        </TextField>
        {speakerChoice ? (
          <TextField select size="small" label="This screen’s speaker" value={outputs.some((o) => o.id === output) ? output : ""} onChange={(e) => setOutput(e.target.value)}>
            <MenuItem value="">The screen’s own choice</MenuItem>
            {outputs.map((o) => (
              <MenuItem key={o.id} value={o.id}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
        ) : null}

        {naming === null ? (
          <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
            <TextField
              select
              size="small"
              label="Equaliser"
              value={chosen}
              onChange={(e) => choose(e.target.value)}
              sx={{ flex: 1, minWidth: 0 }}
              SelectProps={{ displayEmpty: true, renderValue: (v) => (v ? String(v).replace(MINE, "") : "Your own setting"), MenuProps: { PaperProps: { sx: { maxHeight: 420 } } } }}
              InputLabelProps={{ shrink: true }}
            >
              {presets.length ? <ListSubheader>Yours</ListSubheader> : null}
              {presets.map((p) => (
                <MenuItem key={p.id} value={`${MINE}${p.name}`}>
                  {p.name}
                </MenuItem>
              ))}
              {presets.length ? <ListSubheader>Ready</ListSubheader> : null}
              {EQ_PRESETS.map((p) => (
                <MenuItem key={p.name} value={p.name}>
                  {p.name}
                </MenuItem>
              ))}
            </TextField>
            {/* A ready setting is used as it is; "Save as mine" only once the sliders were moved by hand. */}
            {own ? (
              <Button variant="outlined" onClick={() => void deleteMine()} sx={{ flexShrink: 0 }}>
                Delete
              </Button>
            ) : !chosen ? (
              <Button variant="outlined" onClick={() => setNaming("")} sx={{ flexShrink: 0 }}>
                Save as mine
              </Button>
            ) : null}
          </Box>
        ) : (
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void saveMine();
            }}
            sx={{ display: "flex", gap: 1, alignItems: "center" }}
          >
            <TextField autoFocus size="small" label="Name" value={naming} onChange={(e) => setNaming(e.target.value)} inputProps={{ maxLength: 30 }} sx={{ flex: 1, minWidth: 0 }} />
            <Button type="submit" variant="contained" disabled={!naming.trim()}>
              Save
            </Button>
            <Button variant="outlined" onClick={() => setNaming(null)}>
              Cancel
            </Button>
          </Box>
        )}
        {error ? <Alert severity="error">{error}</Alert> : null}

        <Box>
          {EQ_BANDS.map((b, i) => (
            <Row key={b.label} label={b.label}>
              <Slider
                size="small"
                min={-EQ_LIMIT}
                max={EQ_LIMIT}
                step={1}
                track={false}
                value={sound.gains[i] ?? 0}
                onChange={(_, v) => band(i, v as number)}
                aria-label={b.label}
              />
              <Typography variant="body2" color="text.secondary" sx={{ textAlign: "right" }}>
                {db(sound.gains[i] ?? 0)}
              </Typography>
            </Row>
          ))}
          <Row label="Balance">
            <Slider size="small" min={-1} max={1} step={0.1} track={false} value={sound.balance} onChange={(_, v) => setSound({ balance: v as number })} aria-label="Balance" />
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: "right" }}>
              {Math.abs(sound.balance) < 0.05 ? "Centre" : `${sound.balance < 0 ? "Left" : "Right"} ${Math.round(Math.abs(sound.balance) * 100)}%`}
            </Typography>
          </Row>
        </Box>

        <Box sx={(t) => ({ borderBottom: `1px solid ${t.palette.divider}` })}>
          <Toggle label="Night mode" checked={sound.night} onChange={(v) => setSound({ night: v })} />
          <Toggle label="Fade in and out" checked={sound.fade} onChange={(v) => setSound({ fade: v })} />
          <Toggle label="Same volume on every station" checked={sound.sameVolume} onChange={(v) => setSound({ sameVolume: v })} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={() => setSound({ preset: "Normal", gains: [0, 0, 0, 0, 0], balance: 0, night: false, fade: true, sameVolume: true })}>
          Reset
        </Button>
        <Button variant="contained" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
