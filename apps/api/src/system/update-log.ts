/**
 * Reads the log of an update that did not finish: the step it stopped at, a reason in plain words,
 * and the lines that say what went wrong. The end of such a log is only the old version being put
 * back, so the useful part has to be looked for.
 */
export type UpdateFailure = { step: string | null; reason: string; lines: string[] };

/** From here on the log is about the previous version coming back. */
const PUTTING_BACK = /^==> The update failed\b/m;
const MAX_LINES = 12;

const REASONS: [RegExp, string][] = [
  [/no space left on device|disk quota exceeded/i, "The server's disk is full."],
  [
    /ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|temporary failure in name resolution|no such host|could not resolve host|tls handshake timeout|i\/o timeout|network is unreachable|curl: \(\d+\)/i,
    "The server could not download what the update needs. Check its internet connection, then try again.",
  ],
  [/toomanyrequests|too many requests|\b429\b/i, "The download service asked to wait. Try again in an hour."],
  [/out of memory|\bOOM\b|ENOMEM|signal: killed|exit code: 137/i, "The server ran out of memory during the update."],
  [/not a Nexternel release/i, "The download was not complete. Try again."],
  [/started but does not answer/i, "The new version started but did not answer."],
];

/** Docker's build marks at the start of a line: "#31 3.352 " or "3.353 ". */
const clean = (line: string) => line.replace(/^#\d+ /, "").replace(/^\d+\.\d+ /, "").trimEnd();

export function updateFailure(log: string): UpdateFailure {
  const before = log.split(PUTTING_BACK)[0] ?? "";
  const all = before.split("\n");
  const lastStep = all.reduce((at, l, i) => (l.startsWith("==> ") ? i : at), -1);
  const step = lastStep >= 0 ? all[lastStep]!.slice(4).trim() : null;
  const part = all
    .slice(lastStep + 1)
    .map(clean)
    .filter((l) => l.trim() && !/^UPDATE-EXIT/.test(l) && !/\bnpm notice\b|\bnpm warn\b/i.test(l));
  // The first errors are the cause; what follows them is mostly the same thing said again.
  const errors = [...new Set(part.filter((l) => /\berror\b|\bfailed\b|\bdenied\b|cannot |could not |no space left|timed? ?out|killed|^ ?X /i.test(l)))];
  const lines = errors.length ? errors.slice(0, MAX_LINES) : part.slice(-MAX_LINES);
  const text = errors.join("\n") || lines.join("\n");
  const known = REASONS.find(([rx]) => rx.test(text));
  const reason =
    known?.[1] ??
    (step?.startsWith("Rebuilding") ? "The new version could not be built on this server." : "The update stopped before it was finished.");
  return { step, reason, lines };
}
