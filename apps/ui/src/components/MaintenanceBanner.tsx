import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router-dom";
import { Alert, Button, CircularProgress } from "@mui/material";
import { api, type Maintenance } from "../api";
import { APP_VERSION } from "../version";
import { linesDownSince, onLineChange } from "../lib/live-line";

const POLL_MS = 10_000;
const POLL_ACTIVE_MS = 5_000;
/** A line that comes straight back (a short blip, a reconnect) shows no message. */
export const LINE_GRACE_MS = 5_000;

/** True once this screen's live lines have not heard Nexternel for LINE_GRACE_MS. */
function useCannotReach(): boolean {
  const since = useSyncExternalStore(onLineChange, linesDownSince, linesDownSince);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (since === null) return undefined;
    const left = since + LINE_GRACE_MS - Date.now();
    if (left <= 0) return undefined;
    const timer = window.setTimeout(() => setTick((n) => n + 1), left);
    return () => window.clearTimeout(timer);
  }, [since]);
  return since !== null && Date.now() - since >= LINE_GRACE_MS;
}

/**
 * Shown to everyone while Nexternel is in maintenance mode (updating or restoring a backup):
 * changes are paused. When an update finishes, offers to reload the page on the new version.
 * Also shown on every screen that has lost its line to Nexternel (Wi-Fi gone, server off): it
 * keeps trying, and the message goes as soon as the screen is up to date again.
 */
export function MaintenanceBanner() {
  const [state, setState] = useState<Maintenance | null>(null);
  const cannotReach = useCannotReach();
  const [unreachable, setUnreachable] = useState(false);
  const [newVersion, setNewVersion] = useState<string | null>(null);
  const wasActive = useRef(false);
  const location = useLocation();
  /** Settings → System → Overview shows an update in its own Updates row, so the message here would only push the page down. */
  const onUpdatesPage = /\/settings\/system\/?$/.test(location.pathname) && !new URLSearchParams(location.search).get("tab");

  const load = useCallback(async () => {
    try {
      const m = await api.maintenance();
      setUnreachable(false);
      setState(m);
      if (wasActive.current && !m.active) {
        // Maintenance just ended: if Nexternel was updated, this page is the old version.
        const health = await api.health().catch(() => null);
        if (health && health.version !== APP_VERSION) setNewVersion(health.version);
      }
      wasActive.current = m.active;
    } catch {
      // During an update Nexternel restarts and cannot answer for a moment.
      if (wasActive.current) setUnreachable(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const onEvent = () => void load();
    window.addEventListener("nexternel:maintenance", onEvent);
    return () => window.removeEventListener("nexternel:maintenance", onEvent);
  }, [load]);

  const active = Boolean(state?.active) || unreachable;
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, active ? POLL_ACTIVE_MS : POLL_MS);
    return () => clearInterval(timer);
  }, [load, active]);

  // Settings → System → Overview shows updates in its own row (but not a restore).
  const hideHere = onUpdatesPage && state?.reason !== "restore";
  if (newVersion && !hideHere) {
    return (
      <Alert severity="success">
        Nexternel was updated to {newVersion}.{" "}
        {/* The button sits with its sentence, not at the far edge of the screen. */}
        <Button size="small" variant="outlined" color="inherit" sx={{ ml: 1, py: 0 }} onClick={() => window.location.reload()}>
          Reload the page
        </Button>
      </Alert>
    );
  }
  if (!active) {
    if (!cannotReach) return null;
    return (
      <Alert severity="warning" icon={<CircularProgress size={18} color="inherit" />}>
        Can’t reach Nexternel right now.
      </Alert>
    );
  }
  if (hideHere) return null;
  const what = unreachable
    ? "Updating: Nexternel is restarting."
    : state?.reason === "restore"
      ? "Restoring a backup."
      : `Updating${state?.detail ? ` to ${state.detail}` : ""}.`;
  return (
    <Alert severity="warning" icon={<CircularProgress size={18} color="inherit" />}>
      {what} Changes wait until it finishes. Lights and switches keep working.
    </Alert>
  );
}
