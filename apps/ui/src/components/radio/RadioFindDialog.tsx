/** Find stations: search the world list by name, country, language and kind of music; Listen or Add. */
import { useEffect, useRef, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, TextField, Typography } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import { api, type RadioChoice, type RadioStation } from "../../api";
import { ListHeading, listRowsSx } from "../ListHeading";
import { insetSx } from "../../skins/surfaceStyles";
import { play, stop, useRadioPlayer } from "../../lib/radio/player";
import { announceLocalChange } from "../../lib/live-changes";
import { StationRow, quality } from "./RadioParts";

type Choices = { countries: RadioChoice[]; languages: RadioChoice[]; tags: RadioChoice[] };
const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : "Can’t reach Nexternel right now.");

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: RadioChoice[] }) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value)} sx={{ minWidth: 0 }} SelectProps={{ MenuProps: { PaperProps: { sx: { maxHeight: 360 } } } }}>
      <MenuItem value="">Any</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function RadioFindDialog({ open, onClose, mine }: { open: boolean; onClose: () => void; mine: RadioStation[] }) {
  const player = useRadioPlayer();
  const [choices, setChoices] = useState<Choices | null>(null);
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [language, setLanguage] = useState("");
  const [tag, setTag] = useState("");
  const [found, setFound] = useState<RadioStation[] | null>(null);
  const [more, setMore] = useState(false);
  const [next, setNext] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const asked = useRef(0);

  useEffect(() => {
    if (!open || choices) return;
    api
      .radioChoices()
      .then(setChoices)
      .catch((err: unknown) => setError(errorText(err)));
  }, [open, choices]);

  // Search as the choices change (and a moment after typing stops).
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => void search(0), name ? 450 : 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name, country, language, tag]);

  async function search(offset: number) {
    const n = ++asked.current;
    setBusy(true);
    try {
      const r = await api.searchRadio({ name: name.trim(), country, language, tag, offset });
      if (n !== asked.current) return;
      setFound((prev) => (offset && prev ? [...prev, ...r.stations.filter((s) => !prev.some((p) => p.uuid === s.uuid))] : r.stations));
      setMore(r.more);
      setNext(r.next);
      setError(null);
    } catch (err) {
      if (n === asked.current) setError(errorText(err));
    } finally {
      if (n === asked.current) setBusy(false);
    }
  }

  async function add(st: RadioStation) {
    try {
      await api.addRadioStation(st.uuid);
      setAdded((s) => new Set(s).add(st.uuid));
      // This screen's Radio panels show it at once (other screens hear it from Nexternel).
      announceLocalChange("radio");
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const isMine = (st: RadioStation) => added.has(st.uuid) || mine.some((m) => m.uuid === st.uuid);
  const listening = (st: RadioStation) => player.station?.uuid === st.uuid && player.status !== "stopped" && player.status !== "problem";

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1, pr: 1 }}>
        <Box sx={{ flex: 1 }}>Find stations</Box>
        <IconButton aria-label="Close" onClick={onClose}>
          <CloseRoundedIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ display: "flex", flexDirection: "column", gap: 1.5, "& > *": { flexShrink: 0 } }}>
        <Box sx={{ display: "grid", gap: 1, gridTemplateColumns: { xs: "1fr 1fr", sm: "2fr 1fr 1fr 1fr" }, "& > :first-of-type": { gridColumn: { xs: "1 / -1", sm: "auto" } } }}>
          <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} inputProps={{ maxLength: 80, enterKeyHint: "search" }} />
          <Pick label="Country" value={country} onChange={setCountry} options={choices?.countries ?? []} />
          <Pick label="Language" value={language} onChange={setLanguage} options={choices?.languages ?? []} />
          <Pick label="Kind of music" value={tag} onChange={setTag} options={choices?.tags ?? []} />
        </Box>
        {error ? <Alert severity="error">{error}</Alert> : null}
        <Box sx={[insetSx(), { overflow: "hidden" }]}>
          <ListHeading label="Stations found" count={found?.length ?? 0} />
          {found && found.length ? (
            <Box component="ul" sx={listRowsSx}>
              {found.map((st) => (
                <StationRow
                  key={st.uuid}
                  station={st}
                  playing={listening(st)}
                  end={
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexShrink: 0 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: { xs: "none", sm: "block" }, minWidth: 92, textAlign: "right" }}>
                        {quality(st)}
                      </Typography>
                      <Button size="small" variant="outlined" onClick={() => (listening(st) ? stop() : void play(st))}>
                        {listening(st) ? "Stop" : "Listen"}
                      </Button>
                      <Button size="small" variant={isMine(st) ? "text" : "outlined"} disabled={isMine(st)} onClick={() => void add(st)}>
                        {isMine(st) ? "Added" : "Add"}
                      </Button>
                    </Box>
                  }
                />
              ))}
            </Box>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ px: 1.5, minHeight: 52, display: "flex", alignItems: "center" }}>
              {busy ? "Searching…" : found ? "No stations found" : ""}
            </Typography>
          )}
        </Box>
        {more && found?.length ? (
          <Button variant="outlined" disabled={busy} onClick={() => void search(next)} sx={{ alignSelf: "center" }}>
            Show more
          </Button>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>
          Done
        </Button>
      </DialogActions>
    </Dialog>
  );
}
