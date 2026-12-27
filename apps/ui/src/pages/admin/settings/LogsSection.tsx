import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Typography } from "@mui/material";
import { api, type PartLogEntry, type SystemLogs, type UpdateFailure, type UpdateRecord } from "../../../api";
import { CODE_TEXT } from "../../../lib/appearance/type";
import { saveBlob } from "../../../lib/copyText";
import { Light, took, when } from "./system-parts";

const CODE_BOX = { m: 0, p: 1.5, borderRadius: 1, bgcolor: "action.hover", ...CODE_TEXT, whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="div">
        {label}
      </Typography>
      <Typography variant="body1">{children}</Typography>
    </Box>
  );
}

const GB = 1024 * 1024;
const gb = (kb: number) => (kb / GB).toFixed(1);
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
/** The times in a log are UTC; shown in this device's own time. */
const localTimes = (log: string) => log.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/gm, clock);

function Heading({ children }: { children: ReactNode }) {
  return (
    <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>
      {children}
    </Typography>
  );
}

/** One update: how it went, when, how long each step took, what the server used, and its whole log. */
export function UpdateWindow({ open, onClose, to, failure, endedAt, running, record }: { open: boolean; onClose: () => void; to: string; failure: UpdateFailure | null; endedAt: string | null; running?: string; record?: UpdateRecord | null }) {
  const [log, setLog] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const use = record?.use;
  async function showLog() {
    if (!endedAt) return;
    setError(null);
    try {
      setLog(localTimes((await api.updateLog(endedAt)).log));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The log could not be loaded");
    }
  }
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        Update to {to} {failure ? "did not finish" : "installed"}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          {failure ? <Fact label="Reason">{failure.reason}</Fact> : null}
          {failure?.step ? <Fact label="Stopped at">{failure.step.replace(/…$/, "")}</Fact> : null}
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 1.5 }}>
            {record?.from ? <Fact label="Version before">{record.from}</Fact> : null}
            {running ? <Fact label="Running now">Nexternel {running}</Fact> : null}
            {record?.startedAt ? <Fact label="Started">{`${when(record.startedAt)}:${clock(record.startedAt).slice(-2)}`}</Fact> : null}
            {endedAt ? <Fact label="Ended">{`${when(endedAt)}:${clock(endedAt).slice(-2)}`}</Fact> : null}
            {record?.seconds != null ? <Fact label="Took">{took(record.seconds)}</Fact> : null}
            {use && use.cpuAverage !== null ? (
              <Fact label="Server's processor">
                {use.cpuAverage}% average, {use.cpuHighest}% highest
              </Fact>
            ) : null}
            {use && use.memoryHighestKb !== null ? (
              <Fact label="Server's memory, highest">
                {gb(use.memoryHighestKb)} of {gb(use.memoryKb)} GB
              </Fact>
            ) : null}
            {use ? (
              <Fact label="Server's disk, used">
                {gb(use.diskBeforeKb)} GB before, {gb(use.diskAfterKb)} GB after
              </Fact>
            ) : null}
          </Box>
          {failure?.lines.length ? (
            <Box>
              <Heading>Error</Heading>
              <Box component="pre" sx={CODE_BOX}>
                {failure.lines.join("\n")}
              </Box>
            </Box>
          ) : null}
          {record?.steps.some((s) => s.at) ? (
            <Box>
              <Heading>Steps</Heading>
              <Box sx={{ display: "grid", gridTemplateColumns: "auto minmax(0, 1fr) auto", columnGap: 1.5, rowGap: 0.5 }}>
                {record.steps.map((s, i) => (
                  <Fragment key={i}>
                    <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }}>
                      {s.at ? clock(s.at) : ""}
                    </Typography>
                    <Typography variant="body2" sx={{ overflowWrap: "anywhere" }}>
                      {s.name.replace(/…$/, "")}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                      {s.seconds !== null ? took(s.seconds) : ""}
                    </Typography>
                  </Fragment>
                ))}
              </Box>
            </Box>
          ) : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
          {log !== null ? (
            <Box>
              <Heading>Whole log</Heading>
              <Box component="pre" sx={{ ...CODE_BOX, maxHeight: "60vh", overflow: "auto" }}>
                {log}
              </Box>
            </Box>
          ) : record ? (
            <Button variant="outlined" size="small" sx={{ alignSelf: "flex-start" }} onClick={() => void showLog()}>
              Show whole log ({record.lines} lines)
            </Button>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <DownloadLogs />
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Every log in one file. The same button here and in the window of a failed update. */
function DownloadLogs() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      saveBlob(await api.downloadLogs());
    } catch (err) {
      setError(err instanceof Error ? err.message : "The logs could not be downloaded");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error ? (
        <Typography variant="body2" color="error">
          {error}
        </Typography>
      ) : null}
      <Button variant="outlined" disabled={busy} onClick={() => void run()}>
        Download logs
      </Button>
    </>
  );
}

/** One line: time, a light, what it says, and a button when there is more to read. */
function Line({ time, tone, children, action }: { time: string; tone: "good" | "warn" | "bad"; children: ReactNode; action?: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "minmax(0, 1fr) auto", sm: "120px minmax(0, 1fr) auto" }, columnGap: 1.5, alignItems: "center", px: 1.5, py: 1, "& + &": { borderTop: 1, borderColor: "divider" } }}>
      <Typography variant="body2" color="text.secondary" sx={{ gridColumn: { xs: "1 / -1", sm: "auto" }, fontVariantNumeric: "tabular-nums" }}>
        {time}
      </Typography>
      <Box sx={{ display: "flex", alignItems: "baseline", minWidth: 0 }}>
        <Light tone={tone} />
        <Box sx={{ minWidth: 0 }}>{children}</Box>
      </Box>
      <Box>{action}</Box>
    </Box>
  );
}

/**
 * Settings → System → Logs: how each update went, and the errors and warnings of every part of Nexternel,
 * the newest first. Kept 30 days, also through updates (apps/api/src/system/log-keeper.ts).
 */
export function LogsSection() {
  const [part, setPart] = useState("");
  const [data, setData] = useState<SystemLogs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [update, setUpdate] = useState<UpdateRecord | null>(null);
  const [entry, setEntry] = useState<PartLogEntry | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.systemLogs({ part }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the logs");
    }
  }, [part]);
  useEffect(() => void load(), [load]);

  async function older() {
    const last = data?.entries.at(-1);
    if (!last) return;
    try {
      const next = await api.systemLogs({ part, before: last.lastAt });
      setData((d) => (d ? { ...d, entries: [...d.entries, ...next.entries], more: next.more } : next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the logs");
    }
  }

  if (!data) return error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24} />;
  return (
    <Stack spacing={3}>
      {error ? <Alert severity="error">{error}</Alert> : null}
      <Stack spacing={1.5}>
        <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Typography variant="h6">Updates</Typography>
          <DownloadLogs />
        </Box>
        {data.updates.length ? (
          <Paper variant="inset">
            {data.updates.map((u) => (
              <Line
                key={u.endedAt}
                time={when(u.endedAt)}
                tone={u.ok ? "good" : "bad"}
                action={
                  <Button variant="outlined" size="small" onClick={() => setUpdate(u)}>
                    Details
                  </Button>
                }
              >
                <Typography variant="body1">
                  {u.from ? `${u.from} → ` : ""}
                  {u.to}: {u.ok ? "installed" : "did not finish"}
                  {u.seconds !== null ? (
                    <Typography component="span" variant="body2" color="text.secondary">
                      {" "}
                      took {took(u.seconds)}
                    </Typography>
                  ) : null}
                </Typography>
                {u.failure ? (
                  <Typography variant="body2" color="text.secondary">
                    {u.failure.reason}
                  </Typography>
                ) : null}
              </Line>
            ))}
          </Paper>
        ) : (
          <Typography variant="body2" color="text.secondary">
            None yet
          </Typography>
        )}
      </Stack>

      <Stack spacing={1.5}>
        <Typography variant="h6">Errors, last 30 days</Typography>
        {data.parts.length > 1 ? (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap role="group" aria-label="Show">
            {[{ id: "", name: "Everything" }, ...data.parts].map((p) => (
              <Chip key={p.id} label={p.name} clickable color={part === p.id ? "primary" : "default"} variant={part === p.id ? "filled" : "outlined"} onClick={() => setPart(p.id)} />
            ))}
          </Stack>
        ) : null}
        {data.entries.length ? (
          <Paper variant="inset">
            {data.entries.map((e) => (
              <Line
                key={e.id}
                time={when(e.lastAt)}
                tone={e.level === "error" && !/^Another part/.test(e.meaning ?? "") ? "bad" : "warn"}
                action={
                  <Button variant="outlined" size="small" onClick={() => setEntry(e)}>
                    Details
                  </Button>
                }
              >
                <Typography variant="body1">
                  {e.partName}
                  {e.times > 1 ? (
                    <Typography component="span" variant="body2" color="text.secondary">
                      {" "}
                      {e.times} times
                    </Typography>
                  ) : null}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                  {e.meaning ?? e.text}
                </Typography>
              </Line>
            ))}
          </Paper>
        ) : (
          <Typography variant="body2" color="text.secondary">
            None
          </Typography>
        )}
        {data.more ? (
          <Button variant="outlined" onClick={() => void older()} sx={{ alignSelf: "flex-start" }}>
            Show older
          </Button>
        ) : null}
      </Stack>

      {update ? <UpdateWindow open onClose={() => setUpdate(null)} to={update.to} failure={update.failure} endedAt={update.endedAt} record={update} /> : null}
      <Dialog open={entry !== null} onClose={() => setEntry(null)} maxWidth="md" fullWidth>
        <DialogTitle>{entry?.partName}</DialogTitle>
        <DialogContent>
          {entry ? (
            <Stack spacing={1.5}>
              {entry.meaning ? <Fact label="Meaning">{entry.meaning}</Fact> : null}
              <Fact label="Kind">{entry.level === "error" ? "Error" : "Warning"}</Fact>
              <Fact label="Time">{entry.times > 1 ? `${when(entry.firstAt)} to ${when(entry.lastAt)}, ${entry.times} times` : when(entry.lastAt)}</Fact>
              <Box>
                <Typography variant="caption" color="text.secondary" component="div" sx={{ mb: 0.5 }}>
                  Message
                </Typography>
                <Box component="pre" sx={CODE_BOX}>
                  {entry.text}
                </Box>
              </Box>
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEntry(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
