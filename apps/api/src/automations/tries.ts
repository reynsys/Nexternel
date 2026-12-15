/** Switching something nobody is waiting for: tried again when the device does not answer (automations and timers). */
export const TRIES = 3;
const TRY_AGAIN_MS = [3_000, 10_000];
/** Turning off got no answer: tried again every minute, for a day. */
export const OFF_AGAIN_MS = 60_000;
export const OFF_AGAIN_FOR_MS = 24 * 3_600_000;

/** Gives null when the device confirmed it, else why not. */
export async function tryTimes(act: () => Promise<void>, wait: (ms: number) => Promise<void>, tries = TRIES): Promise<string | null> {
  let problem = "";
  for (let n = 0; n < tries; n++) {
    if (n) await wait(TRY_AGAIN_MS[n - 1]!);
    try {
      await act();
      return null;
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
    }
  }
  return `${problem.replace(/\.$/, "")}${tries > 1 ? `. Tried ${tries} times` : ""}`;
}
