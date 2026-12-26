import { useEffect, useRef, useState } from "react";

/** After a failed load, try again soon (doubling up to the normal interval), not a whole interval later. */
const FIRST_RETRY_MS = 15_000;

type PollOptions = {
  /** False: nothing is loaded. */
  enabled?: boolean;
  /** Keep loading while this page is not on screen (otherwise it waits, and loads at once when it is back). */
  whenHidden?: boolean;
};

/**
 * Loads now and then every `intervalMs`, sooner after a failure (`load` must reject when it fails), and
 * straight away when the page is back on screen or the network returns. The one timer for everything
 * that asks Nexternel again and again.
 */
export function usePoll(load: () => Promise<unknown>, intervalMs: number, { enabled = true, whenHidden = false }: PollOptions = {}, deps: readonly unknown[] = []): void {
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    let timer: number | undefined;
    let retryMs = FIRST_RETRY_MS;
    /** Only the newest load sets the next timer: waking during a load must not leave two running. */
    let newest = 0;

    async function run() {
      window.clearTimeout(timer);
      const mine = ++newest;
      let next = intervalMs;
      try {
        await loadRef.current();
        retryMs = FIRST_RETRY_MS;
      } catch {
        next = Math.min(retryMs, intervalMs);
        retryMs = Math.min(retryMs * 2, intervalMs);
      }
      if (!cancelled && mine === newest) timer = window.setTimeout(turn, next);
    }
    // Not on screen: stop here; coming back loads at once.
    const turn = () => {
      if (whenHidden || document.visibilityState === "visible") void run();
    };
    const wake = () => {
      if (document.visibilityState === "visible") void run();
    };
    void run();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, enabled, whenHidden, ...deps]);
}

/**
 * Data a panel fetches on a timer (weather, system information, devices). Keeps the last good
 * data when a fetch fails, retries quickly after a failure, and fetches again as soon as the
 * screen wakes or the network comes back, so a server restart or Wi-Fi blip heals by itself.
 * `error` is a plain sentence, set only while there is no data to show.
 */
export function usePanelPoll<T>(
  load: () => Promise<T>,
  intervalMs: number,
  deps: readonly unknown[] = [],
  options: PollOptions = { whenHidden: true }
): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const turn = useRef(0);
  const settled = useRef(0);
  // Answers to a question no longer asked (other deps, or the panel gone) are left out.
  useEffect(() => () => void (settled.current = ++turn.current), deps); // eslint-disable-line react-hooks/exhaustive-deps
  usePoll(
    async () => {
      const mine = ++turn.current;
      try {
        const res = await load();
        if (mine < settled.current) return;
        settled.current = mine;
        setData(res);
        setFailed(null);
      } catch (err) {
        if (mine >= settled.current) setFailed(err instanceof Error && err.message ? err.message : "Not available right now");
        throw err;
      }
    },
    intervalMs,
    options,
    deps
  );
  return { data, error: data === null ? failed : null };
}
