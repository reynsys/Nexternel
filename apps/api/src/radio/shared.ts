/**
 * The home's radio: one radio, shown the same on every screen. Nexternel keeps what it plays, where
 * the sound comes out (the speaker: one open screen: Tablet, Phone or Computer), the volume, the sound
 * settings and the sleep timer. Any screen controls it; the speaker screen plays the sound and says
 * how it goes (playing, station not answering, waiting for a touch).
 *
 * Screens say every few seconds that they are open, so the "Play on" list shows
 * only screens that can play now.
 *
 * Station, volume, sound settings and the chosen speaker are kept in the database, so the radio
 * looks the same after Nexternel restarts (it is stopped then: the sound stopped with it).
 */
import { getPool } from "../db.js";
import { publishChange } from "../live/changes.js";
import { EQ_BANDS, EQ_LIMIT } from "./store.js";
import type { RadioStation } from "./directory.js";

export type RadioSound = {
  /** The equaliser setting chosen by name ("" = moved by hand). */
  preset: string;
  gains: number[];
  /** −1 (left) to 1 (right). */
  balance: number;
  night: boolean;
  fade: boolean;
  sameVolume: boolean;
};

export type RadioStatus = "stopped" | "starting" | "playing" | "problem" | "needsTouch" | "speakerGone";

export type SharedRadio = {
  station: RadioStation | null;
  status: RadioStatus;
  /** The screen the sound comes out of (null: none chosen yet). */
  speaker: string | null;
  /** When this station started playing. */
  since: string | null;
  /** 0 to 100. */
  volume: number;
  sound: RadioSound;
  /** When the sleep timer stops the radio. */
  sleepAt: string | null;
};

export type RadioScreen = {
  id: string;
  /** Tablet, Phone or Computer; numbered when there are several of a kind (Tablet 1, Tablet 2). */
  name: string;
};

export const SCREEN_ID = /^[A-Za-z0-9-]{8,64}$/;
/** Background tabs may call only once a minute: a screen counts as open for 90 s after it last said so. */
const HERE_FOR_MS = 90_000;

export const DEFAULT_SOUND: RadioSound = { preset: "Normal", gains: [0, 0, 0, 0, 0], balance: 0, night: false, fade: true, sameVolume: true };

let radio: SharedRadio = { station: null, status: "stopped", speaker: null, since: null, volume: 60, sound: { ...DEFAULT_SOUND, gains: [...DEFAULT_SOUND.gains] }, sleepAt: null };
let loaded = false;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;

export type ScreenKind = "Tablet" | "Phone" | "Computer";
type Seen = { id: string; kind: ScreenKind; firstSeen: number; at: number };

/** The kind of device a browser says it runs on (Android tablets leave out "Mobile"). */
export function screenKind(userAgent: string | undefined): ScreenKind {
  const ua = userAgent ?? "";
  if (/iPad|Tablet/i.test(ua)) return "Tablet";
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "Phone" : "Tablet";
  if (/iPhone|iPod|Mobile/i.test(ua)) return "Phone";
  return "Computer";
}
const screens = new Map<string, Seen>();
/** When the speaker was last asked to start: no answer within 20 s is said on every screen. */
let askedAt = 0;
const START_WAIT_MS = 20_000;

function announce() {
  publishChange("radio-state");
}

// ---- Kept in the database --------------------------------------------------------------------

export async function ensureRadioStateSchema(): Promise<void> {
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS radio_state (
      id          INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      state       JSONB NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function load(): Promise<void> {
  if (loaded) return;
  loaded = true;
  try {
    const r = await getPool().query<{ state: Partial<SharedRadio> }>(`SELECT state FROM radio_state WHERE id = 1`);
    const saved = r.rows[0]?.state;
    if (saved) {
      radio = {
        ...radio,
        station: saved.station && typeof saved.station === "object" && typeof saved.station.uuid === "string" ? saved.station : null,
        speaker: typeof saved.speaker === "string" && SCREEN_ID.test(saved.speaker) ? saved.speaker : null,
        volume: readVolume(saved.volume) ?? radio.volume,
        sound: readSound(saved.sound) ?? radio.sound,
      };
    }
  } catch {
    /* the table appears at the next start; until then the radio starts from the defaults */
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let persist = true;
function save() {
  if (!persist) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const { station, speaker, volume, sound } = radio;
    void getPool()
      .query(
        `INSERT INTO radio_state (id, state, updated_at) VALUES (1, $1, NOW())
         ON CONFLICT (id) DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()`,
        [JSON.stringify({ station, speaker, volume, sound })]
      )
      .catch(() => undefined);
  }, 1000);
}

// ---- Reading what screens send ----------------------------------------------------------------

export function readVolume(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(100, v))) : null;
}

export function readSound(v: unknown): RadioSound | null {
  if (!v || typeof v !== "object") return null;
  const s = v as Partial<RadioSound>;
  const gains = Array.isArray(s.gains) && s.gains.length === EQ_BANDS && s.gains.every((g) => typeof g === "number" && Number.isFinite(g))
    ? s.gains.map((g) => Math.round(Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, g)) * 10) / 10)
    : null;
  if (!gains) return null;
  return {
    preset: typeof s.preset === "string" ? s.preset.slice(0, 40) : "",
    gains,
    balance: typeof s.balance === "number" && Number.isFinite(s.balance) ? Math.max(-1, Math.min(1, s.balance)) : 0,
    night: s.night === true,
    fade: s.fade !== false,
    sameVolume: s.sameVolume !== false,
  };
}

// ---- Screens ----------------------------------------------------------------------------------

function forgetGone(now = Date.now()): boolean {
  let changed = false;
  for (const [id, s] of screens) {
    if (now - s.at > HERE_FOR_MS) {
      screens.delete(id);
      changed = true;
    }
  }
  if (radio.speaker && !screens.has(radio.speaker) && (radio.status === "playing" || radio.status === "starting" || radio.status === "needsTouch")) {
    radio = { ...radio, status: "speakerGone" };
    changed = true;
  } else if (radio.status === "starting" && now - askedAt > START_WAIT_MS) {
    // The speaker screen did not answer (asleep, or closed without saying so).
    radio = { ...radio, status: "speakerGone" };
    changed = true;
  }
  return changed;
}

/** Every open screen, named by its kind; several of a kind are numbered in the order they opened. */
export function openScreens(): RadioScreen[] {
  const list = [...screens.values()].sort((a, b) => a.firstSeen - b.firstSeen || a.id.localeCompare(b.id));
  const count = new Map<ScreenKind, number>();
  for (const s of list) count.set(s.kind, (count.get(s.kind) ?? 0) + 1);
  const seq = new Map<ScreenKind, number>();
  return list.map((s) => {
    const n = (seq.get(s.kind) ?? 0) + 1;
    seq.set(s.kind, n);
    return { id: s.id, name: (count.get(s.kind) ?? 0) > 1 ? `${s.kind} ${n}` : s.kind };
  });
}

/** A screen says it is open. */
export async function screenHere(id: string, userAgent: string | undefined): Promise<void> {
  await load();
  const before = screens.get(id);
  const now = Date.now();
  screens.set(id, { id, kind: screenKind(userAgent), firstSeen: before?.firstSeen ?? now, at: now });
  let changed = !before;
  if (radio.status === "speakerGone" && radio.speaker === id) {
    askedAt = Date.now();
    radio = { ...radio, status: "starting" };
    changed = true;
  }
  if (forgetGone() || changed) announce();
}

/** A screen is closing: it leaves the list at once (and the radio says its speaker is gone). */
export function screenGone(id: string): void {
  if (!screens.delete(id)) return;
  forgetGone();
  announce();
}

/** Called now and then, so a screen that closed leaves the list. */
export function tidyScreens(): void {
  if (forgetGone()) announce();
}

// ---- The radio --------------------------------------------------------------------------------

export async function radioState(): Promise<{ radio: SharedRadio; screens: RadioScreen[] }> {
  await load();
  forgetGone();
  return { radio, screens: openScreens() };
}

function set(patch: Partial<SharedRadio>) {
  if (patch.status === "starting") askedAt = Date.now();
  radio = { ...radio, ...patch };
  save();
  announce();
}

function clearSleep() {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
}

/** Play a station, on the chosen speaker (or on `fallback`, the screen that pressed Play, when none is open). */
export async function playStation(station: RadioStation, fallback: string | null): Promise<void> {
  await load();
  forgetGone();
  const speaker = radio.speaker && screens.has(radio.speaker) ? radio.speaker : fallback && SCREEN_ID.test(fallback) ? fallback : radio.speaker;
  const same = radio.station?.uuid === station.uuid && radio.status === "playing";
  set({ station, speaker, status: speaker ? (same ? "playing" : "starting") : "speakerGone", since: same ? radio.since : null });
}

export async function stopRadio(): Promise<void> {
  await load();
  clearSleep();
  set({ status: "stopped", since: null, sleepAt: null });
}

export async function chooseSpeaker(id: string): Promise<boolean> {
  await load();
  forgetGone();
  if (!screens.has(id)) return false;
  const on = radio.status !== "stopped";
  set({ speaker: id, status: on ? "starting" : "stopped", since: on ? radio.since : null });
  return true;
}

export async function setVolume(volume: number): Promise<void> {
  await load();
  set({ volume });
}

export async function setSound(sound: RadioSound): Promise<void> {
  await load();
  set({ sound });
}

/** The sleep timer: stops the radio after this many minutes (0: off). */
export async function setSleep(minutes: number): Promise<void> {
  await load();
  clearSleep();
  if (!minutes) {
    set({ sleepAt: null });
    return;
  }
  sleepTimer = setTimeout(() => void stopRadio(), minutes * 60_000);
  set({ sleepAt: new Date(Date.now() + minutes * 60_000).toISOString() });
}

/** The speaker screen says how the sound goes. Other screens are not listened to. */
export async function speakerSays(id: string, status: "playing" | "problem" | "needsTouch"): Promise<boolean> {
  await load();
  if (radio.speaker !== id || radio.status === "stopped") return false;
  if (radio.status === status) return true;
  set({ status, since: status === "playing" ? radio.since ?? new Date().toISOString() : radio.since });
  return true;
}

/** For tests. */
export const __testing = {
  reset() {
    radio = { station: null, status: "stopped", speaker: null, since: null, volume: 60, sound: { ...DEFAULT_SOUND, gains: [...DEFAULT_SOUND.gains] }, sleepAt: null };
    loaded = true;
    persist = false;
    screens.clear();
    clearSleep();
  },
  askedAgo(ms: number) {
    askedAt = Date.now() - ms;
  },
  age(id: string, ms: number) {
    const s = screens.get(id);
    if (s) s.at -= ms;
  },
};
