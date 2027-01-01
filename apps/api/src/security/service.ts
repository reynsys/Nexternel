/** Security (engine.ts) wired to this server. Everything else uses `security` from here. */
import {
  automationItemLabel,
  isSecurityLight,
  isSecuritySensor,
  isSecuritySiren,
  readSecurity,
  SECURITY_CODE,
  securityItemIds,
  timeText,
  type SecurityConfig,
  type SecurityMode,
  type SecurityNow,
  type SecurityProblem,
  type SecurityState,
} from "@nexternel/domain";
import type { FastifyBaseLogger } from "fastify";
import { logActivity } from "../activity/activity.js";
import { LoginGuard, waitText } from "../auth/login-guard.js";
import { readAlive } from "../automations/store.js";
import { listCameras } from "../cameras/service.js";
import { canCommand } from "../devices/device-path.js";
import { act } from "../live/act.js";
import { cameraPicture } from "../live/camera-picture.js";
import { publishChange } from "../live/changes.js";
import { knownItems } from "../live/known-items.js";
import { addNotification } from "../notifications/service.js";
import { listPeople, sendToPhones } from "../phones/service.js";
import { subscribeLive } from "../telemetry/state-cache.js";
import { nothingArmed, SecurityEngine, type SecurityDeps, type SecurityMessage } from "./engine.js";
import { listAccounts, loadSecurity, loadSecurityState, removeCode, saveSecurity, saveSecurityState, setCode, whoseCode, type Account } from "./store.js";

const NAME = "Security";

/** Words for the person (shown as they are). `code`: what the screen can act on. */
export class SecurityRefusedError extends Error {
  constructor(
    message: string,
    readonly code: "validation_error" | "code_needed" | "wrong_code" = "validation_error"
  ) {
    super(message);
  }
}

let engine: SecurityEngine | null = null;
let config: SecurityConfig = readSecurity(null);
let log: Pick<FastifyBaseLogger, "warn"> | null = null;
const warn = (what: string) => (err: unknown) => log?.warn({ err }, what);
/** One write after another, so an older state never lands on a newer one. */
let writing: Promise<void> = Promise.resolve();
const guard = new LoginGuard();

const label = (id: string) => automationItemLabel(id, knownItems.words());
/**
 * "Kitchen window" for the "Contact" of a device with that name: its own name says nothing more. Not when the
 * device has another one that could be meant.
 */
function place(id: string): string {
  const c = knownItems.item(id);
  if (!c || c.custom_name || !/^(contact|door|window|opening|motion|movement|presence|occupancy|person|siren|switch|relay|output)$/i.test(c.name.trim())) return label(id);
  const alone = knownItems.all().filter((x) => x.device_id === c.device_id && isSecuritySensor(x.kind) === isSecuritySensor(c.kind) && (isSecuritySensor(x.kind) || canCommand(x))).length === 1;
  return alone ? c.device_name : label(id);
}
const WORDS: Record<string, readonly [yes: string, no: string]> = { door: ["Open", "Closed"], motion: ["Motion", "No motion"], binary_sensor: ["Person", "No person"] };

/** The bell for everyone, and the phones of the people chosen. */
async function tell(m: SecurityMessage): Promise<void> {
  await addNotification({ source: "security", sourceName: NAME, level: m.level, title: m.title, body: m.body }, { phones: false });
  const there = new Set((await listPeople()).map((p) => p.id));
  // Everyone chosen has left Nexternel: an alarm must still reach somebody.
  const to = config.to.filter((id) => there.has(id));
  const message = { to: to.length ? to : ("everyone" as const), kind: "problems" as const, level: m.level, sourceName: NAME, title: m.title, body: m.body };
  if (!m.picture || !config.camera) return void (await sendToPhones(message));
  // The camera may take seconds: the alarm does not wait longer than this for its picture.
  const picture = await Promise.race([cameraPicture(config.camera).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 3_000))]);
  await sendToPhones({ ...message, picture });
}

let told: SecurityState | null = null;
const listeners = new Set<() => void>();

const deps: SecurityDeps = {
  now: () => Date.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  known: knownItems.known,
  exists: (id) => knownItems.item(id) !== null,
  label: place,
  happened: (id) => {
    const kind = knownItems.item(id)?.kind;
    return kind === "door" ? `${place(id)} opened` : `${place(id)}: ${kind === "motion" ? "motion" : "person"}`;
  },
  isOpen: (id) => `${place(id)} is open`,
  kind: (id) => knownItems.item(id)?.kind ?? "",
  turn: (itemId, on) => act(knownItems.item(itemId)?.kind === "switch" ? { type: "switch", itemId, on } : { type: "control", itemId, change: { on } }, NAME),
  tell: (m) => void tell(m).catch(warn("security message not sent")),
  log: (text, who) => void logActivity({ kind: "security", text, who }),
  save: (s) => {
    writing = writing.then(() => saveSecurityState(s)).catch(warn("security state not kept"));
  },
  changed: () => {
    publishChange("security");
    const now = engine?.state ?? null;
    if (now === told) return;
    told = now;
    for (const l of listeners) l();
  },
  time: (ms) => timeText(ms),
};

function needEngine(): SecurityEngine {
  if (!engine) throw new SecurityRefusedError("Security is not running yet");
  return engine;
}
const asks = (a: Pick<Account, "id" | "wall">): boolean => (config.askOn ? config.askOn.includes(a.id) : a.wall);
const accountOf = async (userId: string) => (await listAccounts()).find((a) => a.id === userId) ?? null;

/**
 * Who does it, in words ("Rey, phone"). An account that asks for a code is a screen on the wall: the
 * code says who. Wrong codes wait longer and longer, like wrong passwords.
 */
async function person(userId: string, device: string, code: unknown): Promise<string> {
  const account = await accountOf(userId);
  if (!account) throw new SecurityRefusedError("This account is switched off");
  if (!asks(account)) return `${account.name}, ${device}`;
  if (typeof code !== "string" || !code) throw new SecurityRefusedError("Your code", "code_needed");
  const may = guard.check(userId);
  if (!may.ok) throw new SecurityRefusedError(`Too many wrong codes. Try again in ${waitText(may.retryAfterMs)}.`, "wrong_code");
  const who = await whoseCode(code);
  if (who) {
    guard.succeed(userId);
    return `${who.name}, ${account.wall ? "wall screen" : account.name}`;
  }
  guard.fail(userId);
  deps.log("Wrong code", account.name);
  if (!guard.check(userId).ok && engine?.state !== "disarmed") deps.tell({ level: "warning", title: "Wrong code several times", body: account.name });
  throw new SecurityRefusedError("Wrong code", "wrong_code");
}

const isMode = (v: unknown): v is SecurityMode => v === "home" || v === "away";

export const security = {
  /** Before the automations: they use its state, and begin to write down that Nexternel is running. */
  async start(logger: Pick<FastifyBaseLogger, "warn">): Promise<void> {
    if (engine) return;
    log = logger;
    await knownItems.start(logger);
    const aliveUntil = await readAlive();
    config = await loadSecurity();
    engine = new SecurityEngine(deps, config, (await loadSecurityState()) ?? nothingArmed(Date.now()));
    told = engine.state;
    engine.wasAway(aliveUntil);
    subscribeLive(({ state }) => engine?.heard(state.capabilityId));
    setInterval(() => {
      try {
        engine?.tick();
      } catch (err) {
        warn("security: a look at the clock failed")(err);
      }
    }, 1_000);
  },
  /** After a backup was put back. */
  async reload(): Promise<void> {
    await knownItems.load();
    config = await loadSecurity();
    engine?.configure(config);
  },
  state: (): SecurityState => engine?.state ?? "disarmed",
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** For Security panels. */
  async now(userId: string): Promise<SecurityNow> {
    const e = needEngine();
    const k = e.kept;
    const account = await accountOf(userId);
    const iso = (t: number | null) => (t === null ? null : new Date(t).toISOString());
    return {
      now: new Date().toISOString(),
      phase: k.phase,
      mode: k.mode,
      since: k.by ? iso(k.since) : null,
      by: k.by,
      until: iso(k.until),
      length: k.phase === "leaving" ? config.leaveSec : config.enterSec,
      cause: k.cause && { text: k.cause.text, at: iso(k.cause.at)! },
      siren: k.siren !== null,
      silent: e.silent(),
      sensors: config.sensors.flatMap((s) => {
        const c = knownItems.item(s.itemId);
        if (!c) return [];
        const live = knownItems.known(s.itemId).live;
        const active = typeof live?.value === "boolean" ? live.value : null;
        const [yes, no] = WORDS[c.kind] ?? ["Yes", "No"];
        return [{ id: s.itemId, name: place(s.itemId), kind: c.kind, active, text: active === null ? "No signal" : active ? yes : no, used: e.used(s.itemId) }];
      }),
      askCode: account ? asks(account) : false,
    };
  },

  /** Empty: armed. Else what is in the way. */
  async arm(userId: string, device: string, body: Record<string, unknown>): Promise<SecurityProblem[]> {
    const e = needEngine();
    if (!isMode(body.mode)) throw new SecurityRefusedError("Choose Arm Home or Arm Away");
    const mode = body.mode;
    if (!config.sensors.some((s) => s[mode] && knownItems.item(s.itemId))) throw new SecurityRefusedError("No sensors yet: Settings → Security");
    const who = await person(userId, device, body.code);
    const without = Array.isArray(body.without) ? body.without.filter((x): x is string => typeof x === "string") : [];
    return e.arm(mode, who, without);
  },
  async disarm(userId: string, device: string, code: unknown): Promise<void> {
    needEngine().disarm(await person(userId, device, code));
  },
  async sirenOff(userId: string, device: string, code: unknown): Promise<void> {
    needEngine().sirenOffBy(await person(userId, device, code));
  },

  /** Settings → Security. */
  async settings(userId: string) {
    await knownItems.load();
    const [accounts, people, cameras] = await Promise.all([listAccounts(), listPeople(), listCameras()]);
    const choice = (c: ReturnType<typeof knownItems.all>[number]) => ({ id: c.id, name: place(c.id), area: c.room_name, device: c.device_name, kind: c.kind });
    const all = knownItems.all();
    return {
      // Devices no longer in Nexternel are not shown.
      config: { ...config, sensors: config.sensors.filter((s) => knownItems.item(s.itemId)), lights: config.lights.filter((id) => knownItems.item(id)), siren: config.siren && knownItems.item(config.siren) ? config.siren : null, to: config.to.filter((id) => people.some((p) => p.id === id)) },
      sensors: all.filter((c) => isSecuritySensor(c.kind)).map(choice),
      sirens: all.filter((c) => isSecuritySiren(c.kind) && canCommand(c)).map(choice),
      lights: all.filter((c) => isSecurityLight(c.kind) && canCommand(c)).map(choice),
      people: people.map(({ id, name, phones }) => ({ id, name, phones })),
      cameras: cameras.map((c) => ({ id: c.id, name: c.name })),
      accounts: accounts.map((a) => ({ id: a.id, name: a.name, wall: a.wall, code: a.code, asks: asks(a), you: a.id === userId })),
      armed: needEngine().kept.phase !== "disarmed",
    };
  },

  async change(userId: string, body: Record<string, unknown>): Promise<void> {
    const e = needEngine();
    if (e.kept.phase !== "disarmed") throw new SecurityRefusedError("Disarm first");
    const accounts = await listAccounts();
    const me = accounts.find((a) => a.id === userId);
    if (!me || asks(me)) throw new SecurityRefusedError("This account cannot change Security: it asks for a code");
    await knownItems.load();
    const next = readSecurity(body, config);
    const fits = (id: string | null, ok: (kind: string) => boolean, told: boolean) => {
      const c = id ? knownItems.item(id) : null;
      if (id && (!c || !ok(c.kind) || (told && !canCommand(c)))) throw new SecurityRefusedError("A device chosen is no longer in Nexternel");
    };
    if (body.sensors !== undefined) next.sensors.forEach((s) => fits(s.itemId, isSecuritySensor, false));
    if (body.siren !== undefined) fits(next.siren, isSecuritySiren, true);
    if (body.lights !== undefined) next.lights.forEach((id) => fits(id, isSecurityLight, true));
    if (next.askOn?.includes(userId)) throw new SecurityRefusedError("Your own account cannot ask for a code: nobody could change Security any more");
    await saveSecurity(next);
    config = next;
    e.configure(config);
    deps.log("Settings changed", me.name);
  },

  /** `code`: null removes it. */
  async setCode(userId: string, forId: string, code: unknown): Promise<void> {
    const accounts = await listAccounts();
    const me = accounts.find((a) => a.id === userId);
    const person = accounts.find((a) => a.id === forId);
    if (!me || asks(me)) throw new SecurityRefusedError("This account cannot change Security: it asks for a code");
    if (!person) throw new SecurityRefusedError("This person is no longer in Nexternel");
    if (code === null) {
      await removeCode(forId);
      return deps.log(`Code of ${person.name} removed`, me.name);
    }
    if (typeof code !== "string" || !SECURITY_CODE.test(code)) throw new SecurityRefusedError("4 to 8 digits");
    // The code says who it is, so two people cannot have the same.
    const owner = await whoseCode(code);
    if (owner && owner.id !== forId) throw new SecurityRefusedError("Choose another code");
    await setCode(forId, code);
    deps.log(`Code of ${person.name} set`, me.name);
  },

  uses: (itemIds: readonly string[]): boolean => securityItemIds(config).some((id) => itemIds.includes(id)),
};
