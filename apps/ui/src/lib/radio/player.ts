/**
 * This screen's part of the home's radio. There is one radio for the home, kept by Nexternel and
 * shown the same on every screen: the station, Playing or Stopped, the volume, the sound settings,
 * the sleep timer and where the sound comes out (the speaker: one open screen, named by its Area).
 * Every screen is a remote control; only the speaker screen makes the sound.
 *
 * Every open screen tells Nexternel it is here (and in which Area) so it can be chosen in "Play on".
 * The Area and the screen's own speaker choice (where the screen allows it) belong to this screen.
 *
 * On the speaker screen the sound comes through Nexternel and goes through the equaliser, balance,
 * night mode, same-volume and volume before the speaker; the sound bars read it just before it.
 */
import { useSyncExternalStore } from "react";
import { api, getStoredAccessToken, radioListenUrl, type RadioNow, type RadioScreen, type RadioSound, type RadioStation, type SharedRadio } from "../../api";
import { onLiveChanges } from "../live-changes";
import { EQ_BANDS } from "./eq";

export type { RadioSound };

export type RadioView = {
  /** null until Nexternel answered. */
  radio: SharedRadio | null;
  /** The open screens that can play, by name. */
  screens: RadioScreen[];
  now: RadioNow;
  /** This screen's id (to mark it in "Play on"). */
  me: string;
  /** The speaker screen's name ("" when none is open). */
  speakerName: string;
  /** This screen is the speaker. */
  here: boolean;
};

const ID_KEY = "nx.radio.screen-id";
const AREA_KEY = "nx.radio.area";
const OUTPUT_KEY = "nx.radio.output";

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

let view: RadioView = { radio: null, screens: [], now: { title: "", recent: [] }, me, speakerName: "", here: false };
const listeners = new Set<() => void>();

function publish(patch: Partial<RadioView>) {
  const next = { ...view, ...patch };
  const r = next.radio;
  next.here = Boolean(r && r.speaker === me);
  next.speakerName = (r && next.screens.find((s) => s.id === r.speaker)?.name) ?? "";
  view = next;
  for (const l of listeners) l();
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
    const now = Date.now();
    const old = view.radio;
    const radio: SharedRadio = {
      ...r.radio,
      volume: old && now - pending.volume < HOLD_MS ? old.volume : r.radio.volume,
      sound: old && now - pending.sound < HOLD_MS ? old.sound : r.radio.sound,
    };
    const stationChanged = old?.station?.uuid !== radio.station?.uuid;
    publish({ radio, screens: r.screens, now: stationChanged ? { title: "", recent: [] } : view.now });
    if (stationChanged) void pollNow();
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
    await api.radioHere(me, stored(AREA_KEY) || null);
  } catch {
    /* next time */
  }
}

/** Starts once on every signed-in screen (and when a Radio panel first shows). */
export function startRadioScreen(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  void sayHere().then(loadState);
  window.setInterval(() => void sayHere(), 20_000);
  // A missed notice is caught up within a minute.
  window.setInterval(() => void loadState(), 60_000);
  onLiveChanges(["radio-state"], () => void loadState());
  onLiveChanges(["rooms"], () => void sayHere());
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

/** The Area this screen is in ("" = not set). */
export function useScreenArea(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => stored(AREA_KEY)
  );
}

export function setScreenArea(areaId: string): void {
  store(AREA_KEY, areaId);
  for (const l of listeners) l();
  void sayHere().then(loadState);
}

// ---- Controls (any screen) ------------------------------------------------------------------

/** Presses from this screen still on their way: older answers must not stop the sound they started. */
let pressing = 0;

async function control(body: Parameters<typeof api.radioControl>[0]) {
  pressing++;
  // Answers to requests sent before this press are out of date when they arrive.
  ++loadSeq;
  try {
    const r = await api.radioControl(body);
    ++loadSeq;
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
    void loadState();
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
  void control({ action: "stop" });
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

/** Where the sound comes out. */
export function playOn(screenId: string): void {
  if (screenId === me && view.radio?.station && view.radio.status !== "stopped") void startLocal(view.radio.station);
  void control({ action: "speaker", screen: screenId });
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
  volume: GainNode;
  analyser: AnalyserNode;
};

type LocalStatus = "idle" | "starting" | "playing" | "problem" | "needsTouch";
let localStatus: LocalStatus = "idle";
/** The station this screen plays (or tries to). */
let localStation: RadioStation | null = null;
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
  mediaSession();
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = "none";
  audio.addEventListener("playing", () => {
    if (localStatus === "idle") return;
    localStatus = "playing";
    retries = 0;
    report("playing");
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
  applySound();
  void applyOutput(stored(OUTPUT_KEY));
  return chain;
}

/** Connects the parts in order; night mode is in the path only when it is on. */
function wire() {
  if (!chain) return;
  const c = chain;
  const night = view.radio?.sound.night ?? false;
  const parts: AudioNode[] = [c.source, ...c.eq, c.pan, ...(night ? [c.night] : []), c.level, c.volume, c.analyser, c.ctx.destination];
  for (const p of [c.source, ...c.eq, c.pan, c.night, c.level, c.volume, c.analyser]) p.disconnect();
  for (let i = 0; i < parts.length - 1; i++) parts[i]!.connect(parts[i + 1]!);
}

const volumeGain = (v: number) => Math.pow(v / 100, 2);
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
}

function clearTimers() {
  if (levelTimer) clearInterval(levelTimer);
  for (const t of [stallTimer, retryTimer]) if (t) clearTimeout(t);
  levelTimer = stallTimer = retryTimer = null;
}

/** This screen stops making sound (fading out when Fade in and out is on). */
function stopLocal(): void {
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
  if (chain && was === "playing" && (view.radio?.sound.fade ?? true)) {
    const t = chain.ctx.currentTime;
    chain.volume.gain.cancelScheduledValues(t);
    chain.volume.gain.setValueAtTime(chain.volume.gain.value, t);
    chain.volume.gain.linearRampToValueAtTime(0, t + 1);
    window.setTimeout(finish, 1050);
  } else finish();
}

function mediaSession() {
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === "undefined") return;
  const st = localStation;
  ms.metadata = st ? new MediaMetadata({ title: view.now.title || st.name, artist: st.name }) : null;
  try {
    ms.setActionHandler("play", () => view.radio?.station && play(view.radio.station));
    ms.setActionHandler("pause", () => stop());
    ms.setActionHandler("stop", () => stop());
  } catch {
    /* not every screen has every button */
  }
}

// ---- Same volume on every station --------------------------------------------------------------

const levelBuf = new Float32Array(2048);

/** Every quarter second: louder or quieter towards the same level, slowly, so it never pumps. */
function levelTick() {
  if (!chain || !view.radio?.sound.sameVolume || localStatus !== "playing") return;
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

// ---- This screen's own speaker (where the screen lets Nexternel choose) ---------------------------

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

export function useOutput(): string {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => stored(OUTPUT_KEY)
  );
}

export function setOutput(id: string): void {
  store(OUTPUT_KEY, id);
  for (const l of listeners) l();
  void applyOutput(id);
}

async function applyOutput(id: string) {
  if (!chain || !canChooseSpeaker()) return;
  try {
    await (chain.ctx as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(id);
  } catch {
    /* that speaker went away: the screen's own choice plays */
  }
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
