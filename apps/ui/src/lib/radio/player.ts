/**
 * This screen's part of the home's radio. There is one radio for the home, kept by Nexternel and
 * shown the same on every screen: the station, Playing or Stopped, the volume, the sound settings,
 * the sleep timer and which open screen makes the sound (chosen with "Play here" on that screen).
 * Every screen is a remote control; only that screen makes the sound, through whatever speaker the
 * device itself uses (its own, or a Bluetooth speaker paired in its settings).
 *
 * Every open screen tells Nexternel it is here, so Nexternel knows when the playing screen closes.
 *
 * On the speaker screen the sound comes through Nexternel and goes through the equaliser, balance,
 * night mode, same-volume, a limiter (loud parts never distort) and volume before the speaker; the
 * sound bars read it just before it.
 */
import { useSyncExternalStore } from "react";
import { api, getStoredAccessToken, radioListenUrl, type RadioNow, type RadioScreen, type RadioSound, type RadioStation, type SharedRadio } from "../../api";
import { onLiveChanges } from "../live-changes";
import { EQ_BANDS } from "./eq";
import { mediaLines, onMediaButton, showMedia, type MediaButton } from "./media-controls";

export type { RadioSound };

export type RadioView = {
  /** null until Nexternel answered. */
  radio: SharedRadio | null;
  /** The open screens. */
  screens: RadioScreen[];
  now: RadioNow;
  me: string;
  /** This screen makes the sound. */
  here: boolean;
};

const ID_KEY = "nx.radio.screen-id";

const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function stored(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: works until the page closes */
  }
}

const me: string = (() => {
  const id = stored(ID_KEY);
  if (/^[A-Za-z0-9-]{8,64}$/.test(id)) return id;
  const fresh = newId();
  store(ID_KEY, fresh);
  return fresh;
})();

// ---- The shared view ---------------------------------------------------------------------------

let view: RadioView = { radio: null, screens: [], now: { title: "" }, me, here: false };
const listeners = new Set<() => void>();

function publish(patch: Partial<RadioView>) {
  const next = { ...view, ...patch };
  const r = next.radio;
  // Another station: its own song, never the one of the station before.
  const changed = r?.station?.uuid !== view.radio?.station?.uuid;
  if (changed) next.now = { title: "" };
  next.here = Boolean(r && r.speaker === me);
  view = next;
  for (const l of listeners) l();
  mediaControls();
  if (changed) void pollNow();
}

export function useRadio(): RadioView {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      startRadioScreen();
      return () => listeners.delete(l);
    },
    () => view
  );
}

/** Changes made here and not yet confirmed: Nexternel's older answers must not move the sliders back. */
const pending = { volume: 0, sound: 0 };
const HOLD_MS = 1200;

let loadSeq = 0;
async function loadState() {
  const seq = ++loadSeq;
  try {
    const r = await api.radioState();
    if (seq !== loadSeq) return;
    if (stopUnsent) {
      void control({ action: "stop" });
      return;
    }
    const now = Date.now();
    const old = view.radio;
    const radio: SharedRadio = {
      ...r.radio,
      volume: old && now - pending.volume < HOLD_MS ? old.volume : r.radio.volume,
      sound: old && now - pending.sound < HOLD_MS ? old.sound : r.radio.sound,
    };
    publish({ radio, screens: r.screens });
    follow();
  } catch {
    /* next change or the next minute */
  }
}

// ---- Telling Nexternel this screen is open ---------------------------------------------------

let started = false;

async function sayHere() {
  // Signed out: this screen is quiet and no longer offered in "Play on".
  if (!getStoredAccessToken()) {
    stopLocal();
    return;
  }
  try {
    await api.radioHere(me);
  } catch {
    /* next time */
  }
}

/** Starts once on every signed-in screen (and when a Radio panel first shows). */
export function startRadioScreen(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  onMediaButton(pressed);
  void sayHere().then(loadState);
  window.setInterval(() => void sayHere(), 20_000);
  // A missed notice is caught up within a minute.
  window.setInterval(() => void loadState(), 60_000);
  onLiveChanges(["radio-state"], () => void loadState());
  // Closing the page takes this screen out of "Play on" at once.
  window.addEventListener("pagehide", () => void api.radioBye(me).catch(() => undefined));
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) void sayHere().then(loadState);
  });
  // A screen waiting for a touch starts at the first touch anywhere.
  window.addEventListener("pointerdown", () => {
    if (localStatus === "needsTouch" && localStation) void startLocal(localStation);
  });
}

// ---- Controls (any screen) ------------------------------------------------------------------

/** Presses from this screen still on their way: older answers must not stop the sound they started. */
let pressing = 0;
/** Stop was pressed here and Nexternel has not heard it yet: the radio must not start again by itself. */
let stopUnsent = false;

async function control(body: Parameters<typeof api.radioControl>[0]) {
  if (body.action === "play" || body.action === "speaker") stopUnsent = false;
  pressing++;
  // Answers to requests sent before this press are out of date when they arrive.
  ++loadSeq;
  try {
    const r = await api.radioControl(body);
    ++loadSeq;
    if (body.action === "stop") stopUnsent = false;
    const old = view.radio;
    const now = Date.now();
    publish({
      radio: {
        ...r.radio,
        volume: old && now - pending.volume < HOLD_MS ? old.volume : r.radio.volume,
        sound: old && now - pending.sound < HOLD_MS ? old.sound : r.radio.sound,
      },
      screens: r.screens,
    });
    pressing--;
    reconcile();
  } catch {
    pressing--;
    // An unheard Stop is sent again with the next look at the radio (within a minute).
    if (!stopUnsent) void loadState();
  }
}

const speakerOpen = () => Boolean(view.radio?.speaker && view.screens.some((s) => s.id === view.radio!.speaker));

/** Plays a station on the home's radio (on the chosen speaker; on this screen when none is open). */
export function play(station: RadioStation): void {
  if (!station) return;
  // Sound may only start from a touch: when this screen will play, it starts now, inside the touch.
  if (!speakerOpen() || view.radio?.speaker === me) void startLocal(station);
  void control({ action: "play", uuid: station.uuid, screen: me });
}

export function stop(): void {
  stopUnsent = true;
  // Where the sound is, it stops at once, also when Nexternel can't be reached right now (a car).
  if (view.here) stopLocal();
  if (view.radio) publish({ radio: { ...view.radio, status: "stopped", since: null } });
  void control({ action: "stop" });
}

/** The next (1) or previous (-1) of My stations after this one, round and round. */
export function stationBeside(stations: readonly RadioStation[], from: RadioStation | null, dir: 1 | -1): RadioStation | null {
  if (!stations.length) return null;
  const i = from ? stations.findIndex((s) => s.uuid === from.uuid) : -1;
  if (i < 0) return dir > 0 ? stations[0]! : stations[stations.length - 1]!;
  return stations[(i + dir + stations.length) % stations.length]!;
}

/** Try again after a problem, or after the speaker asked for a touch. */
export function retry(): void {
  const st = view.radio?.station;
  if (!st) return;
  if (view.radio?.speaker === me) {
    retries = 0;
    void startLocal(st);
  }
  void control({ action: "play", uuid: st.uuid, screen: me });
}

/** The sound comes out of this screen from now on (Play here). */
export function playHere(): void {
  if (view.radio?.station && view.radio.status !== "stopped") void startLocal(view.radio.station);
  void control({ action: "speaker", screen: me });
}

let volumeTimer: number | null = null;
export function setVolume(volume: number): void {
  if (!view.radio) return;
  pending.volume = Date.now();
  publish({ radio: { ...view.radio, volume } });
  applySound();
  if (volumeTimer) clearTimeout(volumeTimer);
  volumeTimer = window.setTimeout(() => void control({ action: "volume", volume }), 150);
}

let soundTimer: number | null = null;
export function setSound(patch: Partial<RadioSound>): void {
  if (!view.radio) return;
  pending.sound = Date.now();
  const sound = { ...view.radio.sound, ...patch };
  publish({ radio: { ...view.radio, sound } });
  applySound();
  if (soundTimer) clearTimeout(soundTimer);
  soundTimer = window.setTimeout(() => void control({ action: "sound", sound }), 150);
}

/** The sleep timer: stops the radio after this many minutes (0: off). */
export function setSleep(minutes: number): void {
  void control({ action: "sleep", minutes });
}

// ---- The song now playing (every screen) ------------------------------------------------------

let nowTimer: number | null = null;
async function pollNow() {
  const st = view.radio?.station;
  if (!st) return;
  try {
    const now = await api.radioNow(st.uuid);
    if (view.radio?.station?.uuid === st.uuid) publish({ now });
  } catch {
    /* next time */
  }
}

function follow() {
  const on = view.radio && view.radio.status !== "stopped";
  if (on && !nowTimer) nowTimer = window.setInterval(() => void pollNow(), 10_000);
  if (!on && nowTimer) {
    clearInterval(nowTimer);
    nowTimer = null;
  }
  reconcile();
}

// ---- The sound, on the speaker screen ----------------------------------------------------------

type Chain = {
  ctx: AudioContext;
  source: MediaElementAudioSourceNode;
  eq: BiquadFilterNode[];
  pan: StereoPannerNode;
  night: DynamicsCompressorNode;
  level: GainNode;
  /** Hears the sound after "Same volume", before the limiter: how loud the station is. */
  meter: AnalyserNode;
  limiter: DynamicsCompressorNode;
  volume: GainNode;
  analyser: AnalyserNode;
};

type LocalStatus = "idle" | "starting" | "playing" | "problem" | "needsTouch";
let localStatus: LocalStatus = "idle";
/** The station this screen plays (or tries to). */
let localStation: RadioStation | null = null;
/** The device paused the sound by itself (a phone call, another app playing). */
let held = false;
/** This screen has played since the page opened: its media controls stay after Stop, so Play works there. */
let played = false;
let audio: HTMLAudioElement | null = null;
let chain: Chain | null = null;
let stallTimer: number | null = null;
let retryTimer: number | null = null;
let levelTimer: number | null = null;
let retries = 0;

function report(status: "playing" | "problem" | "needsTouch") {
  if (view.radio?.speaker !== me) return;
  void api.radioReport(me, status).catch(() => undefined);
}

/** What this screen should do now: play the radio's station when it is the speaker, else be quiet. */
function reconcile() {
  const r = view.radio;
  const want = r && r.station && r.speaker === me && r.status !== "stopped" && r.status !== "speakerGone" ? r.station : null;
  if (want) {
    if (localStation?.uuid !== want.uuid || localStatus === "idle") void startLocal(want);
    else applySound();
  } else if (localStation && !pressing) stopLocal();
  mediaControls();
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.addEventListener("playing", () => {
    if (localStatus === "idle") return;
    localStatus = "playing";
    held = false;
    played = true;
    retries = 0;
    report("playing");
    mediaControls();
  });
  audio.addEventListener("pause", () => {
    if (localStatus !== "playing") return;
    held = true;
    mediaControls();
  });
  audio.addEventListener("error", () => onDrop());
  audio.addEventListener("ended", () => onDrop());
  audio.addEventListener("stalled", () => {
    if (localStatus === "playing") stallTimer ??= window.setTimeout(() => onDrop(), 15_000);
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
  const meter = ctx.createAnalyser();
  meter.fftSize = METER_SIZE;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  const volume = ctx.createGain();
  volume.gain.value = 0;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.75;
  // Loud music near the top, quiet parts low: the bars move instead of standing full.
  analyser.minDecibels = -85;
  analyser.maxDecibels = -12;
  chain = { ctx, source, eq, pan, night, level, meter, limiter, volume, analyser };
  wire();
  applySound();
  return chain;
}

/** Connects the parts in order; night mode is in the path only when it is on. */
function wire() {
  if (!chain) return;
  const c = chain;
  const night = view.radio?.sound.night ?? false;
  const parts: AudioNode[] = [c.source, ...c.eq, c.pan, ...(night ? [c.night] : []), c.level, c.meter, c.limiter, c.volume, c.analyser, c.ctx.destination];
  for (const p of [c.source, ...c.eq, c.pan, c.night, c.level, c.meter, c.limiter, c.volume, c.analyser]) p.disconnect();
  for (let i = 0; i < parts.length - 1; i++) parts[i]!.connect(parts[i + 1]!);
}

/** Quiet steps stay fine, and the middle of the slider is not much quieter than other players. */
const volumeGain = (v: number) => Math.pow(v / 100, 1.5);
let wiredNight = false;

function applySound() {
  const r = view.radio;
  if (!r) return;
  if (!chain) {
    if (audio) audio.volume = r.volume / 100;
    return;
  }
  if (r.sound.night !== wiredNight) {
    wiredNight = r.sound.night;
    wire();
  }
  const t = chain.ctx.currentTime;
  r.sound.gains.forEach((g, i) => chain!.eq[i]?.gain.setTargetAtTime(g, t, 0.05));
  chain.pan.pan.setTargetAtTime(r.sound.balance, t, 0.05);
  if (localStatus === "playing" || localStatus === "starting") chain.volume.gain.setTargetAtTime(volumeGain(r.volume), t, 0.05);
  if (!r.sound.sameVolume) chain.level.gain.setTargetAtTime(1, t, 0.3);
}

async function startLocal(station: RadioStation): Promise<void> {
  clearTimers();
  localStation = station;
  localStatus = "starting";
  held = false;
  mediaControls();
  const c = soundPath();
  const el = element();
  if (c && c.ctx.state === "suspended") await c.ctx.resume().catch(() => undefined);
  // A quick call first renews this screen's sign-in, so the sound request is let in.
  await api.radioNow(station.uuid).catch(() => undefined);
  if (localStation?.uuid !== station.uuid || (localStatus as LocalStatus) === "idle") return;
  el.src = `${radioListenUrl(station.uuid)}?t=${Date.now()}`;
  const r = view.radio;
  const fade = r?.sound.fade ?? true;
  const vol = r?.volume ?? 60;
  if (c) {
    c.volume.gain.cancelScheduledValues(c.ctx.currentTime);
    c.volume.gain.setValueAtTime(fade ? 0 : volumeGain(vol), c.ctx.currentTime);
    if (fade) c.volume.gain.linearRampToValueAtTime(volumeGain(vol), c.ctx.currentTime + 1.5);
  } else el.volume = vol / 100;
  try {
    await el.play();
  } catch (err) {
    if ((err as DOMException)?.name === "NotAllowedError") {
      localStatus = "needsTouch";
      report("needsTouch");
    } else if ((err as DOMException)?.name !== "AbortError") onDrop();
    return;
  }
  levelTimer = window.setInterval(levelTick, 250);
}

/** The station stopped sending: try again twice, then say so. */
function onDrop() {
  if (localStatus === "idle" || !localStation) return;
  if (stallTimer) {
    clearTimeout(stallTimer);
    stallTimer = null;
  }
  if (retries < 2) {
    retries++;
    const st = localStation;
    retryTimer = window.setTimeout(() => {
      if (localStation?.uuid === st.uuid && localStatus !== "idle") void startLocal(st);
    }, 3000);
    return;
  }
  clearTimers();
  audio?.removeAttribute("src");
  audio?.load();
  // Stays on this station (so it is not started again by itself) until Play or Try again.
  localStatus = "problem";
  report("problem");
  mediaControls();
}

function clearTimers() {
  if (levelTimer) clearInterval(levelTimer);
  for (const t of [stallTimer, retryTimer]) if (t) clearTimeout(t);
  levelTimer = stallTimer = retryTimer = null;
}

/** This screen stops making sound (fading out when Fade in and out is on, unless `atOnce`). */
function stopLocal(atOnce = false): void {
  clearTimers();
  retries = 0;
  localStation = null;
  const was = localStatus;
  localStatus = "idle";
  const finish = () => {
    if (localStatus !== "idle") return;
    audio?.pause();
    audio?.removeAttribute("src");
    audio?.load();
  };
  if (!atOnce && chain && was === "playing" && (view.radio?.sound.fade ?? true)) {
    const t = chain.ctx.currentTime;
    chain.volume.gain.cancelScheduledValues(t);
    chain.volume.gain.setValueAtTime(chain.volume.gain.value, t);
    chain.volume.gain.linearRampToValueAtTime(0, t + 1);
    window.setTimeout(finish, 1050);
  } else finish();
}

// ---- The car, the lock screen, headphones --------------------------------------------------------

/** Only the screen that makes the sound shows the radio on its device's media controls. */
function mediaControls() {
  const station = localStation ?? view.radio?.station ?? null;
  if (!station || !view.here || !played) {
    showMedia(null);
    return;
  }
  const playing = (localStatus === "playing" || localStatus === "starting") && !held;
  const song = playing && view.radio?.station?.uuid === station.uuid ? view.now.title : "";
  showMedia({ station, ...mediaLines(station.name, song, localStatus === "problem"), playing });
}

function pressed(button: MediaButton) {
  const station = view.radio?.station ?? null;
  if (button === "play") {
    if (station) play(station);
  } else if (button === "unplugged") {
    // Never a moment of sound from the device's own speaker.
    stopLocal(true);
    stop();
  } else if (button === "pause" || button === "stop") stop();
  else if (button === "next" || button === "previous") {
    void api
      .radioStations()
      .then((r) => {
        const next = stationBeside(r.stations, view.radio?.station ?? null, button === "next" ? 1 : -1);
        if (next) play(next);
      })
      .catch(() => undefined);
  }
}

// ---- Same volume on every station --------------------------------------------------------------

/** About a sixth of a second of sound: long enough to measure loudness, not single beats. */
const METER_SIZE = 8192;
const levelBuf = new Float32Array(METER_SIZE);
/** How loud every station is made (measured 16/12/2026 to match music players at the same setting). */
const LEVEL_TARGET = 0.16;

/** Every quarter second: louder or quieter towards the same level, slowly, so it never pumps. */
function levelTick() {
  if (!chain || !view.radio?.sound.sameVolume || localStatus !== "playing") return;
  chain.meter.getFloatTimeDomainData(levelBuf);
  let sum = 0;
  for (const v of levelBuf) sum += v * v;
  const rms = Math.sqrt(sum / levelBuf.length);
  if (rms < 0.005) return; // a quiet moment: leave it
  const current = chain.level.gain.value;
  const want = Math.max(0.3, Math.min(4, current * (LEVEL_TARGET / rms)));
  chain.level.gain.setTargetAtTime(want, chain.ctx.currentTime, 2.5);
}

/** The sound bars: how loud each part of the sound is now (0–1), low notes first. Only the speaker screen hears it. */
export function readBars(count: number, out: number[]): number[] {
  out.length = count;
  if (!chain || localStatus !== "playing") {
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

/** For tests. */
export const __testing = { volumeGain };
