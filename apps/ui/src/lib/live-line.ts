/**
 * Whether this screen's live lines to Nexternel are working (see connectLiveSocket in api.ts).
 * A screen keeps one or two lines open (changes, readings); each says when it goes down and when
 * Nexternel answers it again, on the line itself or by an ordinary request. The top message (MaintenanceBanner) shows "Can't reach Nexternel right now."
 * once a line has been down for a while.
 */
const downSince = new Map<object, number>();
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

/** A line stopped hearing Nexternel (closed, no answer, or could not connect). Keeps the first time. */
export function markLineDown(line: object, at = Date.now()): void {
  if (downSince.has(line)) return;
  downSince.set(line, at);
  notify();
}

/** A line hears Nexternel again, or was closed on purpose (signed out, page left). */
export function markLineUp(line: object): void {
  if (!downSince.delete(line)) return;
  notify();
}

/** Since when the longest-down line has been down; null while every line works. */
export function linesDownSince(): number | null {
  let first: number | null = null;
  for (const at of downSince.values()) if (first === null || at < first) first = at;
  return first;
}

export function onLineChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
