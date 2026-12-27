/**
 * Reads the log of an update that did not finish: the step it stopped at, a reason in plain words,
 * and the lines that say what went wrong. The end of such a log is only the old version being put
 * back, so the useful part has to be looked for.
 */
/** What an update used: the whole computer, while it ran. */
export type UpdateUse = {
  cpuAverage: number | null;
  cpuHighest: number | null;
  memoryHighestKb: number | null;
  memoryKb: number;
  diskBeforeKb: number;
  diskAfterKb: number;
};
export type UpdateStep = { name: string; at: string | null; seconds: number | null };
export type UpdateRecord = {
  startedAt: string | null;
  seconds: number | null;
  steps: UpdateStep[];
  use: UpdateUse | null;
  /** How many lines the log has. */
  lines: number;
  from: string | null;
  to: string;
  ok: boolean;
  endedAt: string;
  failure: UpdateFailure | null;
};
export type UpdateFailure = { step: string | null; reason: string; lines: string[] };

/** From here on the log is about the previous version coming back. */
const PUTTING_BACK = /^==> The update failed\b/m;
const MAX_LINES = 12;

const REASONS: [RegExp, string][] = [
  [/no space left on device|disk quota exceeded/i, "The server's disk is full."],
  [
    /ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|temporary failure in name resolution|no such host|could not resolve host|tls handshake timeout|i\/o timeout|network is unreachable|connection refused|unexpected EOF|curl: \(\d+\)/i,
    "The server could not download what the update needs. Check its internet connection, then try again.",
  ],
  [/digest mismatch|failed to verify|unexpected commit digest|failed size validation/i, "The download was damaged. Try again."],
  [/toomanyrequests|too many requests|\b429\b/i, "The download service asked to wait. Try again in an hour."],
  [/out of memory|\bOOM\b|ENOMEM|signal: killed|exit code: 137/i, "The server ran out of memory during the update."],
  [/not a Nexternel release/i, "The download was not complete. Try again."],
  [/started but d(?:oes|id) not answer/i, "The new version started but did not answer."],
];

const STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) /;
/** The line's time, then Docker's build marks: "#31 3.352 " or "3.353 ". */
const clean = (line: string) => line.replace(STAMP, "").replace(/^#\d+ /, "").replace(/^\d+\.\d+ /, "").trimEnd();

export function updateFailure(log: string): UpdateFailure {
  const before = log.split(PUTTING_BACK)[0] ?? "";
  const all = before.split("\n");
  const lastStep = all.reduce((at, l, i) => (l.startsWith("==> ") ? i : at), -1);
  const step = lastStep >= 0 ? all[lastStep]!.slice(4).trim() : null;
  const part = all
    .slice(lastStep + 1)
    .map(clean)
    .filter((l) => l.trim() && !/^UPDATE-(?:EXIT|SUMMARY)|^\(step\)$/.test(l) && !/\bnpm notice\b|\bnpm warn\b/i.test(l));
  // The first errors are the cause; what follows them is mostly the same thing said again.
  const errors = [...new Set(part.filter((l) => /\berror\b|\bfailed\b|\bdenied\b|cannot |could not |no space left|timed? ?out|killed|did not answer|refused|unreachable|^ ?X /i.test(l)))];
  const lines = errors.length ? errors.slice(0, MAX_LINES) : part.slice(-MAX_LINES);
  const text = errors.join("\n") || lines.join("\n");
  const known = REASONS.find(([rx]) => rx.test(text));
  const reason =
    known?.[1] ??
    (step?.startsWith("Downloading") ? "The new version could not be downloaded. Try again later."
    : step?.startsWith("Starting") ? "The new version could not be started."
    : step?.startsWith("Rebuilding") ? "The new version could not be built on this server." // up to V5.22.1
    : "The update stopped before it was finished.");
  return { step, reason, lines };
}

function summaryOf(log: string): (UpdateUse & { began: number; ended: number }) | null {
  const raw = /^UPDATE-SUMMARY (\{.*\})$/m.exec(log)?.[1];
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as UpdateUse & { began: number; ended: number };
    return j.began > 0 && j.ended >= j.began ? j : null;
  } catch {
    return null;
  }
}

/** Each step, when it began and how long it took. Logs from before V5.22.1 have no times. */
function stepsOf(log: string, endedAt: string | null): UpdateStep[] {
  const lines = log.split("\n");
  const steps = lines.flatMap((l, i) =>
    l.startsWith("==> ") ? [{ name: l.slice(4).trim(), at: / \(step\)$/.test(lines[i + 1] ?? "") ? STAMP.exec(lines[i + 1]!)?.[1] ?? null : null }] : []
  );
  return steps.map((s, i) => {
    const next = steps[i + 1]?.at ?? (i === steps.length - 1 ? endedAt : null);
    return { ...s, seconds: s.at && next ? Math.max(0, Math.round((Date.parse(next) - Date.parse(s.at)) / 1000)) : null };
  });
}

/** The log for reading: every line with its time in front, also the steps, without the lines meant for Nexternel. */
export function readableLog(log: string): string {
  return log
    .trimEnd()
    .replace(/^(==> .*)\n(\S+Z) \(step\)$/gm, "$2 $1")
    .split("\n")
    .filter((l) => !l.startsWith("UPDATE-SUMMARY"))
    .join("\n");
}

/** One finished update from its log, or null while it is still running (or for a log that is not one). */
export function updateRecord(log: string, endedAt: string): UpdateRecord | null {
  const exit = /^UPDATE-EXIT (\d+)/m.exec(log)?.[1];
  const to = /^Updating to (V[\d.]+)/m.exec(log)?.[1] ?? /^==> Updating .* → (V[\d.]+)/m.exec(log)?.[1];
  if (!exit || !to) return null;
  const from = /^==> Updating (V[\d.]+) →/m.exec(log)?.[1] ?? null;
  const sum = summaryOf(log);
  return {
    from, to, ok: exit === "0", endedAt,
    startedAt: sum ? new Date(sum.began * 1000).toISOString() : null,
    seconds: sum ? sum.ended - sum.began : null,
    steps: stepsOf(log, sum ? new Date(sum.ended * 1000).toISOString() : null),
    use: sum,
    lines: readableLog(log).split("\n").length,
    failure: exit === "0" ? null : updateFailure(log),
  };
}
