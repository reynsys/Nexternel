/**
 * What the radio is playing, and where. Every screen's sound passes through Nexternel, so Nexternel
 * knows each one while it plays: the station, the screen's name and since when. Every Radio panel
 * shows this list, so a screen that is not playing can still say where the radio is on, and stop it.
 *
 * A "play" is one press of Play on one screen; it keeps its id when the sound drops and is fetched
 * again. A play stopped from another screen is remembered for a while, so the screen that played
 * it does not start it again by itself.
 */
import { publishChange } from "../live/changes.js";

export type RadioPlay = {
  id: string;
  /** The screen's own name, or a plain one made from its browser ("Chrome on Android"). */
  screen: string;
  station: { uuid: string; name: string };
  since: string;
};

type Entry = RadioPlay & { close: () => void; streams: number };

export const PLAY_ID = /^[A-Za-z0-9-]{8,64}$/;
export const SCREEN_NAME_MAX = 40;
const STOPPED_KEEP_MS = 60_000;

const plays = new Map<string, Entry>();
const stopped = new Map<string, number>();

function announce() {
  publishChange("radio-playing");
}

function forgetOldStops(now = Date.now()) {
  for (const [id, at] of stopped) if (now - at > STOPPED_KEEP_MS) stopped.delete(id);
}

/** Was this play stopped from another screen (so it must not start again)? */
export function wasStopped(id: string): boolean {
  forgetOldStops();
  return stopped.has(id);
}

/**
 * A screen started sending this play's sound. Returns what to call when that sound ends.
 * A new stream for the same play (after a drop) replaces the old one without a gap in the list.
 */
export function startPlay(play: Omit<RadioPlay, "since">, close: () => void): () => void {
  const before = plays.get(play.id);
  const entry: Entry = {
    ...play,
    since: before && before.station.uuid === play.station.uuid ? before.since : new Date().toISOString(),
    close,
    streams: (before?.streams ?? 0) + 1,
  };
  plays.set(play.id, entry);
  if (!before || before.station.uuid !== play.station.uuid || before.screen !== play.screen) announce();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    const now = plays.get(play.id);
    if (!now) return;
    now.streams -= 1;
    if (now.close === close) now.close = () => undefined;
    if (now.streams <= 0) {
      plays.delete(play.id);
      announce();
    }
  };
}

/** Everything playing now, oldest first. */
export function playingNow(): RadioPlay[] {
  return [...plays.values()]
    .map(({ id, screen, station, since }) => ({ id, screen, station, since }))
    .sort((a, b) => a.since.localeCompare(b.since));
}

/** Plays stopped from another screen in the last minute (so their screens stop too). */
export function recentlyStopped(): string[] {
  forgetOldStops();
  return [...stopped.keys()];
}

/** Stops a play from another screen. False when it is no longer playing. */
export function stopPlay(id: string): boolean {
  const entry = plays.get(id);
  forgetOldStops();
  stopped.set(id, Date.now());
  if (!entry) return false;
  plays.delete(id);
  entry.close();
  announce();
  return true;
}

/** For tests. */
export const __testing = {
  reset() {
    plays.clear();
    stopped.clear();
  },
};
