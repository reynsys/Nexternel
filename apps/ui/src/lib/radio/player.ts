/**
 * The Radio player of this screen. There is one per screen, whatever the number of Radio panels:
 * every panel shows and controls the same player. The sound comes through Nexternel and goes
 * through the equaliser, balance, night mode, same-volume and volume before the speaker; the sound
 * bars read it just before the speaker.
 *
 * Sound settings and volume belong to this screen (a tablet and a phone sound different) and are
 * kept in its own storage, like the screen's name that other screens show while it plays.
 *
 * Every screen also knows where the radio is playing on the others (Nexternel keeps that list), and
 * stops when another screen stops it.
 */
import { useSyncExternalStore } from "react";
import { api, radioListenUrl, type RadioNow, type RadioPlay, type RadioStation } from "../../api";
import { onLiveChanges } from "../live-changes";
import { EQ_BANDS, cleanGains } from "./eq";

export type SoundSettings = {
  /** The equaliser setting chosen by name (a ready one, or one of your own); "" when moved by hand. */
  preset: string;
  gains: number[];
  /** −1 (left) to 1 (right). */
  balance: number;
  night: boolean;
  fade: boolean;
  sameVolume: boolean;
  /** 0 to 100. */
  volume: number;
  /** The speaker chosen on this screen ("" = the screen's own choice). */
  speaker: string;
};

export type PlayerStatus = "stopped" | "starting" | "playing" | "problem" | "needsTouch";

export type PlayerState = {
  station: RadioStation | null;
  status: PlayerStatus;
  /** When this station started playing (for "Playing for"). */
  since: number | null;
  now: RadioNow;
  /** When the sleep timer stops the radio (null: off). */
  sleepAt: number | null;
  sound: SoundSettings;
};

const STORE_KEY = "nx.radio.sound";
const DEFAULT_SOUND: SoundSettings = { preset: "Normal", gains: [0, 0, 0, 0, 0], balance: 0, night: false, fade: true, sameVolume: true, volume: 60, speaker: "" };

function loadSound(): SoundSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Partial<SoundSettings> | null;
    if (!raw || typeof raw !== "object") return { ...DEFAULT_SOUND };
    const num = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d);
    return {
      preset: typeof raw.preset === "string" ? raw.preset.slice(0, 40) : DEFAULT_SOUND.preset,
      gains: cleanGains(raw.gains),
      balance: num(raw.balance, -1, 1, 0),
      night: raw.night === true,
      fade: raw.fade !== false,
      sameVolume: raw.sameVolume !== false,
      volume: Math.round(num(raw.volume, 0, 100, DEFAULT_SOUND.volume)),
      speaker: typeof raw.speaker === "string" ? raw.speaker.slice(0, 200) : "",
    };
  } catch {
    return { ...DEFAULT_SOUND };
  }
}

const NAME_KEY = "nx.radio.screen";
export const SCREEN_NAME_MAX = 40;

function loadName(): string {
  try {
    return (localStorage.getItem(NAME_KEY) ?? "").replace(/\s+/g, " ").trim().slice(0, SCREEN_NAME_MAX);
  } catch {
    return "";
  }
}

let screenName = loadName();
const nameListeners = new Set<() => void>();

/** This screen's name, shown on other screens while it plays ("" = a plain one from its browser). */
export function useScreenName(): string {
  return useSyncExternalStore(
    (l) => {
      nameListeners.add(l);
      return () => nameListeners.delete(l);
    },
    () => screenName
  );
}

export function setScreenName(name: string): void {
  screenName = name.replace(/\s+/g, " ").trimStart().slice(0, SCREEN_NAME_MAX);
  try {
    localStorage.setItem(NAME_KEY, screenName.trim());
  } catch {
    /* private mode */
  }
  for (const l of nameListeners) l();
}

let state: PlayerState = { station: null, status: "stopped", since: null, now: { title: "", recent: [] }, sleepAt: null, sound: loadSound() };
const listeners = new Set<() => void>();
function set(patch: Partial<PlayerState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function useRadioPlayer(): PlayerState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state
  );
}

// ---- The sound path --------------------------------------------------------------------------

type Chain = {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  eq: BiquadFilterNode[];
  pan: StereoPannerNode;
  night: DynamicsCompressorNode;
  level: GainNode;
  volume: GainNode;
  analyser: AnalyserNode;
};

let audio: HTMLAudioElement | null = null;
let chain: Chain | null = null;

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.addEventListener("playing", () => {
    if (state.status !== "stopped") set({ status: "playing", since: state.since ?? Date.now() });
    retries = 0;
  });
  audio.addEventListener("error", () => onDrop());
  audio.addEventListener("ended", () => onDrop());
  audio.addEventListener("stalled", () => {
    if (state.status === "playing") stallTimer ??= window.setTimeout(() => onDrop(), 15_000);
  });
  audio.addEventListener("timeupdate", () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  });
  return audio;
}

/** Built on the first press of Play (screens only allow sound after a touch). */
function soundPath(): Chain | null {
  if (chain) return chain;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  const source = ctx.createMediaElementSource(element());
  const eq = EQ_BANDS.map((b) => {
    const f = ctx.createBiquadFilter();
    f.type = b.type;
    f.frequency.value = b.hz;
    if (b.type === "peaking") f.Q.value = 1;
    return f;
  });
  const pan = ctx.createStereoPanner();
  const night = ctx.createDynamicsCompressor();
  night.threshold.value = -35;
  night.knee.value = 20;
  night.ratio.value = 6;
  night.attack.value = 0.01;
  night.release.value = 0.4;
  const level = ctx.createGain();
  const volume = ctx.createGain();
  volume.gain.value = 0;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.75;
  // Loud music near the top, quiet parts low: the bars move instead of standing full.
  analyser.minDecibels = -85;
  analyser.maxDecibels = -12;
  chain = { ctx, source, eq, pan, night, level, volume, analyser };
  wire();
  applySound(state.sound);
  void applySpeaker(state.sound.speaker);
  return chain;
}

/** Connects the parts in order; night mode is in the path only when it is on. */
function wire() {
  if (!chain) return;
  const c = chain;
  const parts: AudioNode[] = [c.source, ...c.eq, c.pan, ...(state.sound.night ? [c.night] : []), c.level, c.volume, c.analyser, c.ctx.destination];
  for (const p of [c.source, ...c.eq, c.pan, c.night, c.level, c.volume, c.analyser]) p.disconnect();
  for (let i = 0; i < parts.length - 1; i++) parts[i]!.connect(parts[i + 1]!);
}

const volumeGain = (v: number) => Math.pow(v / 100, 2);

function applySound(s: SoundSettings) {
  if (!chain) return;
  const t = chain.ctx.currentTime;
  s.gains.forEach((g, i) => chain!.eq[i]!.gain.setTargetAtTime(g, t, 0.05));
  chain.pan.pan.setTargetAtTime(s.balance, t, 0.05);
  if (state.status === "playing" || state.status === "starting") chain.volume.gain.setTargetAtTime(volumeGain(s.volume), t, 0.05);
  if (!s.sameVolume) chain.level.gain.setTargetAtTime(1, t, 0.3);
}

/** Changes this screen's sound settings (kept on this screen). */
export function setSound(patch: Partial<SoundSettings>) {
  const sound = { ...state.sound, ...patch };
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(sound));
  } catch {
    /* private mode: works until the page closes */
  }
  const rewire = patch.night !== undefined && patch.night !== state.sound.night;
  set({ sound });
  if (rewire) wire();
  applySound(sound);
  if (patch.speaker !== undefined) void applySpeaker(sound.speaker);
}

// ---- Speakers -------------------------------------------------------------------------------

export type Speaker = { id: string; label: string };

/** Can this screen choose its speaker? (Most phones and tablets choose by themselves.) */
export function canChooseSpeaker(): boolean {
  return typeof AudioContext !== "undefined" && "setSinkId" in AudioContext.prototype && Boolean(navigator.mediaDevices?.enumerateDevices);
}

/** The speakers this screen lets Nexternel see, with their names. */
export async function speakers(): Promise<Speaker[]> {
  if (!canChooseSpeaker()) return [];
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    return list
      .filter((d) => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default" && d.label)
      .map((d) => ({ id: d.deviceId, label: d.label }));
  } catch {
    return [];
  }
}

async function applySpeaker(id: string) {
  if (!chain || !canChooseSpeaker()) return;
  try {
    await (chain.ctx as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(id);
  } catch {
    /* that speaker went away: the screen's own choice plays */
  }
}

// ---- Same volume on every station --------------------------------------------------------------

let levelTimer: number | null = null;
const levelBuf = new Float32Array(2048);

/** Every quarter second: louder or quieter towards the same level, slowly, so it never pumps. */
function levelTick() {
  if (!chain || !state.sound.sameVolume || state.status !== "playing") return;
  const a = chain.analyser;
  const buf = levelBuf.length > a.fftSize ? levelBuf.subarray(0, a.fftSize) : levelBuf;
  a.getFloatTimeDomainData(buf);
  let sum = 0;
  for (const v of buf) sum += v * v;
  const rms = Math.sqrt(sum / buf.length) / Math.max(0.0001, chain.volume.gain.value);
  if (rms < 0.005) return; // a quiet moment: leave it
  const current = chain.level.gain.value;
  const want = Math.max(0.3, Math.min(3, current * (0.12 / rms)));
  chain.level.gain.setTargetAtTime(want, chain.ctx.currentTime, 2.5);
}

// ---- Playing ----------------------------------------------------------------------------------

let nowTimer: number | null = null;
let stallTimer: number | null = null;
let retryTimer: number | null = null;
let sleepTimer: number | null = null;
let retries = 0;
/** This press of Play (kept while the sound is fetched again after a drop). */
let playId: string | null = null;
/** Every play this screen started since it opened: never listed as "on another screen". */
const ownPlays = new Set<string>();

const newPlayId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

async function pollNow() {
  const st = state.station;
  if (!st) return;
  try {
    const now = await api.radioNow(st.uuid);
    if (state.station?.uuid === st.uuid) set({ now });
  } catch {
    /* next time */
  }
}

function mediaSession(st: RadioStation | null) {
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === "undefined") return;
  ms.metadata = st ? new MediaMetadata({ title: state.now.title || st.name, artist: st.name }) : null;
  try {
    ms.setActionHandler("play", () => void play(state.station!));
    ms.setActionHandler("pause", () => stop());
    ms.setActionHandler("stop", () => stop());
  } catch {
    /* not every screen has every button */
  }
}

/** Plays a station on this screen (the one playing stops first). */
export function play(station: RadioStation): Promise<void> {
  playId = newPlayId();
  ownPlays.add(playId);
  follow();
  return start(station);
}

async function start(station: RadioStation): Promise<void> {
  if (!station) return;
  const same = state.station?.uuid === station.uuid;
  clearTimers(false);
  set({ station, status: "starting", since: same && state.status === "playing" ? state.since : null, now: same ? state.now : { title: "", recent: [] } });
  const c = soundPath();
  const el = element();
  if (c && c.ctx.state === "suspended") await c.ctx.resume().catch(() => undefined);
  // A quick call first renews this screen's sign-in, so the sound request is let in.
  await api.radioNow(station.uuid).then((now) => set({ now })).catch(() => undefined);
  if (state.station?.uuid !== station.uuid) return;
  const q = new URLSearchParams({ play: playId ?? newPlayId(), t: String(Date.now()) });
  if (screenName.trim()) q.set("screen", screenName.trim());
  el.src = `${radioListenUrl(station.uuid)}?${q}`;
  if (c) {
    c.volume.gain.cancelScheduledValues(c.ctx.currentTime);
    c.volume.gain.setValueAtTime(state.sound.fade ? 0 : volumeGain(state.sound.volume), c.ctx.currentTime);
    if (state.sound.fade) c.volume.gain.linearRampToValueAtTime(volumeGain(state.sound.volume), c.ctx.currentTime + 1.5);
  } else el.volume = state.sound.volume / 100;
  try {
    await el.play();
  } catch (err) {
    if ((err as DOMException)?.name === "NotAllowedError") set({ status: "needsTouch" });
    else if ((err as DOMException)?.name !== "AbortError") onDrop();
    return;
  }
  nowTimer = window.setInterval(() => void pollNow(), 10_000);
  levelTimer = window.setInterval(levelTick, 250);
  mediaSession(station);
}

/** The station stopped sending: try again twice, then say so. */
function onDrop() {
  if (state.status === "stopped" || !state.station) return;
  if (stallTimer) {
    clearTimeout(stallTimer);
    stallTimer = null;
  }
  if (retries < 2) {
    retries++;
    const st = state.station;
    retryTimer = window.setTimeout(() => {
      // Not again when another screen stopped it.
      void stoppedElsewhere().then((yes) => {
        if (yes) stop();
        else if (state.station?.uuid === st.uuid && state.status !== "stopped") void start(st);
      });
    }, 3000);
    return;
  }
  clearTimers(false);
  audio?.removeAttribute("src");
  audio?.load();
  set({ status: "problem", since: null });
}

function clearTimers(includeSleep: boolean) {
  for (const t of [nowTimer, levelTimer]) if (t) clearInterval(t);
  for (const t of [stallTimer, retryTimer]) if (t) clearTimeout(t);
  nowTimer = levelTimer = stallTimer = retryTimer = null;
  if (includeSleep && sleepTimer) {
    clearTimeout(sleepTimer);
    sleepTimer = null;
  }
}

/** Stops the radio on this screen (fading out when Fade in and out is on). */
export function stop(): void {
  clearTimers(true);
  retries = 0;
  playId = null;
  const finish = () => {
    if (state.status !== "stopped") return;
    audio?.pause();
    audio?.removeAttribute("src");
    audio?.load();
  };
  set({ status: "stopped", since: null, sleepAt: null });
  mediaSession(null);
  if (chain && state.sound.fade) {
    const t = chain.ctx.currentTime;
    chain.volume.gain.cancelScheduledValues(t);
    chain.volume.gain.setValueAtTime(chain.volume.gain.value, t);
    chain.volume.gain.linearRampToValueAtTime(0, t + 1);
    window.setTimeout(finish, 1050);
  } else finish();
}

/** Try again after a problem, or after the screen asked for a touch. */
export function retry(): void {
  retries = 0;
  if (state.station) void play(state.station);
}

/** The sleep timer: stops the radio after this many minutes (0: off). */
export function setSleep(minutes: number): void {
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  if (!minutes) {
    set({ sleepAt: null });
    return;
  }
  const at = Date.now() + minutes * 60_000;
  sleepTimer = window.setTimeout(() => stop(), minutes * 60_000);
  set({ sleepAt: at });
}

/** The sound bars: how loud each part of the sound is now (0–1), low notes first. */
export function readBars(count: number, out: number[]): number[] {
  out.length = count;
  if (!chain || state.status !== "playing") {
    out.fill(0);
    return out;
  }
  const a = chain.analyser;
  const data = new Uint8Array(a.frequencyBinCount);
  a.getByteFrequencyData(data);
  // Spread the bars evenly in pitch (like the ear), from about 40 Hz to 16 kHz.
  const nyquist = chain.ctx.sampleRate / 2;
  const lo = Math.log(40);
  const hi = Math.log(16000);
  for (let i = 0; i < count; i++) {
    const f0 = Math.exp(lo + ((hi - lo) * i) / count);
    const f1 = Math.exp(lo + ((hi - lo) * (i + 1)) / count);
    const b0 = Math.max(0, Math.floor((f0 / nyquist) * data.length));
    const b1 = Math.min(data.length - 1, Math.max(b0, Math.ceil((f1 / nyquist) * data.length)));
    let peak = 0;
    for (let b = b0; b <= b1; b++) peak = Math.max(peak, data[b]!);
    out[i] = peak / 255;
  }
  return out;
}

// ---- Where the radio is playing (every screen) -----------------------------------------------

let playing: { list: RadioPlay[] } = { list: [] };
const playingListeners = new Set<() => void>();
let stopFollowing: (() => void) | null = null;
let loadSeq = 0;

async function loadPlaying(): Promise<{ list: RadioPlay[]; stopped: string[] } | null> {
  const seq = ++loadSeq;
  try {
    const r = await api.radioPlaying();
    if (seq === loadSeq) {
      playing = { list: r.playing };
      for (const l of playingListeners) l();
    }
    return { list: r.playing, stopped: r.stopped };
  } catch {
    return null;
  }
}

/** Did another screen stop this screen's radio? */
async function stoppedElsewhere(): Promise<boolean> {
  const id = playId;
  if (!id) return false;
  const r = await loadPlaying();
  return Boolean(r && r.stopped.includes(id) && playId === id);
}

function follow() {
  stopFollowing ??= onLiveChanges(["radio-playing"], () => {
    void loadPlaying().then((r) => {
      if (r && playId && r.stopped.includes(playId) && state.status !== "stopped") stop();
    });
  });
}

/** Where the radio is playing on the other screens (this screen's own play left out). */
export function useRadioElsewhere(): RadioPlay[] {
  const all = useSyncExternalStore(
    (l) => {
      playingListeners.add(l);
      follow();
      void loadPlaying();
      return () => playingListeners.delete(l);
    },
    () => playing.list
  );
  return all.filter((p) => !ownPlays.has(p.id));
}

/** Stops the radio on another screen. */
export async function stopElsewhere(id: string): Promise<void> {
  playing = { ...playing, list: playing.list.filter((p) => p.id !== id) };
  for (const l of playingListeners) l();
  await api.stopRadioPlay(id).catch(() => undefined);
  void loadPlaying();
}

/** For tests. */
export const __testing = { loadSound, DEFAULT_SOUND, volumeGain, loadName };
