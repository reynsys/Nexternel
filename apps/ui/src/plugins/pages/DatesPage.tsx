import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Alert, Box, Button, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Tooltip, Typography } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import { api } from "../../api";
import { PageHeader } from "../../components/PageHeader";
import { Segmented } from "../../components/Segmented";
import { shortDateTime } from "../../lib/full-date";
import { shortDay } from "../../lib/calendar-month";
import { contentSurfaceSx } from "../../skins/surfaceStyles";
import { usePluginHost } from "../PluginHostContext";

type Item = { id: string; name: string; colour: string; every: number; next: string };
type Change = { bin: string; date: string; to: string | null };
type Named = { text: string; name: string; colour: string; show: boolean };
type Config = {
  from: "typed" | "file";
  until: string;
  items: Item[];
  changes: Change[];
  reminder: { on: boolean; days: number; time: string };
  link: string;
  fileName: string;
  names: Named[];
};
type View = {
  admin: boolean;
  today: string;
  problem: string | null;
  ready: boolean;
  words: { items: string; add: string; all: string; newItem: string };
  allItems: string;
  colours: string[];
  next: { date: string; label: string }[];
  config?: Config;
  file?: { renewedAt: string | null; until: string | null; error: string | null } | null;
};
type Read = { id: string; link: string; fileName: string; names: Named[]; until: string | null };

const EVERY = [1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 1 ? "Every week" : `Every ${n} weeks` }));
const MAX_FILE_BYTES = 500_000;
const square = { minWidth: 40, width: 40, minHeight: 40, height: 40, p: 0, flexShrink: 0 };
/** Two boxes to a line on a phone. */
const HALF = "max(calc(50% - 6px), 9.4rem)";
/** Widths grow with the text size, so a date or a choice is never cut off. */
const rem = (px: number) => `${px / 16}rem`;
const dayText = (day: string) => shortDateTime(`${day}T12:00:00`).split(",")[0];

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={[{ borderRadius: 2, p: { xs: 1.5, sm: 2 } }, contentSurfaceSx()]}>
      <Typography variant="subtitle1" component="h2" color="primary.main" sx={{ mb: 1.5 }}>{title}</Typography>
      <Stack spacing={2}>{children}</Stack>
    </Paper>
  );
}
const Row = ({ children }: { children: ReactNode }) => (
  <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1.5, rowGap: 1.75, alignItems: "center" }}>{children}</Box>
);
function Choice({ label, value, options, onChange, w, xs = HALF }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; w: number; xs?: string }) {
  return (
    <TextField select size="small" label={label} value={options.some((o) => o.value === value) ? value : ""} onChange={(e) => onChange(e.target.value)} sx={{ width: { xs, sm: rem(w) } }}>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
}
const DayBox = ({ label, value, min, onChange, w = 170 }: { label: string; value: string; min?: string; onChange: (v: string) => void; w?: number }) => (
  <TextField size="small" type="date" label={label} value={value} onChange={(e) => onChange(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min } }} sx={{ width: { xs: HALF, sm: rem(w) } }} />
);
function ColourBox({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <Tooltip title="Colour">
      <Button variant="outlined" component="label" sx={{ ...square, position: "relative" }}>
        <Box sx={{ width: 18, height: 18, borderRadius: "50%", bgcolor: value, boxShadow: (t) => `0 0 0 1px ${t.palette.divider}` }} />
        <Box component="input" type="color" aria-label={`Colour of ${name || "this one"}`} value={value} onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)} sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" }} />
      </Button>
    </Tooltip>
  );
}
const RemoveBox = ({ what, onClick }: { what: string; onClick: () => void }) => (
  <Tooltip title={what}>
    <Button variant="outlined" aria-label={what} onClick={onClick} sx={square}><DeleteOutlineIcon fontSize="small" /></Button>
  </Tooltip>
);
const swap = <T,>(list: T[], i: number, part: Partial<T>) => list.map((x, n) => (n === i ? { ...x, ...part } : x));
const drop = <T,>(list: T[], i: number) => list.filter((_, n) => n !== i);

/**
 * Days that come back (bins): typed in, or from a calendar file. The extension gives the words, checks
 * every answer and works out the dates; this page only asks.
 */
export function DatesPage({ pluginId, pageId, title }: { pluginId: string; pageId: string; title: string }) {
  const plugin = usePluginHost().plugins.find((p) => p.id === pluginId);
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Config | null>(null);
  const [read, setRead] = useState<Read | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const take = useCallback((v: View) => {
    setView(v);
    setDraft(v.config ?? null);
    setRead(null);
  }, []);
  const run = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : "That did not work." });
    } finally {
      setBusy(false);
      top.current?.scrollIntoView({ block: "nearest" });
    }
  }, []);
  useEffect(() => {
    void run(async () => take(await api.pluginPageCall<View>(pluginId, pageId, "view")));
  }, [run, take, pluginId, pageId]);

  const set = (part: Partial<Config>) => {
    setMessage(null);
    setDraft((d) => (d ? { ...d, ...part } : d));
  };

  const readCalendar = async (params: Record<string, unknown>) => {
    const r = await api.pluginPageCall<Read>(pluginId, pageId, "read", params);
    setRead(r);
    setDraft((d) => (d ? { ...d, link: r.link, fileName: r.fileName, names: r.names } : d));
    return r;
  };
  const chooseFile = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      if (file.size > MAX_FILE_BYTES) throw new Error("That file is too big to be a calendar file.");
      await readCalendar({ text: await file.text(), fileName: file.name });
    });
  };
  const save = () =>
    void run(async () => {
      if (!draft || !view?.config) return;
      let config = draft;
      let readId = read?.id;
      const link = draft.link.trim();
      // A new link is read first, so a wrong one is never saved.
      if (draft.from === "file" && link && link !== (read?.link ?? view.config.link)) {
        const r = await readCalendar({ link });
        config = { ...draft, names: r.names };
        readId = r.id;
      }
      take(await api.pluginPageCall<View>(pluginId, pageId, "save", { config, readId: config.from === "file" ? readId : undefined }));
      setMessage({ ok: true, text: "Saved." });
    });

  const bellOff = plugin && (!plugin.grants.notify || plugin.bell === "none");
  const words = view?.words;
  return (
    <Stack spacing={2} sx={{ maxWidth: 920 }} ref={top}>
      <PageHeader title={title} actions={draft ? <Button variant="contained" disabled={busy} onClick={save}>{busy ? "Please wait…" : "Save"}</Button> : null} />
      {message ? <Alert severity={message.ok ? "success" : "error"}>{message.text}</Alert> : null}
      {view?.problem ? <Alert severity="warning">{view.problem}</Alert> : null}
      {plugin && !plugin.grants.calendar ? <Alert severity="warning">{title} is not allowed to show dates in the Calendar. Allow it in Extensions → Manage extensions → Permissions.</Alert> : null}
      {view && !view.admin ? (
        view.ready ? (
          <Part title="Next dates">
            {[...new Set(view.next.map((e) => e.date))].map((d) => (
              <Typography key={d} variant="body2"><b>{shortDay(d)}</b> {view.next.filter((e) => e.date === d).map((e) => e.label).join(", ")}</Typography>
            ))}
          </Part>
        ) : <Alert severity="info">An administrator needs to set this up.</Alert>
      ) : null}

      {draft && view && words ? (
        <>
          <Part title="Dates from">
            <Segmented label="Dates from" value={draft.from} disabled={busy} onChange={(from) => set({ from })} options={[{ value: "typed", label: "Typed in" }, { value: "file", label: "Calendar file" }]} />
            {draft.from === "typed" ? (
              <Row><DayBox label="Dates until" value={draft.until} min={view.today} onChange={(until) => set({ until })} w={180} /></Row>
            ) : (
              <>
                <TextField size="small" fullWidth label="Calendar link (.ics)" value={draft.link} autoComplete="off" onChange={(e) => set({ link: e.target.value })} slotProps={{ htmlInput: { inputMode: "url" } }} />
                <Row>
                  <Button variant="outlined" component="label" disabled={busy}>
                    Choose a file
                    <input type="file" accept=".ics,text/calendar" hidden onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ""; }} />
                  </Button>
                  {draft.fileName && !draft.link ? <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{draft.fileName}</Typography> : null}
                </Row>
                {read ? (
                  <Typography variant="body2" color="text.secondary">Dates until {read.until ? dayText(read.until) : "–"}. Not saved yet.</Typography>
                ) : view.file ? (
                  <Typography variant="body2" color={view.file.error ? "warning.main" : "text.secondary"}>
                    {view.file.renewedAt ? `Renewed ${shortDateTime(view.file.renewedAt)}. ` : ""}
                    {view.file.until ? `Dates until ${dayText(view.file.until)}. ` : ""}
                    {view.file.error ?? ""}
                  </Typography>
                ) : null}
              </>
            )}
          </Part>

          {draft.from === "typed" ? (
            <Part title={words.items}>
              {draft.items.map((b, i) => (
                <Row key={b.id}>
                  <TextField size="small" label="Name" value={b.name} onChange={(e) => set({ items: swap(draft.items, i, { name: e.target.value }) })} sx={{ width: { xs: "calc(100% - 104px)", sm: 180 } }} />
                  <ColourBox name={b.name} value={b.colour} onChange={(colour) => set({ items: swap(draft.items, i, { colour }) })} />
                  <Box sx={{ order: { xs: 0, sm: 1 } }}>
                    <RemoveBox what={`Remove ${b.name || `this ${words.newItem}`}`} onClick={() => set({ items: drop(draft.items, i), changes: draft.changes.filter((c) => c.bin !== b.id) })} />
                  </Box>
                  <Choice label="Collected" value={String(b.every)} options={EVERY} onChange={(v) => set({ items: swap(draft.items, i, { every: Number(v) }) })} w={170} />
                  <DayBox label="Next collection" value={b.next} min={view.today} onChange={(next) => set({ items: swap(draft.items, i, { next }) })} />
                </Row>
              ))}
              <Box>
                <Button
                  variant="outlined"
                  startIcon={<AddIcon />}
                  onClick={() => {
                    const colour = view.colours.find((c) => !draft.items.some((b) => b.colour === c)) ?? view.colours[0]!;
                    set({ items: [...draft.items, { id: Math.random().toString(36).slice(2, 10), name: "", colour, every: 1, next: "" }] });
                  }}
                >
                  {words.add}
                </Button>
              </Box>
            </Part>
          ) : draft.names.length ? (
            <Part title={words.items}>
              {draft.names.map((n, i) => (
                <Row key={n.text}>
                  <Box sx={{ width: { xs: "100%", sm: 280 }, minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary" component="div">In the file</Typography>
                    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>{n.text}</Typography>
                  </Box>
                  <TextField size="small" label="Name" value={n.name} disabled={!n.show} onChange={(e) => set({ names: swap(draft.names, i, { name: e.target.value }) })} sx={{ width: { xs: "calc(100% - 160px)", sm: 220 } }} />
                  <ColourBox name={n.name} value={n.colour} onChange={(colour) => set({ names: swap(draft.names, i, { colour }) })} />
                  <FormControlLabel label="Show" control={<Switch checked={n.show} onChange={(e) => set({ names: swap(draft.names, i, { show: e.target.checked }) })} />} sx={{ mr: 0 }} />
                </Row>
              ))}
            </Part>
          ) : null}

          {draft.from === "typed" && draft.items.length ? (
            <Part title="Changed dates">
              {draft.changes.map((c, i) => (
                <Row key={i}>
                  <Choice label="Bin" value={c.bin} options={[{ value: view.allItems, label: words.all }, ...draft.items.map((b) => ({ value: b.id, label: b.name || "–" }))]} onChange={(bin) => set({ changes: swap(draft.changes, i, { bin }) })} w={180} />
                  <DayBox label="Date" value={c.date} onChange={(date) => set({ changes: swap(draft.changes, i, { date }) })} />
                  <Choice label="Change" value={c.to === null ? "none" : "moved"} options={[{ value: "none", label: "No collection" }, { value: "moved", label: "Moved to" }]} onChange={(v) => set({ changes: swap(draft.changes, i, { to: v === "none" ? null : "" }) })} w={170} />
                  {c.to !== null ? <DayBox label="New date" value={c.to} onChange={(to) => set({ changes: swap(draft.changes, i, { to }) })} /> : null}
                  <RemoveBox what="Remove this change" onClick={() => set({ changes: drop(draft.changes, i) })} />
                </Row>
              ))}
              <Box>
                <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={() => set({ changes: [...draft.changes, { bin: view.allItems, date: "", to: null }] })}>Change a date</Button>
              </Box>
            </Part>
          ) : null}

          <Part title="Reminder">
            <Row>
              <Switch checked={draft.reminder.on} onChange={(e) => set({ reminder: { ...draft.reminder, on: e.target.checked } })} slotProps={{ input: { "aria-label": "Reminder" } }} />
              {draft.reminder.on ? (
                <>
                  <Choice label="When" value={String(draft.reminder.days)} options={[{ value: "1", label: "The day before" }, { value: "0", label: "On the day" }]} onChange={(v) => set({ reminder: { ...draft.reminder, days: Number(v) } })} w={190} xs={rem(190)} />
                  <TextField size="small" type="time" label="Time" value={draft.reminder.time} onChange={(e) => set({ reminder: { ...draft.reminder, time: e.target.value } })} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: rem(112) }} />
                </>
              ) : null}
            </Row>
            {draft.reminder.on && bellOff ? <Alert severity="warning">Notifications from {title} are switched off, so no reminder can come. Switch them on in {plugin.grants.notify ? "Settings → Notifications" : "Extensions → Manage extensions → Permissions"}.</Alert> : null}
          </Part>
        </>
      ) : null}
    </Stack>
  );
}
