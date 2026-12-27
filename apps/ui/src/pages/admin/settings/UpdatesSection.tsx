import { CODE_TEXT } from "../../../lib/appearance/type";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { api, type UpdateStatus } from "../../../api";
import { useConfirm } from "../../../components/confirm";
import { useShellAuth } from "../../../skins/useShellAuth";
import { usePoll } from "../../../lib/usePanelPoll";
import { downloadTextFile } from "../../../lib/copyText";
import { hasPermission } from "../../../lib/permissions";
import { ButtonRow } from "../../../components/ButtonRow";
import { Tile, when, type Tone } from "./system-parts";

/** While nothing is happening the page asks now and then, so an update started on another screen shows here too. */
const QUIET_MS = 15_000;
const BUSY_MS = 5_000;

/** Release notes: "- " lines become bullets; "**text**" is shown bold. */
function Notes({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim() && !/^Update with:/i.test(l.trim()));
  return (
    <Stack spacing={0.5}>
      {lines.map((l, i) => {
        const indent = /^\s{2,}[-*]/.test(l) ? 4 : /^\s*[-*]/.test(l) ? 2 : 0;
        const clean = l.replace(/^\s*[-*]\s+/, "");
        const parts = clean.split(/\*\*(.+?)\*\*/g);
        return (
          <Typography key={i} variant="body2" sx={{ pl: indent, textIndent: indent ? "-0.9em" : 0 }}>
            {indent ? "• " : ""}
            {parts.map((p, j) => (j % 2 ? <strong key={j}>{p}</strong> : p))}
          </Typography>
        );
      })}
    </Stack>
  );
}

/** One fact about an update that did not finish: what it is, and under it what it says. */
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

/** A link inside a tile that opens a window. */
function OpenLink({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <Link component="button" type="button" variant="body2" onClick={onClick} sx={{ mr: 1.5, verticalAlign: "baseline" }}>
      {children}
    </Link>
  );
}

/**
 * Settings → System → Overview: Updates. One steady row: Installed, Newest, Last checked, Status, and the two
 * buttons always in the same place. Everything that happens (checking, ready, updating, did not finish) shows
 * in the Status tile; notes and details open in a window, so nothing on the page moves.
 */
export function UpdatesSection() {
  const { confirm } = useConfirm();
  const { isAdmin, permissions } = useShellAuth();
  const canManage = hasPermission(permissions, "manageUsers", Boolean(isAdmin));
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState<"check" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [window_, setWindow] = useState<"notes" | "log" | null>(null);
  const [logError, setLogError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
  const target = useRef<string | null>(null);

  const load = useCallback(async () => {
    const s = await api.updateStatus();
    setStatus(s);
    return s;
  }, []);

  // While updating, Nexternel restarts: keep asking until the new version answers, then reload.
  const updating = status?.run.state === "updating" || restarting;
  usePoll(
    async () => {
      try {
        if (updating) {
          const health = await api.health();
          if (target.current && health.version === target.current) {
            window.location.reload();
            return;
          }
        }
        const s = await load();
        if (!status) setError(null);
        if (s.run.state !== "updating") setRestarting(false);
      } catch (err) {
        if (updating) setRestarting(true); // Nexternel is restarting; keep waiting
        else if (!status) setError(err instanceof Error ? err.message : "Could not load update information");
        throw err;
      }
    },
    updating ? BUSY_MS : QUIET_MS,
    { whenHidden: updating }
  );

  async function run(kind: "check" | "start", action: () => Promise<UpdateStatus>) {
    setBusy(kind);
    setError(null);
    try {
      setStatus(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(null);
    }
  }

  async function downloadLogs() {
    setLogError(null);
    try {
      downloadTextFile("nexternel-update-logs.txt", await api.updateLogs());
    } catch (err) {
      setLogError(err instanceof Error ? err.message : "The logs could not be downloaded");
    }
  }

  async function install() {
    const version = status?.latest?.version;
    if (!version) return;
    const ok = await confirm({
      title: `Update to ${version}?`,
      message:
        "Nexternel is unavailable for a few minutes. Settings, devices and dashboards are kept; if anything goes wrong, " +
        "the previous version comes back by itself.",
      confirmLabel: "Update now",
      destructive: false,
    });
    if (!ok) return;
    target.current = version;
    // One press: the server downloads the new version first when needed, then installs it.
    await run("start", api.startUpdate);
    // Screens elsewhere show the maintenance message straight away.
    window.dispatchEvent(new Event("nexternel:maintenance"));
  }

  if (!status) {
    return (
      <Box>
        <Typography variant="h6" gutterBottom>
          Updates
        </Typography>
        {error ? <Alert severity="error">{error}</Alert> : <CircularProgress size={24} />}
      </Box>
    );
  }

  const latest = status.latest;
  const r = status.run;
  if (r.target) target.current = r.target;
  const hasLog = Boolean(r.log) && (updating || r.state === "failed" || r.state === "succeeded");
  const notesLink = status.updateAvailable && latest?.notes ? <OpenLink onClick={() => setWindow("notes")}>What is new</OpenLink> : null;
  const logLink = hasLog ? <OpenLink onClick={() => setWindow("log")}>Details</OpenLink> : null;

  /** The Status tile: one short value with a light, and a line under it. */
  let tone: Tone = "off";
  let value: string;
  let sub: ReactNode = null;
  let bar = false;
  if (updating) {
    tone = "warn";
    value = `Updating to ${target.current ?? "the new version"}`;
    sub = restarting ? "Nexternel is restarting" : r.step ?? "Starting";
    bar = true;
  } else if (busy === "check") {
    value = "Checking…";
  } else if (error) {
    tone = "bad";
    value = "Did not work";
    sub = error;
  } else if (status.lastCheckError) {
    tone = "warn";
    value = "Could not check";
    sub = status.lastCheckError;
  } else if (r.state === "failed") {
    tone = "bad";
    value = "Update did not finish";
    // The link first: the line is cut off at its end when the tile is narrow.
    sub = <>{logLink}{r.target ? `${r.target}: ` : ""}previous version is back.</>;
  } else if (status.updateAvailable && latest) {
    tone = "warn";
    value = `${latest.version} ready to install`;
    sub = status.canUpdate ? notesLink : <>{notesLink}Updating from here is switched off on this server.</>;
  } else if (status.lastCheckedAt) {
    tone = "good";
    value = "Up to date";
    sub = logLink;
  } else {
    value = "Not checked yet";
  }

  const installedSub = r.state === "succeeded" && r.startedAt && r.target === status.current ? `Installed ${when(r.startedAt)}` : undefined;
  const canInstall = status.updateAvailable && Boolean(latest) && status.canUpdate && !updating && busy === null;

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Updates
      </Typography>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: canManage ? "1fr 1fr 1fr 1.4fr auto" : "1fr 1fr 1fr 1.4fr" },
          gap: 1.5,
          alignItems: "stretch",
        }}
      >
        <Tile label="Installed" value={`Nexternel ${status.current}`} sub={installedSub} />
        <Tile label="Newest" value={status.updateAvailable && latest ? latest.version : status.lastCheckedAt ? status.current : "Not checked yet"} />
        <Tile label="Last checked" value={status.lastCheckedAt ? when(status.lastCheckedAt) : "Not yet"} sub={`Every night at ${status.nightlyCheck}`} />
        <Tile
          label="Status"
          tone={tone}
          value={value}
          sub={
            sub ? (
              // One line, so the row never grows; the whole text shows on pointing at it.
              <Box component="span" title={typeof sub === "string" ? sub : undefined} sx={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {sub}
              </Box>
            ) : undefined
          }
        >
          {/* The bar's place is kept in every state, so the row keeps its height when an update starts. */}
          <LinearProgress sx={{ mt: 0.75, visibility: bar ? "visible" : "hidden" }} />
        </Tile>
        {canManage ? (
          <ButtonRow direction="column" alignItems="stretch" justifyContent="center" flexWrap="nowrap" sx={{ minWidth: 190 }}>
            <Button variant="outlined" fullWidth disabled={busy !== null || updating} onClick={() => void run("check", api.checkForUpdate)}>
              Check for updates
            </Button>
            <Button variant="contained" fullWidth disabled={!canInstall} onClick={() => void install()}>
              Install update
            </Button>
          </ButtonRow>
        ) : null}
      </Box>

      <Dialog open={window_ === "notes"} onClose={() => setWindow(null)} maxWidth="sm" fullWidth>
        <DialogTitle>What is new in {latest?.version}</DialogTitle>
        <DialogContent>{latest?.notes ? <Notes text={latest.notes} /> : null}</DialogContent>
        <DialogActions>
          <Button onClick={() => setWindow(null)}>Close</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={window_ === "log"} onClose={() => setWindow(null)} maxWidth="md" fullWidth>
        <DialogTitle>{r.failure ? `Update to ${r.target} did not finish` : `Update to ${r.target ?? status.current}: details`}</DialogTitle>
        <DialogContent>
          {r.failure ? (
            <Stack spacing={1.5} sx={{ mb: 1.5 }}>
              <Fact label="Reason">{r.failure.reason}</Fact>
              {r.failure.step ? <Fact label="Stopped at">{r.failure.step.replace(/…$/, "")}</Fact> : null}
              {r.endedAt ? <Fact label="Time">{when(r.endedAt)}</Fact> : null}
              <Fact label="Running now">Nexternel {status.current}</Fact>
              {r.failure.lines.length ? <Typography variant="caption" color="text.secondary">Error</Typography> : null}
            </Stack>
          ) : null}
          <Box component="pre" sx={{ m: 0, p: 1.5, borderRadius: 1, bgcolor: "action.hover", ...CODE_TEXT, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {r.failure ? r.failure.lines.join("\n") : r.log}
          </Box>
          {logError ? <Alert severity="error" sx={{ mt: 1.5 }}>{logError}</Alert> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void downloadLogs()}>Download logs</Button>
          <Button onClick={() => setWindow(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
