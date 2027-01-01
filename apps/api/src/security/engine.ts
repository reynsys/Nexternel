/**
 * The part of Nexternel that arms, watches the sensors and sounds the alarm. Everything outside (clock,
 * devices, database, messages) comes in through SecurityDeps, so tests drive time.
 *
 * The rules it keeps:
 * - A sensor sets off the alarm when it CHANGES from closed (quiet) to open (movement). One that is open
 *   when the home becomes armed counts from the moment it is closed.
 * - A sensor whose device is offline never sets off the alarm; people are told that it is silent. A door
 *   that was closed before it went silent, and is open when it is back, does set it off.
 * - "Arm without it": that sensor does not count until the next Disarm.
 * - The siren stops by itself. It sounds at most SIREN_ROUNDS times until someone disarms.
 * - Where it is, is kept in the database: a restart does not disarm, and a siren that was on is turned off.
 * - Turning the siren off got no answer: tried again every minute, for a day.
 */
import type { SecurityConfig, SecurityMode, SecurityPhase, SecurityProblem, SecuritySensor, SecurityState } from "@nexternel/domain";
import type { Known } from "../automations/engine.js";
import { OFF_AGAIN_FOR_MS, OFF_AGAIN_MS, tryTimes } from "../automations/tries.js";

/** A sensor this long without a signal, while armed: people are told. */
export const SILENT_MS = 2 * 60_000;
/** After a start the devices need time to come back. */
export const START_GRACE_MS = 2 * 60_000;
export const SIREN_ROUNDS = 3;
/** Nexternel away this long while armed is told. */
export const AWAY_MS = 2 * 60_000;

export type KeptSecurity = {
  phase: SecurityPhase;
  mode: SecurityMode | null;
  since: number;
  by: string | null;
  until: number | null;
  cause: { itemId: string; text: string; at: number } | null;
  /** Left out until the next Disarm. */
  without: string[];
  /** Each sensor as last known: open (movement) or not. */
  last: Record<string, boolean>;
  /** Told in this alarm already. */
  told: string[];
  siren: { itemId: string; until: number } | null;
  /** Turning it off got no answer. */
  sirenOff: { itemId: string; since: number; next: number } | null;
  rounds: number;
};
export const nothingArmed = (now: number): KeptSecurity => ({ phase: "disarmed", mode: null, since: now, by: null, until: null, cause: null, without: [], last: {}, told: [], siren: null, sirenOff: null, rounds: 0 });

export type SecurityMessage = { level: "info" | "warning" | "alert"; title: string; body: string; picture?: boolean };
export type SecurityDeps = {
  now(): number;
  wait(ms: number): Promise<void>;
  known(itemId: string): Known;
  exists(itemId: string): boolean;
  label(itemId: string): string;
  /** "Front door opened", "Hall: motion". */
  happened(itemId: string): string;
  /** "Front door is open". */
  isOpen(itemId: string): string;
  kind(itemId: string): string;
  /** Turn a siren or a light on or off; done when the device says so. */
  turn(itemId: string, on: boolean): Promise<void>;
  tell(m: SecurityMessage): void;
  log(text: string, who: string | null): void;
  save(s: KeptSecurity): void;
  changed(): void;
  time(ms: number): string;
};

const modeWord = (m: SecurityMode | null) => (m === "home" ? "Armed Home" : "Armed Away");

export class SecurityEngine {
  private s: KeptSecurity;
  private silentSince = new Map<string, number>();
  private silentTold = new Set<string>();
  private seen = new Map<string, boolean | null>();
  private startedAt: number;
  private saved = "";
  private offBusy = false;

  constructor(
    private deps: SecurityDeps,
    private config: SecurityConfig,
    kept: KeptSecurity | null = null
  ) {
    this.startedAt = deps.now();
    this.s = { ...nothingArmed(this.startedAt), ...kept };
    this.saved = JSON.stringify(this.s);
  }

  /** Nexternel was off from `aliveUntil` until now. */
  wasAway(aliveUntil: number | null): void {
    const now = this.deps.now();
    if (this.s.phase === "disarmed" || aliveUntil === null || now - aliveUntil < AWAY_MS) return;
    const body = `From ${this.deps.time(aliveUntil)} to ${this.deps.time(now)}`;
    this.deps.log(`Nexternel was off. ${body}`, null);
    this.deps.tell({ level: "warning", title: `${modeWord(this.s.mode)}: Nexternel was off`, body });
  }

  configure(config: SecurityConfig): void {
    this.config = config;
    // Another siren chosen: the old one is not left sounding.
    if (this.s.siren && this.s.siren.itemId !== config.siren) this.sirenDown();
    this.keep();
    this.deps.changed();
  }

  get kept(): Readonly<KeptSecurity> {
    return this.s;
  }
  /** For Automations. While someone leaves it is not armed yet. */
  get state(): SecurityState {
    const { phase, mode } = this.s;
    return phase === "disarmed" || phase === "leaving" ? "disarmed" : phase === "alarm" ? "alarm" : mode!;
  }

  private counts(x: SecuritySensor, mode: SecurityMode | null = this.s.mode): boolean {
    return mode !== null && x[mode] && this.deps.exists(x.itemId);
  }
  used(itemId: string): boolean {
    const x = this.config.sensors.find((c) => c.itemId === itemId);
    return Boolean(x && !this.s.without.includes(itemId) && (this.s.phase === "disarmed" || this.counts(x)));
  }
  private sensors(): SecuritySensor[] {
    return this.config.sensors.filter((x) => this.counts(x) && !this.s.without.includes(x.itemId));
  }
  private active(itemId: string): boolean | null {
    const k = this.deps.known(itemId);
    return k.live && typeof k.live.value === "boolean" ? k.live.value : null;
  }

  /** What is in the way of arming: a door open, a sensor or the siren without a signal. Movement is not. */
  problems(mode: SecurityMode): SecurityProblem[] {
    const out = this.config.sensors.flatMap((x): SecurityProblem[] => {
      if (!this.counts(x, mode)) return [];
      const a = this.active(x.itemId);
      if (a === null) return [{ id: x.itemId, text: `${this.deps.label(x.itemId)}: no signal` }];
      // With time to leave, the way out may still be open.
      const wayOut = mode === "away" && this.config.leaveSec > 0 && x.wait;
      return a && !wayOut && this.deps.kind(x.itemId) === "door" ? [{ id: x.itemId, text: this.deps.isOpen(x.itemId) }] : [];
    });
    const siren = this.config.siren;
    if (siren && this.deps.exists(siren) && !this.deps.known(siren).live) out.push({ id: siren, text: `${this.deps.label(siren)}: no signal` });
    return out;
  }

  /** Gives what is in the way (empty: armed, or the time to leave runs). */
  arm(mode: SecurityMode, who: string, without: readonly string[] = []): SecurityProblem[] {
    if (this.s.phase !== "disarmed") return [];
    const problems = this.problems(mode);
    const left = problems.filter((p) => !without.includes(p.id));
    if (left.length) return left;
    const now = this.deps.now();
    const sensorOut = problems.map((p) => p.id).filter((id) => this.config.sensors.some((x) => x.itemId === id));
    this.silentSince.clear();
    this.silentTold.clear();
    // A siren still being turned off after the last alarm goes on being turned off.
    this.s = { ...nothingArmed(now), sirenOff: this.s.sirenOff, mode, by: who, without: sensorOut };
    const but = sensorOut.length ? ` without ${sensorOut.map((id) => this.deps.label(id)).join(", ")}` : "";
    const sec = mode === "away" ? this.config.leaveSec : 0;
    this.deps.log(`${modeWord(mode)}${but}`, who);
    if (sec > 0) Object.assign(this.s, { phase: "leaving", until: now + sec * 1000 });
    else this.armed();
    this.keep();
    this.deps.changed();
    return [];
  }

  private armed(): void {
    const s = this.s;
    s.phase = "armed";
    s.since = this.deps.now();
    s.until = null;
    s.last = {};
    const open: string[] = [];
    for (const x of this.sensors()) {
      const a = this.active(x.itemId);
      if (a !== null) s.last[x.itemId] = a;
      if (a && this.deps.kind(x.itemId) === "door") open.push(this.deps.isOpen(x.itemId));
    }
    if (open.length) {
      this.deps.log(`${open.join(", ")}. Counts once closed`, null);
      this.deps.tell({ level: "warning", title: open.join(", "), body: modeWord(s.mode) });
    }
  }

  disarm(who: string): void {
    const s = this.s;
    if (s.phase === "disarmed") return;
    const alarm = s.phase === "alarm";
    this.sirenDown();
    this.s = { ...nothingArmed(this.deps.now()), by: who, sirenOff: this.s.sirenOff };
    this.deps.log("Disarmed", who);
    // Everyone who heard of the alarm hears that someone is there.
    if (alarm) this.deps.tell({ level: "warning", title: "Disarmed", body: who });
    this.keep();
    this.deps.changed();
  }

  sirenOffBy(who: string): void {
    if (!this.s.siren) return;
    this.sirenDown();
    this.deps.log("Siren off", who);
    this.keep();
    this.deps.changed();
  }

  heard(itemId: string): void {
    if (!this.config.sensors.some((x) => x.itemId === itemId)) return;
    const before = JSON.stringify(this.s);
    this.look(itemId);
    // Many devices repeat their state every few seconds: screens hear of it only when it is another one.
    const active = this.active(itemId);
    if (this.seen.get(itemId) === active && JSON.stringify(this.s) === before) return;
    this.seen.set(itemId, active);
    this.keep();
    this.deps.changed();
  }

  /** One sensor: did it just open, or see someone? */
  private look(itemId: string): void {
    const s = this.s;
    if (s.phase !== "armed" && s.phase !== "entering" && s.phase !== "alarm") return;
    const x = this.sensors().find((c) => c.itemId === itemId);
    const a = x ? this.active(itemId) : null;
    if (!x || a === null) return;
    const before = s.last[itemId];
    s.last[itemId] = a;
    if (!a || before !== false) return;
    const now = this.deps.now();
    const text = this.deps.happened(itemId);
    if (s.phase === "alarm") return this.more(itemId, text);
    if (x.wait && this.config.enterSec > 0) {
      if (s.phase === "armed") {
        Object.assign(s, { phase: "entering", until: now + this.config.enterSec * 1000, cause: { itemId, text, at: now } });
        this.deps.log(`${text}. Time to come in`, null);
      }
      return;
    }
    this.alarm({ itemId, text, at: now });
  }

  private alarm(cause: NonNullable<KeptSecurity["cause"]>): void {
    const s = this.s;
    Object.assign(s, { phase: "alarm", since: this.deps.now(), until: null, cause, told: [cause.itemId] });
    for (const id of this.config.lights) void this.turnOn(id);
    this.sirenUp();
    this.deps.log(`Alarm: ${cause.text}`, null);
    this.tellAlarm(cause.text, cause.at);
  }

  /** Another sensor during the alarm: told once each; the siren sounds again when it has stopped. */
  private more(itemId: string, text: string): void {
    const s = this.s;
    if (!s.told.includes(itemId)) {
      s.told.push(itemId);
      this.deps.log(`Alarm: ${text}`, null);
      this.tellAlarm(text, this.deps.now());
    }
    if (!s.siren) this.sirenUp();
  }

  private tellAlarm(text: string, at: number): void {
    const siren = this.s.siren ? " · siren on" : "";
    this.deps.tell({ level: "alert", title: `Alarm: ${text}`, body: `${this.deps.time(at)} · ${modeWord(this.s.mode)}${siren}`, picture: true });
  }

  private async turnOn(id: string): Promise<void> {
    if (!this.deps.exists(id)) return;
    // Disarmed, or "Siren off", while it is tried again: not turned on any more.
    const wanted = () => (id === this.config.siren ? this.s.siren !== null : this.s.phase === "alarm");
    const problem = await tryTimes(async () => (wanted() ? this.deps.turn(id, true) : undefined), this.deps.wait);
    if (!problem || this.s.phase !== "alarm") return;
    this.deps.log(`${this.deps.label(id)} did not come on: ${problem}`, null);
    if (id === this.config.siren) this.deps.tell({ level: "warning", title: `${this.deps.label(id)} did not come on`, body: problem });
    this.deps.changed();
  }

  private sirenUp(): void {
    const s = this.s;
    const id = this.config.siren;
    if (!id || !this.deps.exists(id) || s.rounds >= SIREN_ROUNDS) return;
    s.rounds += 1;
    s.sirenOff = null;
    s.siren = { itemId: id, until: this.deps.now() + this.config.sirenMin * 60_000 };
    void this.turnOn(id).then(async () => {
      // Disarmed while it was still being turned on.
      if (!this.s.siren && !this.s.sirenOff) {
        this.s.sirenOff = { itemId: id, since: this.deps.now(), next: this.deps.now() };
        await this.tryOff();
      }
    });
  }

  private sirenDown(): void {
    const s = this.s;
    if (!s.siren) return;
    const now = this.deps.now();
    s.sirenOff = { itemId: s.siren.itemId, since: now, next: now };
    s.siren = null;
    void this.tryOff();
  }

  private async tryOff(): Promise<void> {
    const off = this.s.sirenOff;
    if (!off || this.offBusy) return;
    this.offBusy = true;
    const first = off.next === off.since;
    try {
      const problem = this.deps.exists(off.itemId) ? await tryTimes(() => this.deps.turn(off.itemId, false), this.deps.wait, first ? 3 : 1) : null;
      // It was turned on again meanwhile, or someone began a new try.
      const now = this.s.sirenOff;
      if (!now || now.itemId !== off.itemId) return;
      const t = this.deps.now();
      if (!problem || t - now.since > OFF_AGAIN_FOR_MS) this.s.sirenOff = null;
      else {
        this.s.sirenOff = { ...now, next: t + OFF_AGAIN_MS };
        if (first) {
          this.deps.log(`${this.deps.label(off.itemId)} did not go off: ${problem}. Trying every minute`, null);
          this.deps.tell({ level: "warning", title: `${this.deps.label(off.itemId)} did not go off`, body: "Trying every minute" });
        }
      }
    } finally {
      this.offBusy = false;
      this.keep();
      this.deps.changed();
    }
  }

  /** Called every second. */
  tick(): void {
    const s = this.s;
    const now = this.deps.now();
    const before = JSON.stringify(s);
    // The clock was put back (a Raspberry Pi gets the right time after starting): no wait gets longer than it is.
    if (s.until !== null) s.until = Math.min(s.until, now + (s.phase === "leaving" ? this.config.leaveSec : this.config.enterSec) * 1000);
    if (s.siren) s.siren.until = Math.min(s.siren.until, now + this.config.sirenMin * 60_000);
    if (s.sirenOff) s.sirenOff.next = Math.min(s.sirenOff.next, now + OFF_AGAIN_MS);

    if (s.phase === "leaving" && s.until !== null && now >= s.until) this.armed();
    else if (s.phase === "entering" && s.until !== null && now >= s.until) this.alarm(s.cause!);
    for (const x of this.sensors()) this.look(x.itemId);
    if (s.siren && now >= s.siren.until) this.sirenDown();
    // Also after a restart: the turning off that was going on is taken up again.
    if (s.sirenOff && now >= s.sirenOff.next) void this.tryOff();
    this.watchSilent(now);
    if (JSON.stringify(s) !== before) {
      this.keep();
      this.deps.changed();
    }
  }

  private watchSilent(now: number): void {
    const s = this.s;
    if (s.phase === "disarmed" || s.phase === "leaving") {
      if (this.silentSince.size) {
        this.silentSince.clear();
        this.silentTold.clear();
      }
      return;
    }
    const news: string[] = [];
    for (const x of this.sensors()) {
      const id = x.itemId;
      if (this.active(id) !== null) {
        if (this.silentTold.delete(id)) {
          this.deps.log(`${this.deps.label(id)}: signal back`, null);
          this.deps.tell({ level: "info", title: `${this.deps.label(id)}: signal back`, body: modeWord(s.mode) });
          this.deps.changed();
        }
        this.silentSince.delete(id);
        continue;
      }
      if (!this.silentSince.has(id)) this.silentSince.set(id, now);
      if (!this.silentTold.has(id) && now - this.silentSince.get(id)! >= SILENT_MS && now - this.startedAt >= START_GRACE_MS) {
        this.silentTold.add(id);
        news.push(id);
      }
    }
    if (!news.length) return;
    const title = `${news.map((id) => this.deps.label(id)).join(", ")}: no signal`;
    const since = this.deps.time(Math.min(...news.map((id) => this.silentSince.get(id)!)));
    this.deps.log(title, null);
    this.deps.tell({ level: "warning", title, body: `Since ${since} · ${modeWord(s.mode)}` });
    this.deps.changed();
  }

  /** "Garage door: no signal since 14:20" while armed, or null. */
  silent(): string | null {
    const told = [...this.silentTold];
    if (!told.length) return null;
    const since = this.deps.time(Math.min(...told.map((id) => this.silentSince.get(id) ?? this.deps.now())));
    return told.length === 1 ? `${this.deps.label(told[0]!)}: no signal since ${since}` : `${told.length} sensors: no signal since ${since}`;
  }

  private keep(): void {
    const json = JSON.stringify(this.s);
    if (json === this.saved) return;
    this.saved = json;
    this.deps.save(structuredClone(this.s));
  }
}
