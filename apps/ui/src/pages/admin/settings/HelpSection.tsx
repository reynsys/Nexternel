import { CODE_TEXT } from "../../../lib/appearance/type";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";
import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from "@mui/material";
import { api, getStoredAccessToken, type LivePipelineDiagnostics, type ServerDiagnostics } from "../../../api";
import { buildClientSnapshot } from "../../../diagnostics/buildClientSnapshot";
import { clearDiagnosticErrors, getDiagnosticErrors, type DiagnosticErrorEvent } from "../../../diagnostics/errorRing";
import { formatDiagnosticsReport, type AuthExtras } from "../../../diagnostics/formatReport";
import { copyTextToClipboard, downloadTextFile } from "../../../lib/copyText";
import { hasPermission } from "../../../lib/permissions";
import { useShellAuth } from "../../../skins/useShellAuth";
import { DeviceCheckResult } from "./SystemDiagnosticsSection";
import { Rows, type Row } from "./system-parts";

/** The user guide on the website (release/public/docs/guide.html). */
const GUIDE_PAGE = "https://www.nexternel.com/guide";
const LISTEN_MS = 30_000;
const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The support report: this Nexternel and this browser, as one text. */
async function buildReport(): Promise<string> {
  let server: ServerDiagnostics | { error: string } | null = null;
  try {
    server = await api.diagnostics();
  } catch (err) {
    server = { error: err instanceof Error ? err.message : String(err) };
  }
  let auth: AuthExtras | null = null;
  if (getStoredAccessToken()) {
    try {
      const [me, caps] = await Promise.all([api.me(), api.capabilities()]);
      auth = { meUsername: me.user.username, capabilitiesCount: caps.capabilities.length };
    } catch (err) {
      auth = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return formatDiagnosticsReport(buildClientSnapshot(), server, auth);
}

/** A short result under a row: green when it worked, red when not. */
function Result({ r, onClose }: { r: { ok: boolean; text: string } | null; onClose: () => void }) {
  return r ? (
    <Alert severity={r.ok ? "success" : "error"} onClose={onClose}>
      {r.text}
    </Alert>
  ) : null;
}

/**
 * Settings → System → Help & troubleshooting: one row per tool, each saying what it does and what it acts on,
 * with its buttons on the right and its result under it.
 */
export function HelpSection() {
  const { permissions, isAdmin } = useShellAuth();
  const canManage = hasPermission(permissions ?? null, "manageUsers", Boolean(isAdmin));

  const [report, setReport] = useState<string | null>(null);
  const [reportResult, setReportResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [reportBusy, setReportBusy] = useState(false);

  const [errors, setErrors] = useState<DiagnosticErrorEvent[]>(() => getDiagnosticErrors());

  const [check, setCheck] = useState<LivePipelineDiagnostics | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [listenUntil, setListenUntil] = useState<Date | null>(null);
  const [listenError, setListenError] = useState<string | null>(null);

  const [restartBusy, setRestartBusy] = useState<"all" | "mqtt" | null>(null);
  const [restartResult, setRestartResult] = useState<{ which: "all" | "mqtt"; ok: boolean; text: string } | null>(null);

  // Errors happen while the page is open too: keep the list current.
  useEffect(() => {
    const t = setInterval(() => setErrors(getDiagnosticErrors()), 5_000);
    return () => clearInterval(t);
  }, []);

  async function reportAction(action: "show" | "copy" | "save") {
    setReportBusy(true);
    setReportResult(null);
    try {
      const text = await buildReport();
      if (action === "show") setReport(text);
      else if (action === "copy") {
        const r = await copyTextToClipboard(text);
        setReportResult(r.ok ? { ok: true, text: "Report copied." } : { ok: false, text: `Could not copy (${r.error}). Use Save as file.` });
      } else {
        downloadTextFile(`nexternel-report-${new Date().toISOString().replace(/[:.]/g, "-")}.txt`, text);
        setReportResult({ ok: true, text: "Report saved in this computer's Downloads." });
      }
    } finally {
      setReportBusy(false);
    }
  }

  const runCheck = useCallback(async () => {
    setCheckBusy(true);
    setCheckError(null);
    try {
      setCheck(await api.diagnosticsPipeline());
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : "Could not check the devices.");
      setCheck(null);
    } finally {
      setCheckBusy(false);
    }
  }, []);

  async function listen() {
    setListenError(null);
    try {
      await api.diagnosticsMqttSniff(LISTEN_MS);
      setListenUntil(new Date(Date.now() + LISTEN_MS));
    } catch (err) {
      setListenError(err instanceof Error ? err.message : "Could not listen to the messages.");
    }
  }
  // When the listening ends, check again so its finds show.
  useEffect(() => {
    if (!listenUntil) return;
    const t = setTimeout(() => {
      setListenUntil(null);
      void runCheck();
    }, Math.max(0, listenUntil.getTime() - Date.now()) + 1_000);
    return () => clearTimeout(t);
  }, [listenUntil, runCheck]);

  async function restart(which: "all" | "mqtt") {
    setRestartBusy(which);
    setRestartResult(null);
    try {
      await api.restartServices(which);
      setRestartResult({ which, ok: true, text: `Restarted at ${time(new Date())}.` });
    } catch (err) {
      if (which === "all") {
        // Nexternel restarts itself last, so the answer may never come: wait until it answers again.
        const until = Date.now() + 180_000;
        while (Date.now() < until) {
          await new Promise((r) => setTimeout(r, 3_000));
          if (await api.health().then(() => true, () => false)) {
            setRestartResult({ which, ok: true, text: `Restarted at ${time(new Date())}.` });
            setRestartBusy(null);
            return;
          }
        }
      }
      setRestartResult({ which, ok: false, text: err instanceof Error ? err.message : "Restart did not work." });
    } finally {
      setRestartBusy(null);
    }
  }

  const rows: Row[] = [
    {
      key: "guide",
      name: "Guide",
      what: "How to set up and use Nexternel, step by step. Needs the internet.",
      buttons: (
        <Button variant="outlined" href={GUIDE_PAGE} target="_blank" rel="noopener noreferrer" endIcon={<OpenInNewRoundedIcon />}>
          Open guide
        </Button>
      ),
    },
    {
      key: "report",
      name: "Report for support",
      what: "A short text about this Nexternel and this browser: version, devices online, errors. No passwords.",
      actsOn: ["This Nexternel", "This browser"],
      buttons: (
        <>
          <Button variant="outlined" disabled={reportBusy} onClick={() => void reportAction("show")}>
            Show
          </Button>
          <Button variant="outlined" disabled={reportBusy} onClick={() => void reportAction("copy")}>
            Copy
          </Button>
          <Button variant="outlined" disabled={reportBusy} onClick={() => void reportAction("save")}>
            Save as file
          </Button>
        </>
      ),
      below: reportResult ? <Result r={reportResult} onClose={() => setReportResult(null)} /> : undefined,
    },
    {
      key: "errors",
      name: "Errors in this browser",
      what: (
        <>
          <Typography variant="body2">Errors since Nexternel was opened in this browser tab (the last 30). They go into the report.</Typography>
          <Box sx={{ mt: 0.75, p: 1, borderRadius: 1, bgcolor: "action.hover", maxHeight: 160, overflow: "auto", ...CODE_TEXT }}>
            {errors.length === 0
              ? "None"
              : errors.map((e, i) => (
                  <div key={i}>
                    {time(new Date(e.at))} {e.message}
                  </div>
                ))}
          </Box>
        </>
      ),
      actsOn: ["This browser"],
      buttons: (
        <Button
          variant="outlined"
          disabled={errors.length === 0}
          onClick={() => {
            clearDiagnosticErrors();
            setErrors([]);
          }}
        >
          Clear
        </Button>
      ),
    },
    {
      key: "check",
      name: "Check devices",
      what: "Shows which devices sent messages since Nexternel started, and which are silent. Changes nothing.",
      actsOn: ["All devices"],
      buttons: (
        <Button variant="outlined" disabled={checkBusy || listenUntil !== null} onClick={() => void runCheck()}>
          Check devices
        </Button>
      ),
      below:
        check || checkError ? (
          <Stack spacing={1}>
            {checkError ? <Alert severity="error">{checkError}</Alert> : null}
            {check ? <DeviceCheckResult report={check} /> : null}
          </Stack>
        ) : undefined,
    },
    ...(canManage
      ? [
          {
            key: "listen",
            name: "Listen to all messages",
            what: "Listens to every device message for 30 seconds, also from devices Nexternel does not know, then checks the devices again. Changes nothing.",
            actsOn: ["All devices"],
            buttons: (
              <Button variant="outlined" disabled={listenUntil !== null} onClick={() => void listen()}>
                Listen 30 seconds
              </Button>
            ),
            below: listenUntil ? (
              <Alert severity="info">Listening until {time(listenUntil)}, then the devices are checked again.</Alert>
            ) : listenError ? (
              <Alert severity="error" onClose={() => setListenError(null)}>
                {listenError}
              </Alert>
            ) : undefined,
          },
          {
            key: "restart-all",
            name: "Restart Nexternel",
            what: "Restarts Nexternel's programs: Nexternel, device messages and the Nexternel Anywhere link. The computer stays on; screens come back by themselves.",
            actsOn: ["Nexternel's programs"],
            buttons: (
              <Button variant="outlined" disabled={restartBusy !== null} onClick={() => void restart("all")}>
                Restart Nexternel
              </Button>
            ),
            below:
              restartBusy === "all" ? (
                <Alert severity="info">Restarting…</Alert>
              ) : restartResult?.which === "all" ? (
                <Result r={restartResult} onClose={() => setRestartResult(null)} />
              ) : undefined,
          },
          {
            key: "restart-mqtt",
            name: "Restart device messages",
            what: "Restarts only the message service all devices talk through. Devices connect again by themselves.",
            actsOn: ["Device messages"],
            buttons: (
              <Button variant="outlined" disabled={restartBusy !== null} onClick={() => void restart("mqtt")}>
                Restart device messages
              </Button>
            ),
            below:
              restartBusy === "mqtt" ? (
                <Alert severity="info">Restarting…</Alert>
              ) : restartResult?.which === "mqtt" ? (
                <Result r={restartResult} onClose={() => setRestartResult(null)} />
              ) : undefined,
          },
        ]
      : []),
  ];

  return (
    <Stack spacing={2}>
      <Typography variant="h6">Help &amp; troubleshooting</Typography>
      <Rows rows={rows} />
      <Dialog open={report !== null} onClose={() => setReport(null)} maxWidth="md" fullWidth>
        <DialogTitle>Report for support</DialogTitle>
        <DialogContent>
          <Box component="pre" sx={{ m: 0, p: 1.5, borderRadius: 1, bgcolor: "action.hover", ...CODE_TEXT, whiteSpace: "pre-wrap" }}>
            {report}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReport(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
