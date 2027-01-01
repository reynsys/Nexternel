import type { AutomationDefinition, AutomationWords, FloorPlan, SecurityConfig, SecurityMode, SecurityNow, SecurityProblem } from "@nexternel/domain";
import { pushDiagnosticError } from "./diagnostics/errorRing";
import type { CameraPlay } from "./lib/camera-player";
import { dashboardHistoryScheduler } from "./lib/dashboard-data-runtime/history-scheduler";
import { markLineDown, markLineUp } from "./lib/live-line";
import type { CalcOp, CalcWhenMissing, DashboardGridCols, EnergyKind, EnergyPeriod, EnergyPrice, FoundDevice, HomeFormat } from "@nexternel/domain";

const ACCESS_KEY = "nexternel_access_token";
const REFRESH_KEY = "nexternel_refresh_token";

/*
 * Where the sign-in is kept: localStorage stays after the browser closes ("Keep me signed in"),
 * sessionStorage ends with the tab. A renewed sign-in stays where the old one was.
 */
function readToken(key: string): string | null {
  try {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keptOnDevice(): boolean {
  try {
    return sessionStorage.getItem(ACCESS_KEY) === null;
  } catch {
    return true;
  }
}

export function getStoredAccessToken(): string | null {
  return readToken(ACCESS_KEY);
}

export function getStoredRefreshToken(): string | null {
  return readToken(REFRESH_KEY);
}

export function storeTokens(accessToken: string, refreshToken: string, keep = keptOnDevice()) {
  const store = keep ? localStorage : sessionStorage;
  (keep ? sessionStorage : localStorage).removeItem(ACCESS_KEY);
  (keep ? sessionStorage : localStorage).removeItem(REFRESH_KEY);
  store.setItem(ACCESS_KEY, accessToken);
  store.setItem(REFRESH_KEY, refreshToken);
}

/*
 * For the sign-in record (server: auth/sign-in-record.ts): what this page found saved when it opened,
 * and why a saved sign-in was last dropped. Sent with the next sign-in, so the record shows whether
 * the screen lost its saved sign-in by itself or the server turned it away.
 */
const PAGE_OPENED_AT = Date.now();
const SAVED_AT_OPEN = (() => {
  try {
    if (localStorage.getItem(ACCESS_KEY)) return "kept";
    if (sessionStorage.getItem(ACCESS_KEY)) return "this-tab";
    return "none";
  } catch {
    return "unreadable";
  }
})();
let lastDropReason: string | null = null;

function signInStartHeader(): string {
  const secs = Math.round((Date.now() - PAGE_OPENED_AT) / 1000);
  return `saved-at-open=${SAVED_AT_OPEN}; dropped=${lastDropReason ?? "-"}; page-open=${secs}s`;
}

/** reason: why the saved sign-in is dropped, for the sign-in record (none when signing in or out). */
export function clearStoredTokens(reason?: string) {
  // Only when something was saved: a later check finding it already gone keeps the first reason.
  if (reason && (readToken(ACCESS_KEY) || readToken(REFRESH_KEY))) lastDropReason = reason;
  for (const store of [localStorage, sessionStorage]) {
    store.removeItem(ACCESS_KEY);
    store.removeItem(REFRESH_KEY);
  }
  lastKnownMe = null;
}

/*
 * "Who am I" is asked by many parts of the screen at once (menus, page guards, pages). They share
 * one request while it runs, and the last answer is kept so a page opened later can show at once
 * instead of waiting — it is refreshed in the background.
 */
let meInFlight: Promise<{ user: User }> | null = null;
let lastKnownMe: User | null = null;

/** The signed-in user from the last answer, or null before the first one (or when signed out). */
export function lastKnownUser(): User | null {
  return getStoredAccessToken() ? lastKnownMe : null;
}

function fetchMe(): Promise<{ user: User }> {
  meInFlight ??= apiFetch<{ user: User }>("/api/v1/auth/me")
    .then((r) => {
      lastKnownMe = r.user;
      return r;
    })
    .finally(() => {
      meInFlight = null;
    });
  return meInFlight;
}

export function getApiBase(): string {
  const configured = import.meta.env?.VITE_API_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  if (typeof window !== "undefined") {
    // Production Docker: UI nginx proxies /api/ on the same port (8080).
    return window.location.origin;
  }
  return "http://localhost:4000";
}

export function getWsBase(): string {
  return getApiBase().replace(/^http/, "ws");
}

function apiUrl(path: string): string {
  if (path.startsWith("http")) return path;
  return `${getApiBase()}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Signing in from outside with the second check on: the password was right, the code comes next. */
export type SecondCheckAsk = { secondCheck: "app"; ticket: string };

export type TrustedScreen = { id: string; label: string; trustedAt: string; lastUsedAt: string };

type AuthResponse = {
  user: User;
  accessToken?: string;
  refreshToken?: string;
};

/** `rejected`: the server said the login is no longer valid. `unreachable`: no answer — keep the session. */
type RefreshOutcome = "ok" | "rejected" | "unreachable";

let refreshInFlight: Promise<RefreshOutcome> | null = null;

async function tryRefreshSession(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async (): Promise<RefreshOutcome> => {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) {
      clearStoredTokens("no-saved-renewal");
      return "rejected";
    }
    try {
      const res = await fetch(apiUrl("/api/v1/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (res.status === 401 || res.status === 403) {
        clearStoredTokens(`renewal-refused-${res.status}`);
        return "rejected";
      }
      if (!res.ok) return "unreachable";
      const data = (await res.json()) as AuthResponse;
      if (!data.accessToken || !data.refreshToken) {
        clearStoredTokens("renewal-answer-empty");
        return "rejected";
      }
      storeTokens(data.accessToken, data.refreshToken);
      return "ok";
    } catch {
      return "unreachable";
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function shouldAttemptRefresh(path: string): boolean {
  return (
    !path.includes("/api/v1/auth/login") &&
    !path.includes("/api/v1/auth/refresh")
  );
}

/** The server's error answer: its message for people, and its code for screens that act on it. */
async function parseErrorBody(res: Response): Promise<{ message: string; code: string | null }> {
  let message = `HTTP ${res.status}`;
  let code: string | null = null;
  try {
    const body = (await res.json()) as {
      error?: { message?: string; code?: string; debug?: Record<string, unknown> };
    };
    if (typeof body.error?.code === "string") code = body.error.code;
    if (body.error?.message) {
      message = body.error.message;
      if (body.error.debug) {
        message += ` (${JSON.stringify(body.error.debug)})`;
      }
    }
  } catch {
    /* ignore */
  }
  return { message, code };
}

async function parseErrorMessage(res: Response): Promise<string> {
  return (await parseErrorBody(res)).message;
}

/** Download a file from the API (signed in), refreshing the login once if it expired. */
async function apiDownload(path: string, fallbackName: string): Promise<{ blob: Blob; filename: string }> {
  const send = () => {
    const headers = new Headers();
    const access = getStoredAccessToken();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
      headers.set("X-Nexternel-Token", access);
    }
    return fetch(apiUrl(path), { credentials: "include", headers });
  };
  let res = await send();
  if (res.status === 401 && (await tryRefreshSession()) === "ok") res = await send();
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
  return { blob: await res.blob(), filename: match?.[1] || fallbackName };
}

/** The setup code typed on the first setup screen (asked only from the internet); sent with every setup request. */
let setupCode = "";
export function rememberSetupCode(code: string) {
  setupCode = code;
}
const setupHeaders = (): Record<string, string> => (setupCode ? { "X-Nexternel-Setup-Code": setupCode } : {});

async function postWelcomeBackup<T>(path: string, opts: { file: File; password: string; termsVersion?: string }): Promise<T> {
  const form = new FormData();
  form.append("password", opts.password);
  // Text fields before the file: the server reads them as the upload arrives.
  if (opts.termsVersion) form.append("termsVersion", opts.termsVersion);
  form.append("file", opts.file);
  const res = await fetch(apiUrl(path), { method: "POST", credentials: "include", body: form, headers: setupHeaders() });
  if (!res.ok) throw new Error(await parseErrorMessage(res));
  return res.json() as Promise<T>;
}

export const SERVER_UNREACHABLE = "Can't reach Nexternel.";

/** This screen's id, sent with every request so the "something changed" message can skip its own echo. */
export const CLIENT_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `c${Date.now()}${Math.random().toString(36).slice(2)}`;

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Content-Type") && init?.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  headers.set("X-Nexternel-Client", CLIENT_ID);
  const access = getStoredAccessToken();
  if (access) {
    headers.set("Authorization", `Bearer ${access}`);
    headers.set("X-Nexternel-Token", access);
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(path), {
      ...init,
      credentials: "include",
      headers,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    // The browser could not reach the server at all (restarting, Wi-Fi, network). Browsers word
    // this differently ("Failed to fetch", "Load failed", "NetworkError…"); say it plainly.
    const raw = err instanceof Error ? err.message : String(err);
    pushDiagnosticError({
      kind: "api",
      message: raw,
      source: path,
    });
    throw new Error(SERVER_UNREACHABLE);
  }

  if (res.status === 401 && shouldAttemptRefresh(path)) {
    const refreshed = await tryRefreshSession();
    if (refreshed === "unreachable") {
      const message = SERVER_UNREACHABLE;
      pushDiagnosticError({ kind: "api", message, source: path, status: 401 });
      throw new Error(message);
    }
    if (refreshed === "ok") {
      const retryHeaders = new Headers(init?.headers);
      if (!retryHeaders.has("Content-Type") && init?.body && !(init.body instanceof FormData)) {
        retryHeaders.set("Content-Type", "application/json");
      }
      const nextAccess = getStoredAccessToken();
      if (nextAccess) {
        retryHeaders.set("Authorization", `Bearer ${nextAccess}`);
        retryHeaders.set("X-Nexternel-Token", nextAccess);
      }
      res = await fetch(apiUrl(path), {
        ...init,
        credentials: "include",
        headers: retryHeaders,
      });
    } else {
      const message =
        "Session expired — sign in again (Sign out, or Forget saved sign-in on the sign-in page).";
      pushDiagnosticError({
        kind: "api",
        message,
        source: path,
        status: 401,
      });
      throw Object.assign(new Error(message), { status: 401 });
    }
  }

  if (!res.ok) {
    // Maintenance mode: tell the banner straight away.
    if (res.status === 503) window.dispatchEvent(new Event("nexternel:maintenance"));
    const { message, code } = await parseErrorBody(res);
    pushDiagnosticError({
      kind: "api",
      message,
      source: path,
      status: res.status,
    });
    // The answer's status and code travel with the error, so a screen can tell kinds of refusal apart.
    throw Object.assign(new Error(message), { status: res.status, code });
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return res.json() as Promise<T>;
}

/** A person's Appearance choices as stored on their account (built by `toAccountThemePrefs`). */
export type UserThemePrefs = ReturnType<typeof import("./skins/themePrefs").toAccountThemePrefs>;

export type User = {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  roleName?: string;
  isAdmin?: boolean;
  permissions?: import("./lib/permissions").RolePermissions;
  themePrefs?: UserThemePrefs;
  avatarData?: string | null;
  email?: string | null;
};

export type Health = {
  status: string;
  version: string;
  service: string;
  database?: string;
  mqtt?: string;
};

export type Capability = {
  id: string;
  deviceId: string;
  deviceName: string;
  roomId: string | null;
  roomName?: string | null;
  kind: string;
  /** Name to show: the owner's own name when set, else the device's. */
  name: string;
  /** The name the device reports. */
  originalName?: string;
  customName?: string | null;
  /** Icon id from the icon catalogue, or "auto" (by kind of reading). */
  icon?: string | null;
  unit: string | null;
  sourceType: string;
  sourceId?: string;
  /** A calculated difference: how far apart two readings are (domain degrees.ts). */
  difference?: boolean;
  hasCommand: boolean;
  /** What a device control can do. */
  features?: Record<string, unknown> | null;
  /** Status light (limits, colour); null = this reading has no light. */
  statusLight?: import("./lib/dashboard-data-runtime/status-store").CapabilityStatus | null;
  systemId?: string | null;
  areaId?: string | null;
  groupId?: string | null;
  serviceId?: string | null;
  state: {
    value: unknown;
    quality: string;
    updatedAt: string;
  } | null;
};

export type ResolvedPanelCapability = {
  id: string;
  deviceId: string;
  deviceName: string;
  kind: string;
  name: string;
  /** Icon id from the icon catalogue, or "auto" (by kind of reading). */
  icon?: string | null;
  unit: string | null;
  sourceType: string;
  sourceEntityId?: string | null;
  /** A calculated difference: how far apart two readings are (domain degrees.ts). */
  difference?: boolean;
  hasCommand: boolean;
  features?: Record<string, unknown> | null;
  systemId: string | null;
  areaId: string | null;
  groupId: string | null;
  areaName: string | null;
  state: Capability["state"];
};

export type PanelResolveScopeRequest = {
  areaIds?: string[];
  systemIds?: string[];
  groupIds?: string[];
  contentMode?: "auto" | "manual";
  capabilityIds?: string[];
  cameraIds?: string[];
  inheritSectionArea?: boolean;
};

export type PanelResolveRequest = {
  panelKind: string;
  panelScope?: PanelResolveScopeRequest;
  /** The list to choose a panel's items from (its editor): Press to Start automations are in it too. */
  forPicking?: boolean;
};

export type PanelResolveResult = {
  panelKind: string;
  panelScope: {
    inheritSectionArea?: boolean;
    areaIds: string[];
    systemIds: string[];
    groupIds: string[];
    contentMode?: "auto" | "manual";
    capabilityIds: string[];
    cameraIds: string[];
  };
  capabilities: ResolvedPanelCapability[];
};

/** @deprecated use ResolvedPanelCapability */
export type ResolvedViewCapability = ResolvedPanelCapability;

/** A new password or "Sign out everywhere else" sends this screen a fresh login: keep it. */
function keepFreshLogin<T extends { accessToken?: string; refreshToken?: string }>(data: T): T {
  if (data.accessToken && data.refreshToken) storeTokens(data.accessToken, data.refreshToken);
  return data;
}

export function rememberAuth(data: AuthResponse, keep = true) {
  if (data.accessToken && data.refreshToken) {
    storeTokens(data.accessToken, data.refreshToken, keep);
  }
}

export type LiveEvent = {
  type: string;
  state?: {
    capabilityId: string;
    value: unknown;
    quality: string;
    updatedAt: string;
  };
  states?: {
    capabilityId: string;
    value: unknown;
    quality: string;
    updatedAt: string;
  }[];
  message?: string;
};

/** How often a line asks Nexternel "are you there?" (the server answers "pong"). */
export const LIVE_PING_MS = 25_000;
/** How long a line waits to hear Nexternel (after connecting, or after asking) before giving up on it. */
export const LIVE_ANSWER_MS = 10_000;
/** While a line is away, Nexternel is asked by an ordinary request: this often, sooner after no answer. */
export const LIVE_ASK_MS = 10_000;
const LIVE_ASK_AGAIN_MS = 3_000;
/** The first question waits a moment: most lines come straight back. */
export const LIVE_ASK_FIRST_MS = 1_500;
const LIVE_ASK_WAIT_MS = 5_000;
/** The longest wait between two tries to connect; shorter while Nexternel answers ordinary requests. */
const LIVE_RETRY_MAX_MS = 30_000;
const LIVE_RETRY_ANSWERED_MS = 5_000;

/** What a line would hear first, by an ordinary request. Null: Nexternel does not answer. */
async function askLive(channel?: "changes"): Promise<LiveEvent[] | null> {
  try {
    const path = `/api/v1/live${channel ? `?channel=${channel}` : ""}`;
    return (await apiFetch<{ events: LiveEvent[] }>(path, { signal: AbortSignal.timeout(LIVE_ASK_WAIT_MS) })).events;
  } catch (err) {
    // A refusal is an answer too (signed out).
    const status = (err as { status?: number }).status;
    return status !== undefined && status < 500 ? [] : null;
  }
}

/**
 * One live line to Nexternel. channel "changes": only the "something changed" messages
 * (see lib/live-changes.ts); without: the readings.
 * A line can break without closing (Wi-Fi drops, the screen sleeps, a router restarts): the browser
 * then still thinks it is open and the screen stops hearing anything. So the line asks Nexternel
 * "are you there?" every 25 s and gives up when no answer comes; it then connects again, and the
 * new connection's first message brings everything up to date.
 * A browser can also hold a new line back while Nexternel answers everything else (Firefox, after a
 * connection that hangs). So while a line is away its first messages are asked for by an ordinary
 * request: the screen stays up to date, and only when that gets no answer either is Nexternel out of
 * reach (lib/live-line.ts, for the "Can't reach Nexternel right now." message).
 */
export function connectLiveSocket(onEvent: (ev: LiveEvent) => void, channel?: "changes"): () => void {
  const line = {};
  let closedByCaller = false;
  let ws: WebSocket | null = null;
  let pingTimer: number | null = null;
  let answerTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;
  let connecting = false;
  /** Away: the line does not hear Nexternel. Answered: it answers ordinary requests meanwhile. */
  let away = false;
  let answered = false;
  let askTimer: number | null = null;
  let question = 0;

  function clearAsk() {
    question += 1; // an answer still on its way no longer counts
    if (askTimer !== null) {
      window.clearTimeout(askTimer);
      askTimer = null;
    }
  }

  function askAfter(ms: number) {
    clearAsk();
    askTimer = window.setTimeout(() => void ask(), ms);
  }

  async function ask() {
    clearAsk();
    if (closedByCaller || !away) return;
    if (document.visibilityState === "hidden") return; // asked when the page is back on screen
    const mine = question;
    const events = await askLive(channel);
    if (mine !== question || closedByCaller || !away) return;
    answered = events !== null;
    if (events) {
      markLineUp(line);
      for (const ev of events) onEvent(ev);
    } else {
      markLineDown(line);
    }
    askAfter(answered ? LIVE_ASK_MS : LIVE_ASK_AGAIN_MS);
  }

  function lineAway() {
    if (closedByCaller || away) return;
    away = true;
    answered = false;
    markLineDown(line);
    askAfter(LIVE_ASK_FIRST_MS);
  }

  function lineBack() {
    away = false;
    clearAsk();
    markLineUp(line);
  }

  function clearPing() {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function clearAnswer() {
    if (answerTimer !== null) {
      window.clearTimeout(answerTimer);
      answerTimer = null;
    }
  }

  function clearReconnect() {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  /** Forget the current connection without waiting for the browser to notice it is gone. */
  function dropSocket() {
    clearPing();
    clearAnswer();
    if (!ws) return;
    const old = ws;
    ws = null;
    old.onopen = null;
    old.onclose = null;
    old.onerror = null;
    old.onmessage = null;
    try {
      old.close();
    } catch {
      /* ignore */
    }
  }

  /** Expect to hear Nexternel within LIVE_ANSWER_MS; otherwise the line is broken. */
  function expectAnswer(socket: WebSocket) {
    if (answerTimer !== null) return;
    answerTimer = window.setTimeout(() => {
      answerTimer = null;
      if (ws !== socket || closedByCaller) return;
      lineLost();
    }, LIVE_ANSWER_MS);
  }

  function lineLost() {
    connecting = false;
    dropSocket();
    lineAway();
    scheduleReconnect();
  }

  function scheduleReconnect() {
    if (closedByCaller) return;
    clearReconnect();
    const delay = Math.min(answered ? LIVE_RETRY_ANSWERED_MS : LIVE_RETRY_MAX_MS, 1000 * 2 ** Math.min(attempt, 5));
    attempt += 1;
    reconnectTimer = window.setTimeout(() => {
      void openSocket();
    }, delay);
  }

  async function openSocket() {
    if (closedByCaller || connecting) return;
    connecting = true;
    clearPing();

    try {
      // Ensure access token is fresh before WS auth (token is checked only at connect).
      let token = getStoredAccessToken();
      if (!token) {
        const ok = (await tryRefreshSession()) === "ok";
        if (!ok || closedByCaller) {
          connecting = false;
          lineAway();
          scheduleReconnect();
          return;
        }
        token = getStoredAccessToken();
      }
      if (!token) {
        connecting = false;
        lineAway();
        scheduleReconnect();
        return;
      }

      // If the stored access token is already expired, refresh first.
      try {
        const payload = JSON.parse(atob(token.split(".")[1] ?? "")) as { exp?: number };
        if (typeof payload.exp === "number" && payload.exp * 1000 < Date.now() + 15_000) {
          await tryRefreshSession();
          token = getStoredAccessToken() ?? token;
        }
      } catch {
        /* non-JWT or opaque — continue */
      }

      if (closedByCaller) {
        connecting = false;
        return;
      }

      dropSocket();

      const url = `${getWsBase()}/api/v1/ws?access_token=${encodeURIComponent(token)}${channel ? `&channel=${channel}` : ""}`;
      const socket = new WebSocket(url);
      ws = socket;
      // Nexternel greets every new connection at once; no greeting means it cannot be reached.
      expectAnswer(socket);

      socket.onopen = () => {
        connecting = false;
        clearPing();
        pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: "ping" }));
            expectAnswer(socket);
          }
        }, LIVE_PING_MS);
      };

      socket.onmessage = (msg) => {
        // Anything from Nexternel (greeting, news, "pong") shows the line works.
        clearAnswer();
        attempt = 0;
        lineBack();
        try {
          const data = JSON.parse(String(msg.data)) as LiveEvent;
          onEvent(data);
        } catch {
          /* ignore */
        }
      };

      socket.onerror = () => {
        /* onclose will reconnect */
      };

      socket.onclose = () => {
        if (ws !== socket) return;
        lineLost();
      };
    } catch {
      connecting = false;
      if (!closedByCaller) {
        lineAway();
        scheduleReconnect();
      }
    }
  }

  function onVisibilityOrOnline() {
    if (closedByCaller) return;
    if (document.visibilityState === "hidden") return;
    if (away) void ask();
    if (ws && ws.readyState === WebSocket.OPEN) {
      // Back from sleep or a network change: the line may look open but be gone. Ask at once.
      ws.send(JSON.stringify({ type: "ping" }));
      expectAnswer(ws);
      return;
    }
    if (connecting && ws) return; // already connecting; its own wait gives up if it hangs
    // Tab woke / network back — reconnect promptly
    attempt = 0;
    clearReconnect();
    void openSocket();
  }

  document.addEventListener("visibilitychange", onVisibilityOrOnline);
  window.addEventListener("online", onVisibilityOrOnline);

  void openSocket();

  return () => {
    closedByCaller = true;
    clearReconnect();
    dropSocket();
    clearAsk();
    markLineUp(line);
    document.removeEventListener("visibilitychange", onVisibilityOrOnline);
    window.removeEventListener("online", onVisibilityOrOnline);
  };
}

export type ServerDiagnostics = {
  status: string;
  version: string;
  service: string;
  database: string;
  mqtt: string;
  mqttError: string | null;
  capabilityKindsRegistered: number;
  counts: {
    capabilities: number | null;
    capabilityBindings: number | null;
    v3Dashboards: number | null;
    devicesEnabled?: number | null;
    devicesOnline?: number | null;
    devicesOffline?: number | null;
  };
  process: {
    uptimeSeconds: number;
    nodeVersion: string;
  };
};

export type PipelineStageStatus = "pass" | "fail" | "unknown" | "warn";

export type PipelineStage = {
  id: string;
  label: string;
  status: PipelineStageStatus;
  detail: string;
};

export type DevicePipelineDiagnostic = {
  deviceId: string;
  name: string;
  driver: string;
  protocol: "shelly-gen1" | "shelly-gen3" | "esphome" | "other";
  area: string | null;
  mqttTopicPrefix: string;
  ipAddress: string | null;
  isOnline: boolean;
  connectivityState?: "online" | "no_recent_data" | "offline";
  lastSeenAt: string | null;
  subscriptionTopic: string;
  apiSubscribed: boolean;
  messagesObserved: number;
  lastObservedMessage: {
    topic: string;
    at: string;
    kind: string;
    payloadPreview: string;
  } | null;
  capabilities: {
    id: string | null;
    name: string;
    kind: string;
    expectedStateTopic: string | null;
    expectedCommandTopic: string | null;
    bindingStateTopic: string | null;
    bindingCommandTopic: string | null;
    telemetryQuality: string | null;
    telemetryUpdatedAt: string | null;
    stages: PipelineStage[];
  }[];
  pipeline: PipelineStage[];
  breakAt: string | null;
  summary: string;
};

export type LivePipelineDiagnostics = {
  measuredAt: string;
  mqtt: Record<string, unknown>;
  summary: {
    devicesTotal: number;
    devicesWithTraffic: number;
    devicesWithoutTraffic: number;
    devicesBrokenAtPublish: number;
    devicesBrokenAtSubscription: number;
    devicesBrokenAtTelemetry: number;
    observationRingSize: number;
    unmatchedMessageCount: number;
  };
  byProtocol: Record<
    string,
    { count: number; withTraffic: number; withoutTraffic: number; breakCounts: Record<string, number> }
  >;
  devices: DevicePipelineDiagnostic[];
  recentUnmatchedTopics: { topic: string; at: string; payloadPreview: string }[];
};

export type MqttDeviceLogin = { username: string; password: string; address: string | null; name: string; port: number };
export type MqttMessagePart = { path: string[]; value: string | number | boolean };
export type MqttHeardMessage = { topic: string; payload: string; at: string; kept: boolean; count: number; parts: MqttMessagePart[] };
export type MqttHeard = { listening: boolean; messages: MqttHeardMessage[]; logins: string[] };
export type MqttDeviceAdd = {
  name: string;
  roomId: string | null;
  login: string | null;
  presence: { topic: string; path?: string[]; online: string; offline: string } | null;
  items: { kind: string; name: string; unit: string | null; stateTopic: string; commandTopic: string | null; path: string[]; on?: string; off?: string }[];
};

export const api = {
  health: () => apiFetch<Health>("/api/v1/health"),

  diagnostics: () => apiFetch<ServerDiagnostics>("/api/v1/diagnostics"),

  diagnosticsPipeline: (opts?: { protocol?: string; deviceId?: string }) => {
    const params = new URLSearchParams();
    if (opts?.protocol) params.set("protocol", opts.protocol);
    if (opts?.deviceId) params.set("deviceId", opts.deviceId);
    const q = params.toString();
    return apiFetch<LivePipelineDiagnostics>(
      `/api/v1/diagnostics/pipeline${q ? `?${q}` : ""}`
    );
  },

  diagnosticsMqttSniff: (durationMs = 30_000) =>
    apiFetch<{ ok: boolean; message: string; durationMs: number }>(
      "/api/v1/diagnostics/mqtt/sniff",
      {
        method: "POST",
        body: JSON.stringify({ durationMs }),
      }
    ),

  /** keep: stay signed in after the browser closes (else only until this tab is closed). */
  async login(username: string, password: string, keep = true) {
    clearStoredTokens();
    const data = await apiFetch<AuthResponse | SecondCheckAsk>("/api/v1/auth/login", {
      method: "POST",
      headers: { "X-Nexternel-Sign-In-Start": signInStartHeader() },
      body: JSON.stringify({ username, password }),
    });
    // From outside with the second check on: the code comes next (loginCode).
    if ("secondCheck" in data) return data;
    if (!data.accessToken || !data.refreshToken) {
      throw new Error("Login response missing tokens from API");
    }
    rememberAuth(data, keep);
    return data;
  },

  /** The second step: the code from the Authenticator app. trust: this phone skips the code from now on. */
  async loginCode(ticket: string, code: string, trust: boolean, keep = true) {
    const data = await apiFetch<AuthResponse>("/api/v1/auth/login/code", {
      method: "POST",
      body: JSON.stringify({ ticket, code, trust }),
    });
    if (!data.accessToken || !data.refreshToken) {
      throw new Error("Login response missing tokens from API");
    }
    rememberAuth(data, keep);
    return data;
  },

  secondCheck: () =>
    apiFetch<{ state: "off" | "on" | "broken"; trusted: TrustedScreen[] }>("/api/v1/auth/second-check"),

  secondCheckStart: () =>
    apiFetch<{ key: string; accountName: string; link: string; qrSvg: string }>("/api/v1/auth/second-check/start", {
      method: "POST",
      body: "{}",
    }),

  secondCheckConfirm: (code: string) =>
    apiFetch<{ ok: boolean }>("/api/v1/auth/second-check/confirm", { method: "POST", body: JSON.stringify({ code }) }),

  secondCheckOff: (password: string, code?: string) =>
    apiFetch<{ ok: boolean }>("/api/v1/auth/second-check/off", { method: "POST", body: JSON.stringify({ password, code }) }),

  removeTrustedScreen: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/auth/second-check/trusted/${id}`, { method: "DELETE" }),

  /** Administrator: turn off someone's second check (they lost their phone). */
  userSecondCheckOff: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/users/${id}/second-check-off`, { method: "POST", body: "{}" }),

  async logout() {
    // Signed out on this phone: its messages stop too (the app removes its own key from Nexternel).
    try {
      (window as unknown as { NexternelPhone?: { stopMessages?: (signedOut: boolean) => void } }).NexternelPhone?.stopMessages?.(true);
    } catch {
      /* an older app has no messages */
    }
    try {
      await apiFetch<{ ok: boolean }>("/api/v1/auth/logout", { method: "POST" });
    } finally {
      clearStoredTokens();
    }
  },

  me: () => fetchMe(),

  patchMe: (body: {
    displayName?: string | null;
    password?: string;
    email?: string | null;
    themePrefs?: UserThemePrefs;
    avatarData?: string | null;
  }) =>
    apiFetch<{ user: User; accessToken?: string; refreshToken?: string }>("/api/v1/auth/me", {
      method: "PATCH",
      body: JSON.stringify(body),
    }).then(keepFreshLogin),

  /** Every other screen signed in to this account has to sign in again; this one stays signed in. */
  signOutElsewhere: () =>
    apiFetch<{ ok: boolean; user: User; accessToken?: string; refreshToken?: string }>(
      "/api/v1/auth/sign-out-elsewhere",
      { method: "POST" }
    ).then(keepFreshLogin),

  rooms: () => apiFetch<{ rooms: AreaRecord[] }>("/api/v1/rooms"),

  createRoom: (body: { name: string; description?: string; sortOrder?: number; icon?: string | null }) =>
    apiFetch<{ room: AreaRecord }>("/api/v1/rooms", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateRoom: (id: string, body: { name?: string; description?: string | null; sortOrder?: number; icon?: string | null }) =>
    apiFetch<{ room: AreaRecord }>(`/api/v1/rooms/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  /** The order of the areas, first = top. */
  reorderRooms: (orderedIds: string[]) =>
    apiFetch<{ ok: boolean }>("/api/v1/rooms/reorder", { method: "POST", body: JSON.stringify({ orderedIds }) }),

  deleteRoom: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/rooms/${id}`, { method: "DELETE" }),

  /** The home's floor plan (drawn on the Areas page). */
  /** The plan, the names of the Areas drawn on it, and today's sunrise and sunset where the home is (null: place not set). */
  floorPlan: () =>
    apiFetch<{ plan: FloorPlan; areas: { id: string; name: string }[]; sun: { sunrise: number; sunset: number } | null }>("/api/v1/floor-plan"),
  saveFloorPlan: (plan: FloorPlan) => apiFetch<{ plan: FloorPlan }>("/api/v1/floor-plan", { method: "PUT", body: JSON.stringify({ plan }) }),

  devices: () =>
    apiFetch<{ devices: DeviceRecord[] }>("/api/v1/devices"),

  createDevice: (body: {
    name: string;
    roomId?: string | null;
    mqttTopicPrefix: string;
    esphomeName?: string | null;
    firmwareType?: "esphome" | "shelly";
    shellyChannel?: number;
    shellySwitchCount?: number;
    shellyModelId?: string;
    shellyGen?: 1 | 2;
    ipAddress?: string | null;
    macAddress?: string | null;
    sensors?: EsphomeSensorInput[];
    relays?: EsphomeRelayInput[];
  }) =>
    apiFetch<{ device: DeviceRecord }>("/api/v1/devices", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  /** Wi-Fi for your devices: the Wi-Fi boards join (the password is never sent back). */
  devicesWifi: () => apiFetch<{ ssid: string | null; passwordSet: boolean }>("/api/v1/devices-wifi"),
  saveDevicesWifi: (body: { ssid: string; password: string }) =>
    apiFetch<{ ssid: string | null; passwordSet: boolean }>("/api/v1/devices-wifi", {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  /** Pair a Zherodius device with the code shown on its own page; it becomes a device in Nexternel. */
  zherodiusPair: (body: { address: string; code: string; roomId: string | null }) =>
    apiFetch<{ ok: true; deviceId: string; name: string; online: boolean; switches: number; lights: number; readings: number }>("/api/v1/zherodius/pair", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  /** Ask a Zherodius device to look for a newer version now; gives the newer version it found (null: none). Nothing is installed. */
  zherodiusCheckUpdate: (deviceId: string) =>
    apiFetch<{ ok: true; latest: string | null; version: string }>(`/api/v1/zherodius/${encodeURIComponent(deviceId)}/check-update`, { method: "POST" }),

  /** Devices this one may replace (same name), with which items would keep their panels. */
  deviceReplaceCandidates: (deviceId: string) =>
    apiFetch<{ candidates: DeviceReplaceCandidate[] }>(`/api/v1/devices/${encodeURIComponent(deviceId)}/replaces`),

  /** This device replaces an earlier one: its items, panels and names move here; the earlier one is removed. */
  deviceReplace: (deviceId: string, oldDeviceId: string) =>
    apiFetch<{ ok: true; moved: number; removed: number }>(`/api/v1/devices/${encodeURIComponent(deviceId)}/replaces`, {
      method: "POST",
      body: JSON.stringify({ oldDeviceId }),
    }),

  /** Devices → Add device → Search my home (only listens; changes nothing). */
  /** Devices → Add device → MQTT device: the device's own login (shown once) and where it connects. */
  mqttDeviceLogin: (name: string) =>
    apiFetch<MqttDeviceLogin>("/api/v1/mqtt-devices/login", { method: "POST", body: JSON.stringify({ name }) }),
  /** The add window closed without adding the device: its login stops working. */
  mqttDeviceForgetLogin: (username: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/mqtt-devices/login/${encodeURIComponent(username)}`, { method: "DELETE" }),
  /** Keep listening for messages no device owns yet; what has been heard. */
  mqttDeviceListen: () => apiFetch<MqttHeard>("/api/v1/mqtt-devices/listen", { method: "POST", body: "{}" }),
  /** Add the MQTT device with the readings and switches chosen. */
  mqttDeviceAdd: (body: MqttDeviceAdd) =>
    apiFetch<{ device: { id: string } }>("/api/v1/mqtt-devices", { method: "POST", body: JSON.stringify(body) }),
  /** A new password for a hand-added MQTT device's own login. */
  mqttDeviceNewPassword: (deviceId: string) =>
    apiFetch<MqttDeviceLogin>(`/api/v1/mqtt-devices/${encodeURIComponent(deviceId)}/new-password`, { method: "POST", body: "{}" }),

  /** Devices → Add device → Matter device: how connecting it goes; what it can do once connected. */
  matterConnectState: () => apiFetch<MatterConnectState>("/api/v1/matter/connect"),
  /** Connect a Matter device with its setup code (answers at once). */
  matterConnect: (body: { code: string; name: string }) =>
    apiFetch<{ ok: true }>("/api/v1/matter/connect", { method: "POST", body: JSON.stringify(body) }),
  /** The add window closed without adding the device: it is let go. */
  matterConnectDrop: () => apiFetch<{ ok: true }>("/api/v1/matter/connect", { method: "DELETE" }),
  /** Add the connected Matter device with the items chosen. */
  matterDeviceAdd: (body: { name: string; roomId: string | null; items: { slug: string; name: string }[] }) =>
    apiFetch<{ device: { id: string } }>("/api/v1/matter/devices", { method: "POST", body: JSON.stringify(body) }),

  /** Devices → Add device → Zigbee device: the sticks plugged in; how connecting a device goes. */
  zigbeeSticks: () => apiFetch<ZigbeeSticks>("/api/v1/zigbee/sticks"),
  zigbeeConnectState: () => apiFetch<ZigbeeConnectState>("/api/v1/zigbee/connect"),
  /** Look for a new Zigbee device (answers at once). */
  zigbeeConnect: (body: { name: string; stick: string | null }) =>
    apiFetch<{ ok: true }>("/api/v1/zigbee/connect", { method: "POST", body: JSON.stringify(body) }),
  /** The add window closed without adding the device: it is let go. */
  zigbeeConnectDrop: () => apiFetch<{ ok: true }>("/api/v1/zigbee/connect", { method: "DELETE" }),
  /** Add the connected Zigbee device with the items chosen. */
  zigbeeDeviceAdd: (body: { name: string; roomId: string | null; items: { slug: string; name: string }[] }) =>
    apiFetch<{ device: { id: string } }>("/api/v1/zigbee/devices", { method: "POST", body: JSON.stringify(body) }),

  /** Calculated readings: what can be chosen (with the values now), add one, change one. */
  calculatedReadings: () => apiFetch<{ readings: CalcReading[] }>("/api/v1/calculated/readings"),
  calculatedAdd: (body: CalcBody) => apiFetch<{ device: { id: string } }>("/api/v1/calculated", { method: "POST", body: JSON.stringify(body) }),
  /** A Nexternel switch: a switch with no device behind it. */
  nexternelSwitchAdd: (body: { name: string; roomId: string | null }) =>
    apiFetch<{ device: { id: string } }>("/api/v1/nexternel-switches", { method: "POST", body: JSON.stringify(body) }),
  nexternelSwitchChange: (deviceId: string, body: { name: string; roomId: string | null }) =>
    apiFetch<{ ok: true }>(`/api/v1/nexternel-switches/${encodeURIComponent(deviceId)}`, { method: "PUT", body: JSON.stringify(body) }),
  calculatedChange: (deviceId: string, body: CalcBody) =>
    apiFetch<{ ok: true }>(`/api/v1/calculated/${encodeURIComponent(deviceId)}`, { method: "PUT", body: JSON.stringify(body) }),

  /** Settings → General: time zone, clock, dates, first day of the week, wind. */
  general: () => apiFetch<{ general: General }>("/api/v1/general"),
  generalChange: (change: Partial<General>) => apiFetch<{ general: General }>("/api/v1/general", { method: "PUT", body: JSON.stringify(change) }),
  /** Energy panels: use and cost in a period; the power now. */
  energyUse: (period: EnergyPeriod, date: string | null, compare = false) => apiFetch<EnergyUse>(`/api/v1/energy/use?period=${period}${date ? `&date=${date}` : ""}${compare ? "&compare=1" : ""}`),
  /** Arm / Disarm. */
  security: () => apiFetch<SecurityNow>("/api/v1/security"),
  securityArm: (body: { mode: SecurityMode; without?: string[]; code?: string }) => apiFetch<{ problems: SecurityProblem[] }>("/api/v1/security/arm", { method: "POST", body: JSON.stringify(body) }),
  securityDisarm: (code?: string) => apiFetch<{ ok: true }>("/api/v1/security/disarm", { method: "POST", body: JSON.stringify({ code }) }),
  securitySirenOff: (code?: string) => apiFetch<{ ok: true }>("/api/v1/security/siren-off", { method: "POST", body: JSON.stringify({ code }) }),
  /** Settings → Security. */
  securitySettings: () => apiFetch<SecuritySettings>("/api/v1/security/settings"),
  securityChange: (change: Partial<SecurityConfig>) => apiFetch<{ ok: true }>("/api/v1/security/settings", { method: "PUT", body: JSON.stringify(change) }),
  /** null removes it. */
  securityCode: (userId: string, code: string | null) =>
    apiFetch<{ ok: true }>(`/api/v1/security/codes/${encodeURIComponent(userId)}`, code === null ? { method: "DELETE" } : { method: "PUT", body: JSON.stringify({ code }) }),

  energyNow: () => apiFetch<EnergyNow>("/api/v1/energy/now"),
  /** Settings → Energy. */
  energySettings: () => apiFetch<EnergySettings>("/api/v1/energy/settings"),
  energySourceAdd: (body: EnergySourceBody) => apiFetch<{ id: string }>("/api/v1/energy/sources", { method: "POST", body: JSON.stringify(body) }),
  energySourceChange: (id: string, body: EnergySourceBody) => apiFetch<{ ok: true }>(`/api/v1/energy/sources/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) }),
  energySourceRemove: (id: string) => apiFetch<{ ok: true }>(`/api/v1/energy/sources/${encodeURIComponent(id)}`, { method: "DELETE" }),
  energyDevices: (ids: string[]) => apiFetch<{ ok: true }>("/api/v1/energy/devices", { method: "PUT", body: JSON.stringify({ ids }) }),
  energyLook: (look: { id: string } & EnergyLook) => apiFetch<{ ok: true }>("/api/v1/energy/look", { method: "PUT", body: JSON.stringify(look) }),
  energyCosts: (costs: boolean) => apiFetch<{ ok: true }>("/api/v1/energy/costs", { method: "PUT", body: JSON.stringify({ costs }) }),
  energyCurrency: (currency: string) => apiFetch<{ ok: true }>("/api/v1/energy/currency", { method: "PUT", body: JSON.stringify({ currency }) }),

  homeNetworkSearch: () =>
    apiFetch<{ devices: FoundDevice[] }>("/api/v1/home-network/search", { method: "POST", body: "{}" }),

  /** Bring one found device into Nexternel. */
  homeNetworkBringIn: (device: FoundDevice, extra?: { password?: string; name?: string; roomId?: string | null }) =>
    apiFetch<{ deviceId: string; name: string; message: string }>("/api/v1/home-network/bring-in", {
      method: "POST",
      body: JSON.stringify({ device, ...extra }),
    }),

  octopusSettings: () =>
    apiFetch<{ settings: OctopusSettingsPublic }>("/api/v1/octopus/settings"),

  updateOctopusSettings: (body: {
    accountNumber?: string;
    apiKey?: string;
    electricityDeviceId?: string;
    enabled?: boolean;
    pollIntervalSec?: number;
  }) =>
    apiFetch<{ settings: OctopusSettingsPublic }>("/api/v1/octopus/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  discoverOctopusDevice: () =>
    apiFetch<{
      electricityDeviceId: string | null;
      gasDeviceId: string | null;
      settings: OctopusSettingsPublic;
    }>("/api/v1/octopus/discover-device", { method: "POST", body: JSON.stringify({}) }),

  testOctopusPoll: () =>
    apiFetch<{
      liveDemandW: number | null;
      electricityTodayKwh: number | null;
      gasTodayKwh: number | null;
      cooldown?: boolean;
      message?: string;
      liveStates: {
        power: unknown;
        electricityToday: unknown;
        gasToday: unknown;
      };
      settings: OctopusSettingsPublic;
    }>("/api/v1/octopus/test-poll", { method: "POST", body: JSON.stringify({}) }),

  updateDevice: (
    id: string,
    body: {
      name?: string;
      roomId?: string | null;
      mqttTopicPrefix?: string;
      esphomeName?: string | null;
      ipAddress?: string | null;
      macAddress?: string | null;
      isEnabled?: boolean;
    }
  ) =>
    apiFetch<{ device: DeviceRecord }>(`/api/v1/devices/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteDevice: (id: string, options?: { deleteYaml?: boolean }) => {
    const params =
      options?.deleteYaml === undefined
        ? ""
        : `?deleteYaml=${options.deleteYaml ? "true" : "false"}`;
    return apiFetch<{ ok: boolean }>(`/api/v1/devices/${id}${params}`, {
      method: "DELETE",
    });
  },

  cameras: () => apiFetch<{ cameras: CameraRecord[] }>("/api/v1/cameras"),

  getCamera: (id: string) =>
    apiFetch<{ camera: CameraRecord }>(`/api/v1/cameras/${id}`),

  cameraPresets: () =>
    apiFetch<{ presets: CameraBrandPreset[] }>("/api/v1/cameras/presets"),

  createCamera: (body: {
    name: string;
    streamId: string;
    host: string;
    port?: number;
    path: string;
    username?: string;
    password?: string;
    areaId?: string | null;
    enabled?: boolean;
    sortOrder?: number;
  }) =>
    apiFetch<{ camera: CameraRecord }>("/api/v1/cameras", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  updateCamera: (
    id: string,
    body: {
      name?: string;
      streamId?: string;
      host?: string;
      port?: number;
      path?: string;
      username?: string;
      password?: string;
      areaId?: string | null;
      enabled?: boolean;
      sortOrder?: number;
    }
  ) =>
    apiFetch<{ camera: CameraRecord }>(`/api/v1/cameras/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteCamera: (id: string) =>
    apiFetch<void>(`/api/v1/cameras/${id}`, { method: "DELETE" }),

  cameraPlay: (id: string) =>
    apiFetch<{ play: CameraPlay }>(`/api/v1/cameras/${id}/play`),

  esphomeCatalog: () =>
    apiFetch<{
      configs: EsphomeCatalogEntry[];
      yamlStatus?: {
        markedMissing: { id: string; name: string }[];
        restored: { id: string; name: string }[];
      };
      pruned?: { id: string; name: string }[];
    }>("/api/v1/devices/esphome-catalog"),

  esphomeSuggest: (name: string) =>
    apiFetch<EsphomeImportSuggestion>(
      `/api/v1/devices/esphome-suggest?name=${encodeURIComponent(name)}`
    ),

  esphomeBuilderValidate: (config: unknown) =>
    apiFetch<EsphomeBuilderValidation>(
      "/api/v1/v4/devices/esphome/builder/validate",
      { method: "POST", body: JSON.stringify({ config }) }
    ),

  esphomeBuilderPreview: (config: unknown, roomId?: string | null) =>
    apiFetch<EsphomeBuilderPreview>(
      "/api/v1/v4/devices/esphome/builder/preview",
      { method: "POST", body: JSON.stringify({ config, roomId: roomId ?? null }) }
    ),

  esphomeBuilderCreate: (config: unknown, roomId?: string | null) =>
    apiFetch<EsphomeBuilderCreateResult>(
      "/api/v1/v4/devices/esphome/builder/create",
      { method: "POST", body: JSON.stringify({ config, roomId: roomId ?? null }) }
    ),

  esphomeBuilderGetConfig: (deviceId: string) =>
    apiFetch<{ ok: boolean; config: unknown }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/builder-config`
    ),

  esphomeBuilderUpdate: (deviceId: string, config: unknown, roomId?: string | null) =>
    apiFetch<EsphomeBuilderCreateResult>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/builder`,
      { method: "PUT", body: JSON.stringify({ config, roomId: roomId ?? null }) }
    ),

  esphomeAdoptManaged: (deviceId: string) =>
    apiFetch<{
      ok: boolean;
      deviceId: string;
      managementMode: string;
      firmwareReplaced?: boolean;
    }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/adopt-managed`,
      { method: "POST" }
    ),

  esphomeRestoreYaml: (deviceId: string) =>
    apiFetch<{ ok: boolean; deviceId: string; yamlPath: string; lifecycleState: string }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/restore-yaml`,
      { method: "POST" }
    ),

  esphomeDeviceYaml: (deviceId: string) =>
    apiFetch<{ yaml: string; path: string; managementMode?: string | null }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/yaml`
    ),

  esphomeBuildPrerequisites: () =>
    apiFetch<EsphomeBuildPrerequisites>("/api/v1/v4/devices/esphome/build-prerequisites"),

  esphomeCompile: (deviceId: string) =>
    apiFetch<EsphomeCompileResult>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/compile`,
      { method: "POST" }
    ),

  esphomeDownloadFirmware: async (deviceId: string) => {
    const headers = new Headers();
    const access = getStoredAccessToken();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
      headers.set("X-Nexternel-Token", access);
    }
    const path = `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/firmware`;
    let res = await fetch(apiUrl(path), {
      credentials: "include",
      headers,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        const next = getStoredAccessToken();
        const retryHeaders = new Headers();
        if (next) {
          retryHeaders.set("Authorization", `Bearer ${next}`);
          retryHeaders.set("X-Nexternel-Token", next);
        }
        res = await fetch(apiUrl(path), {
          credentials: "include",
          headers: retryHeaders,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || "firmware.factory.bin";
    return { blob, filename };
  },

  esphomeUpload: (deviceId: string) =>
    apiFetch<EsphomeCompileResult>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/upload`,
      { method: "POST" }
    ),

  esphomeValidateYaml: (deviceId: string) =>
    apiFetch<{ ok: boolean; log: string }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/yaml/validate`,
      { method: "POST" }
    ),

  esphomeSaveDeviceYaml: (deviceId: string, yaml: string) =>
    apiFetch<{ ok: boolean; log: string; managementMode: string; yamlPath: string }>(
      `/api/v1/v4/devices/esphome/${encodeURIComponent(deviceId)}/yaml`,
      { method: "PUT", body: JSON.stringify({ yaml }) }
    ),

  v4EsphomePreview: (yamlName: string, roomId?: string | null) => {
    const q = new URLSearchParams({ yamlName });
    if (roomId) q.set("roomId", roomId);
    return apiFetch<{ manifest: unknown; mapped: EsphomeBuilderMapped[] }>(
      `/api/v1/v4/devices/esphome/preview?${q}`
    );
  },

  v4OnboardEsphome: (body: {
    yamlName: string;
    name?: string;
    roomId?: string | null;
  }) =>
    apiFetch<{
      ok: boolean;
      deviceId: string;
      created: boolean;
      firmwareReplaced?: boolean;
    }>(
      "/api/v1/v4/devices/onboard/esphome",
      { method: "POST", body: JSON.stringify(body) }
    ),

  syncDeviceEsphome: (id: string) =>
    apiFetch<{
      addedRelays: number;
      updatedRelays: number;
      totalRelays: number;
      removedRelays: number;
      removedSensors: number;
      yamlFile: string;
      mqttTopicPrefix: string;
      relaysInYaml: string[];
      sensorsInYaml: string[];
      isOnline: boolean;
      device: DeviceRecord | null;
    }>(`/api/v1/devices/${id}/sync-esphome`, { method: "POST" }),

  deleteSensor: (deviceId: string, sensorId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/devices/${deviceId}/sensors/${sensorId}`, {
      method: "DELETE",
    }),

  deleteRelay: (deviceId: string, relayId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/devices/${deviceId}/relays/${relayId}`, {
      method: "DELETE",
    }),

  /** A reading's own name (null = the device's name) and icon ("auto" = by kind). */
  updateCapability: (id: string, body: { name?: string | null; icon?: string | null }) =>
    apiFetch<{ capability: { id: string; name: string; customName: string | null; icon: string | null } }>(
      `/api/v1/capabilities/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify(body) }
    ),

  capabilities: () =>
    apiFetch<{ capabilities: Capability[]; automationIds: string[] }>("/api/v1/capabilities"),

  /** A reading's status light limits; they apply wherever the reading is shown, and to the bell. */
  setStatusLimits: (id: string, settings: import("@nexternel/domain").StatusLightSettings) =>
    apiFetch<{ statusLight: import("./lib/dashboard-data-runtime/status-store").CapabilityStatus | null }>(
      `/api/v1/capabilities/${encodeURIComponent(id)}/status-limits`,
      { method: "PUT", body: JSON.stringify(settings) }
    ),

  /** Back to the starting limits for this kind of reading. */
  resetStatusLimits: (id: string) =>
    apiFetch<{ statusLight: import("./lib/dashboard-data-runtime/status-store").CapabilityStatus | null }>(
      `/api/v1/capabilities/${encodeURIComponent(id)}/status-limits`,
      { method: "DELETE" }
    ),

  control: (id: string, change: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; value: unknown }>(`/api/v1/capabilities/${id}/control`, {
      method: "POST",
      body: JSON.stringify({ change }),
    }),
  command: (id: string, action: "on" | "off" | "toggle") =>
    apiFetch<{ ok: boolean; value: boolean }>(`/api/v1/capabilities/${id}/command`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),

  /** On for this many minutes, then off by itself: answers once the item is on. */
  setTimer: (id: string, minutes: number) =>
    apiFetch<{ ok: true }>(`/api/v1/capabilities/${encodeURIComponent(id)}/timer`, { method: "PUT", body: JSON.stringify({ minutes }) }),
  /** The item stays on. */
  cancelTimer: (id: string) => apiFetch<{ ok: true }>(`/api/v1/capabilities/${encodeURIComponent(id)}/timer`, { method: "DELETE" }),

  syncCapabilities: () =>
    apiFetch<{
      ok: boolean;
      sensors: number;
      relays: number;
      reconcile?: {
        reconciled: number;
        skipped: number;
        errors: number;
        removedRelays: number;
        removedSensors: number;
      };
      prunedInternal?: number;
      dashboardBindingsRemapped?: number;
    }>("/api/v1/capabilities/sync", { method: "POST" }),

  v4Systems: (opts?: { areaIds?: string[]; catalog?: boolean }) => {
    const params = new URLSearchParams();
    if (opts?.catalog) params.set("catalog", "1");
    if (opts?.areaIds?.length) params.set("areaIds", opts.areaIds.join(","));
    const q = params.toString();
    return apiFetch<{
      systems: {
        id: string;
        label: string;
        tier: string;
        sortOrder: number;
        operatorVisible?: boolean;
      }[];
    }>(`/api/v1/v4/systems${q ? `?${q}` : ""}`);
  },

  v4UpdateCapabilitySystem: (capabilityId: string, systemId: string | null) =>
    apiFetch<{ ok: boolean; systemId: string | null }>(
      `/api/v1/v4/capabilities/${encodeURIComponent(capabilityId)}`,
      {
        method: "PATCH",
        body: JSON.stringify({ systemId }),
      }
    ),

  panelsRegistry: (opts?: { preview?: boolean }) => {
    const q = opts?.preview ? "?preview=1" : "";
    return apiFetch<{
      panels: {
        kind: string;
        label: string;
        description: string;
        supportedKinds: string[];
        excludeKinds: string[];
        userSelectable: boolean;
        previewOnly?: boolean;
        sortOrder: number;
        defaultSize: { w: number; h: number; minW: number; minH: number };
      }[];
    }>(`/api/v1/v5/panels/registry${q}`);
  },

  resolvePanel: (
    body: PanelResolveRequest,
    options?: { signal?: AbortSignal }
  ) =>
    apiFetch<PanelResolveResult>("/api/v1/v5/panels/resolve", {
      method: "POST",
      body: JSON.stringify(body),
      signal: options?.signal,
    }),

  resolvePanelsBatch: (
    requests: { requestId: string; request: PanelResolveRequest }[],
    options?: { signal?: AbortSignal }
  ) =>
    apiFetch<{
      results: (
        | {
            requestId: string;
            result: PanelResolveResult;
            error?: never;
          }
        | {
            requestId: string;
            result?: never;
            error: string;
          }
      )[];
    }>("/api/v1/v5/panels/resolve-batch", {
      method: "POST",
      body: JSON.stringify({
        requests: requests.map(({ requestId, request }) => ({
          requestId,
          ...request,
        })),
      }),
      signal: options?.signal,
    }),

  dashboards: () =>
    apiFetch<{ dashboards: DashboardSummary[] }>("/api/v1/dashboards"),

  getDashboard: (id: string) =>
    apiFetch<{ dashboard: DashboardDetail }>(`/api/v1/dashboards/${id}`),

  createDashboard: (name: string) =>
    apiFetch<{ dashboard: DashboardDetail }>("/api/v1/dashboards", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  saveDashboard: (
    id: string,
    body: { name?: string; document?: DashboardDocument; isDefault?: boolean }
  ) =>
    apiFetch<{ dashboard: DashboardDetail }>(`/api/v1/dashboards/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  deleteDashboard: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/dashboards/${id}`, { method: "DELETE" }),

  reorderDashboards: (orderedIds: string[]) =>
    apiFetch<{ dashboards: DashboardSummary[] }>("/api/v1/dashboards/reorder", {
      method: "POST",
      body: JSON.stringify({ orderedIds }),
    }),

  history: (capabilityId: string, range: HistoryRange = "24h") =>
    fetchHistory(capabilityId, range),

  historyBatch: (capabilityIds: string[], range: HistoryRange = "24h") =>
    fetchHistoryBatch(capabilityIds, range),

  system: () => apiFetch<SystemInfo>("/api/v1/system"),
  systemReadings: () => apiFetch<{ readings: SystemReading[] }>("/api/v1/system/readings"),
  /** Every ESPHome board: does it need an update, can it be reached; and the update in progress. */
  boards: () =>
    apiFetch<{ boards: BoardStatus[]; run: BoardUpdateRun; preparing?: BoardPrepareRun; failed?: BoardUpdateFailure[] }>("/api/v1/boards"),
  /** Close a failed update on the Devices page (for everyone). */
  closeBoardUpdateFailure: (logId: string) =>
    apiFetch<{ ok: true }>(`/api/v1/boards/updates/log/${encodeURIComponent(logId)}/close`, { method: "POST" }),
  /** Update these boards over Wi-Fi, one after another (in the background). */
  startBoardUpdates: (deviceIds: string[]) =>
    apiFetch<{ run: BoardUpdateRun }>("/api/v1/boards/updates", { method: "POST", body: JSON.stringify({ deviceIds }) }),
  boardUpdates: () => apiFetch<{ run: BoardUpdateRun }>("/api/v1/boards/updates"),
  boardUpdateLog: (id: string) => apiFetch<{ entry: BoardUpdateLog }>(`/api/v1/boards/updates/log/${encodeURIComponent(id)}`),
  boardUpdateHistory: (deviceId: string) =>
    apiFetch<{ updates: (Omit<BoardUpdateLog, "deviceId" | "log"> & { past?: boolean })[] }>(`/api/v1/boards/${encodeURIComponent(deviceId)}/updates`),
  /** Link a board to its ESPHome settings file (only a file with the board's own message address). */
  linkBoardFile: (deviceId: string, file: string) =>
    apiFetch<{ ok: true }>("/api/v1/esphome/link", { method: "POST", body: JSON.stringify({ deviceId, file }) }),
  /** A pass for this browser to open the ESPHome page (Devices → Open in ESPHome). */
  esphomeAccess: () => apiFetch<{ ok: true }>("/api/v1/esphome/access", { method: "POST" }),

  setupStatus: () =>
    apiFetch<SetupStatusResponse>("/api/v1/setup/status"),

  /** Is this the right setup code? Refused with a message when not. */
  checkSetupCode: () => apiFetch<{ ok: true }>("/api/v1/setup/code", { method: "POST", headers: setupHeaders() }),

  setupComplete: (opts: {
    username: string;
    password: string;
    confirmPassword: string;
    displayName?: string;
    email?: string;
    termsVersion: string;
    homeName?: string;
    place?: { name: string; latitude: number; longitude: number } | null;
    themePrefs?: UserThemePrefs;
    devicesWifi?: { ssid: string; password: string } | null;
  }) =>
    apiFetch<{ ok: boolean; user: User; accessToken: string; refreshToken: string }>(
      "/api/v1/setup/complete",
      {
        method: "POST",
        headers: setupHeaders(),
        body: JSON.stringify(opts),
      }
    ),

  /** Welcome screen (before any account exists): check and restore a backup. */
  welcomeInspectBackup: (opts: { file: File; password: string }) =>
    postWelcomeBackup<BackupInspectResult>("/api/v1/setup/restore/inspect", opts),

  welcomeRestoreBackup: (opts: { file: File; password: string; termsVersion: string }) =>
    postWelcomeBackup<{ job: BackupJob }>("/api/v1/setup/restore", opts),

  /** Live password ticks (setup, and anyone signed in): the server's own rules. */
  passwordCheck: (password: string, username: string) =>
    apiFetch<{ checks: PasswordCheck[] }>("/api/v1/setup/password-check", {
      method: "POST",
      headers: setupHeaders(),
      body: JSON.stringify({ password, username }),
    }),

  /** Town or postcode search before any account exists (setup wizard). */
  setupPlaces: (q: string) => apiFetch<{ results: FoundPlace[] }>(`/api/v1/setup/places?q=${encodeURIComponent(q)}`, { headers: setupHeaders() }),

  home: () => apiFetch<{ home: HomeInfo }>("/api/v1/home"),

  welcomeRestoreJob: (id: string) =>
    apiFetch<{ job: BackupJob }>(`/api/v1/setup/restore/jobs/${encodeURIComponent(id)}`),

  restartServices: (service: "all" | "mqtt" | "api" = "all") =>
    apiFetch<{ ok: boolean; message: string }>("/api/v1/system/restart-services", {
      method: "POST",
      body: JSON.stringify({ service }),
    }),

  repairMqtt: () =>
    apiFetch<{ ok: boolean; message: string }>("/api/v1/system/repair-mqtt", {
      method: "POST",
    }),

  plugins: () => apiFetch<PluginsResponse>("/api/v1/plugins"),
  addons: () => apiFetch<AddonsResponse>("/api/v1/addons"),
  installAddon: (key: string) =>
    apiFetch<{ addons: AddonInfo[] }>("/api/v1/addons/install", { method: "POST", body: JSON.stringify({ key }) }),
  checkAddons: () => apiFetch<{ addons: AddonInfo[] }>("/api/v1/addons/check", { method: "POST", body: "{}" }),
  removeAddon: (id: string) =>
    apiFetch<{ addons: AddonInfo[] }>(`/api/v1/addons/${encodeURIComponent(id)}`, { method: "DELETE" }),
  activeAddons: () => apiFetch<{ addons: { id: string; kind: string; version: string; sha: string }[] }>("/api/v1/addons/active"),
  /** A pack's code (only while its licence is valid here). */
  addonCode: async (id: string) => (await apiDownload(`/api/v1/addons/${encodeURIComponent(id)}/code`, "addon.js")).blob,

  pluginCatalog: (refresh = false) =>
    apiFetch<{ plugins: PluginCatalogEntry[] }>(`/api/v1/plugins/catalog${refresh ? "?refresh=1" : ""}`),

  installPlugin: (id: string, grants: PluginGrants) =>
    apiFetch<{ plugin: PluginInfo }>("/api/v1/plugins/install", {
      method: "POST",
      body: JSON.stringify({ id, grants }),
    }),

  inspectPluginFile: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<{ manifest: PluginManifestInfo }>("/api/v1/plugins/inspect-file", { method: "POST", body: form });
  },

  installPluginFile: (file: File, grants: PluginGrants) => {
    // Fields must come before the file: the server reads them as it reaches the file.
    const form = new FormData();
    form.append("acceptUnofficial", "yes");
    form.append("grants", JSON.stringify(grants));
    form.append("file", file);
    return apiFetch<{ plugin: PluginInfo }>("/api/v1/plugins/install-file", { method: "POST", body: form });
  },

  setPluginEnabled: (id: string, enabled: boolean) =>
    apiFetch<{ plugin: PluginInfo }>(`/api/v1/plugins/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),

  setPluginGrants: (id: string, grants: PluginGrants) =>
    apiFetch<{ plugin: PluginInfo }>(`/api/v1/plugins/${encodeURIComponent(id)}/grants`, {
      method: "PUT",
      body: JSON.stringify({ grants }),
    }),

  setPluginBell: (id: string, bell: "all" | "important" | "none") =>
    apiFetch<{ plugin: PluginInfo }>(`/api/v1/plugins/${encodeURIComponent(id)}/bell`, {
      method: "PUT",
      body: JSON.stringify({ bell }),
    }),

  savePluginSettings: (id: string, settings: Record<string, unknown>) =>
    apiFetch<{ plugin: PluginInfo }>(`/api/v1/plugins/${encodeURIComponent(id)}/settings`, {
      method: "PUT",
      body: JSON.stringify({ settings }),
    }),

  pluginActivity: (id: string) =>
    apiFetch<PluginActivity>(`/api/v1/plugins/${encodeURIComponent(id)}/activity`),

  removePlugin: (id: string) =>
    apiFetch<{ ok: true }>(`/api/v1/plugins/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  pluginPanelAsk: (
    pluginId: string,
    panelId: string,
    text: string,
    history: { role: "user" | "assistant"; text: string }[]
  ) =>
    apiFetch<{ requestId: string }>(
      `/api/v1/plugin-panels/${encodeURIComponent(pluginId)}/${encodeURIComponent(panelId)}/ask`,
      { method: "POST", body: JSON.stringify({ text, history }) }
    ),

  pluginPanelAnswer: (requestId: string, since: number) =>
    apiFetch<PluginPanelAnswer>(`/api/v1/plugin-panels/requests/${encodeURIComponent(requestId)}?since=${since}`),

  pluginPageCall: <T>(pluginId: string, pageId: string, action: string, params: Record<string, unknown> = {}) =>
    apiFetch<{ result: T }>(`/api/v1/plugin-pages/${encodeURIComponent(pluginId)}/${encodeURIComponent(pageId)}/call`, {
      method: "POST",
      body: JSON.stringify({ action, params }),
    }).then((r) => r.result),

  /** Dates for the Calendar panel, brought by extensions. */
  calendar: () => apiFetch<CalendarResponse>("/api/v1/calendar"),
  /** Lists for List panels (to-do, shopping, …), shared by everyone. */
  lists: () => apiFetch<{ lists: ListSummary[] }>("/api/v1/lists"),
  list: (id: string) => apiFetch<{ list: ListWithItems }>(`/api/v1/lists/${encodeURIComponent(id)}`),
  makeList: (name: string) => apiFetch<{ id: string }>("/api/v1/lists", { method: "POST", body: JSON.stringify({ name }) }),
  renameList: (id: string, name: string) =>
    apiFetch<{ ok: true }>(`/api/v1/lists/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ name }) }),
  deleteList: (id: string) => apiFetch<{ ok: true }>(`/api/v1/lists/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addToList: (id: string, text: string) =>
    apiFetch<{ id: string }>(`/api/v1/lists/${encodeURIComponent(id)}/items`, { method: "POST", body: JSON.stringify({ text }) }),
  setListItemDone: (id: string, itemId: string, done: boolean) =>
    apiFetch<{ ok: true }>(`/api/v1/lists/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`, { method: "PUT", body: JSON.stringify({ done }) }),
  clearListDone: (id: string) => apiFetch<{ cleared: number }>(`/api/v1/lists/${encodeURIComponent(id)}/clear-done`, { method: "POST" }),
  /** Radio panels: My stations (shared by everyone), the world list, saved equaliser settings. */
  radioStations: () => apiFetch<{ stations: RadioStation[] }>("/api/v1/radio/stations"),
  addRadioStation: (uuid: string) => apiFetch<{ ok: true }>("/api/v1/radio/stations", { method: "POST", body: JSON.stringify({ uuid }) }),
  removeRadioStation: (uuid: string) => apiFetch<{ ok: true }>(`/api/v1/radio/stations/${encodeURIComponent(uuid)}`, { method: "DELETE" }),
  orderRadioStations: (uuids: string[]) =>
    apiFetch<{ ok: true }>("/api/v1/radio/stations/order", { method: "PUT", body: JSON.stringify({ uuids }) }),
  searchRadio: (q: { name?: string; country?: string; language?: string; tag?: string; offset?: number }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
    return apiFetch<{ stations: RadioStation[]; next: number; more: boolean }>(`/api/v1/radio/search?${p}`);
  },
  radioChoices: () => apiFetch<{ countries: RadioChoice[]; languages: RadioChoice[]; tags: RadioChoice[] }>("/api/v1/radio/choices"),
  radioNow: (uuid: string) => apiFetch<RadioNow>(`/api/v1/radio/now/${encodeURIComponent(uuid)}`),
  /** The home's radio (one, the same on every screen) and the open screens that can play it. */
  radioState: () => apiFetch<{ radio: SharedRadio; screens: RadioScreen[] }>("/api/v1/radio/state"),
  radioHere: (screen: string) => apiFetch<{ ok: true }>("/api/v1/radio/here", { method: "POST", body: JSON.stringify({ screen }) }),
  /** The screen is closing (sent as the page goes away). */
  radioBye: (screen: string) =>
    apiFetch<{ ok: true }>("/api/v1/radio/here", { method: "POST", keepalive: true, body: JSON.stringify({ screen, gone: true }) }),
  radioReport: (screen: string, status: "playing" | "problem" | "needsTouch") =>
    apiFetch<{ ok: true }>("/api/v1/radio/report", { method: "POST", body: JSON.stringify({ screen, status }) }),
  radioControl: (
    body:
      | { action: "play"; uuid: string; screen: string }
      | { action: "stop" }
      | { action: "speaker"; screen: string }
      | { action: "volume"; volume: number }
      | { action: "sound"; sound: RadioSound }
      | { action: "sleep"; minutes: number }
  ) => apiFetch<{ radio: SharedRadio; screens: RadioScreen[] }>("/api/v1/radio/control", { method: "POST", body: JSON.stringify(body) }),
  radioPresets: () => apiFetch<{ presets: RadioPreset[] }>("/api/v1/radio/presets"),
  saveRadioPreset: (name: string, gains: number[]) =>
    apiFetch<{ id: string }>("/api/v1/radio/presets", { method: "POST", body: JSON.stringify({ name, gains }) }),
  deleteRadioPreset: (id: string) => apiFetch<{ ok: true }>(`/api/v1/radio/presets/${encodeURIComponent(id)}`, { method: "DELETE" }),

  pluginPanelContent: (pluginId: string, panelId: string) =>
    apiFetch<{ content: { title: string; body: string; updatedAt: string } | null }>(
      `/api/v1/plugin-panels/${encodeURIComponent(pluginId)}/${encodeURIComponent(panelId)}/content`
    ),

  updateStatus: () => apiFetch<UpdateStatus>("/api/v1/system/update"),
  /** Settings → System → Logs. */
  systemLogs: (opts: { part?: string; before?: string } = {}) =>
    apiFetch<SystemLogs>(`/api/v1/system/logs?${new URLSearchParams(Object.entries(opts).filter(([, v]) => v) as [string, string][])}`),
  /** The whole log of the update that ended at this time. */
  updateLog: (ended: string) => apiFetch<{ log: string }>(`/api/v1/system/logs/update?${new URLSearchParams({ ended })}`),
  /** Every log in one text file, without passwords. */
  downloadLogs: () => apiDownload("/api/v1/system/logs/download", "nexternel-logs.txt"),
  maintenance: () => apiFetch<Maintenance>("/api/v1/system/maintenance"),
  checkForUpdate: () => apiFetch<UpdateStatus>("/api/v1/system/update/check", { method: "POST" }),
  startUpdate: () => apiFetch<UpdateStatus>("/api/v1/system/update/start", { method: "POST" }),
  dismissUpdate: () => apiFetch<UpdateStatus>("/api/v1/system/update/dismiss", { method: "POST" }),

  httpsStatus: () => apiFetch<HttpsStatus>("/api/v1/system/https"),
  anywhere: () => apiFetch<AnywhereView>("/api/v1/system/anywhere"),
  checkAnywhereName: (name: string) =>
    apiFetch<{ name: string; free: boolean; problem: string | null; suggestions: string[] }>(
      `/api/v1/system/anywhere/name?name=${encodeURIComponent(name)}`
    ),
  claimAnywhereName: (name: string) =>
    apiFetch<AnywhereView>("/api/v1/system/anywhere/name", { method: "POST", body: JSON.stringify({ name }) }),
  setAnywhere: (enabled: boolean) =>
    apiFetch<AnywhereView>("/api/v1/system/anywhere", { method: "PUT", body: JSON.stringify({ enabled }) }),
  saveHttps: (body: { enabled?: boolean; extraNames?: string[] }) =>
    apiFetch<HttpsStatus>("/api/v1/system/https", { method: "PUT", body: JSON.stringify(body) }),
  setHttpsDomain: (domain: string, certificate: File, key: File) => {
    const form = new FormData();
    form.append("domain", domain);
    form.append("certificate", certificate);
    form.append("key", key);
    return apiFetch<HttpsStatus>("/api/v1/system/https/domain", { method: "POST", body: form });
  },
  removeHttpsDomain: () => apiFetch<HttpsStatus>("/api/v1/system/https/domain", { method: "DELETE" }),

  notifications: (limit = 30) => apiFetch<NotificationsResponse>(`/api/v1/notifications?limit=${limit}`),

  markNotificationsRead: () => apiFetch<{ ok: true }>("/api/v1/notifications/read", { method: "POST" }),

  clearedNotifications: () => apiFetch<NotificationsResponse>("/api/v1/notifications?limit=500&cleared=true"),
  /** Empties your own list up to this message (the newest on the screen); they stay readable as cleared. */
  clearNotifications: (newest: string) =>
    apiFetch<{ ok: true }>("/api/v1/notifications/clear", { method: "POST", body: JSON.stringify({ newest }) }),
  /** Which of Nexternel's own kinds of message reach the bell. */
  automations: () => apiFetch<{ automations: Automation[]; place: AutomationPlace | null }>("/api/v1/automations"),
  /** People a message in an automation can go to (`phones`: how many phones each has messages on). */
  messagePeople: () => apiFetch<{ people: { id: string; name: string; phones: number }[] }>("/api/v1/phones/people"),
  /** Your phones that get messages, and which kinds reach them. */
  myPhones: () => apiFetch<{ phones: PhoneRecord[]; choices: PhoneChoices }>("/api/v1/phones"),
  /** This phone turns messages on: the key for the app's background part. */
  linkPhone: (name: string) => apiFetch<{ id: string; key: string }>("/api/v1/phones", { method: "POST", body: JSON.stringify({ name }) }),
  removePhone: (id: string) => apiFetch<{ ok: true }>(`/api/v1/phones/${encodeURIComponent(id)}`, { method: "DELETE" }),
  setPhoneChoices: (choices: Partial<PhoneChoices>) => apiFetch<{ choices: PhoneChoices }>("/api/v1/phones/choices", { method: "PUT", body: JSON.stringify({ choices }) }),
  saveAutomation: (id: string | null, body: { name: string; definition: AutomationDefinition }) =>
    apiFetch<{ id?: string }>(id ? `/api/v1/automations/${encodeURIComponent(id)}` : "/api/v1/automations", { method: id ? "PUT" : "POST", body: JSON.stringify(body) }),
  enableAutomation: (id: string, enabled: boolean) =>
    apiFetch<{ ok: true }>(`/api/v1/automations/${encodeURIComponent(id)}/enabled`, { method: "PUT", body: JSON.stringify({ enabled }) }),
  deleteAutomation: (id: string, force = false) =>
    apiFetch<{ ok: true }>(`/api/v1/automations/${encodeURIComponent(id)}${force ? "?force=1" : ""}`, { method: "DELETE" }),
  tryAutomation: (then: AutomationDefinition["then"]) =>
    apiFetch<{ results: { text: string; problem: string | null }[] }>("/api/v1/automations/test", { method: "POST", body: JSON.stringify({ then }) }),
  setAutomationPlace: (place: AutomationPlace) =>
    apiFetch<{ place: AutomationPlace }>("/api/v1/automations/place", { method: "PUT", body: JSON.stringify(place) }),
  bellTopics: () => apiFetch<{ topics: BellTopics; offlineMinutes: number }>("/api/v1/notifications/topics"),
  setBellTopics: (topics: Partial<BellTopics>, offlineMinutes?: number) =>
    apiFetch<{ topics: BellTopics; offlineMinutes: number }>("/api/v1/notifications/topics", {
      method: "PUT",
      body: JSON.stringify({ topics, offlineMinutes }),
    }),
  /** When a device was online and offline in the last 24 hours. */
  activity: (q: { kind?: ActivityKind; deviceId?: string; automationId?: string; before?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v));
    return apiFetch<{ entries: ActivityEntry[] }>(`/api/v1/activity${p.size ? `?${p}` : ""}`);
  },
  checkDeviceHealth: (id: string) =>
    apiFetch<{ ok: boolean; report: BoardHealthReport | null }>(`/api/v1/devices/${encodeURIComponent(id)}/health-check`, { method: "POST" }),
  deviceConnection: (id: string) => apiFetch<{ connection: DeviceConnection }>(`/api/v1/devices/${encodeURIComponent(id)}/connection`),
  boardHealthHistory: (id: string, hours = 24) =>
    apiFetch<{ history: BoardHealthHistory }>(`/api/v1/devices/${encodeURIComponent(id)}/health-history?hours=${hours}`),
  deviceHotspot: (id: string) => apiFetch<{ hotspot: BoardHotspot }>(`/api/v1/devices/${encodeURIComponent(id)}/hotspot`),

  configStatus: () =>
    apiFetch<ConfigStatusResponse>("/api/v1/system/config/status"),

  downloadConfigExport: async () => {
    const headers = new Headers();
    const access = getStoredAccessToken();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
      headers.set("X-Nexternel-Token", access);
    }
    let res = await fetch(apiUrl("/api/v1/system/config/export"), {
      credentials: "include",
      headers,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        const next = getStoredAccessToken();
        const retryHeaders = new Headers();
        if (next) {
          retryHeaders.set("Authorization", `Bearer ${next}`);
          retryHeaders.set("X-Nexternel-Token", next);
        }
        res = await fetch(apiUrl("/api/v1/system/config/export"), {
          credentials: "include",
          headers: retryHeaders,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || "nexternel-config.nexcfg";
    return { blob, filename };
  },

  downloadFlashReadyYaml: async (stem: string) => {
    const headers = new Headers();
    const access = getStoredAccessToken();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
      headers.set("X-Nexternel-Token", access);
    }
    const path = `/api/v1/system/config/flash-yaml/${encodeURIComponent(stem)}`;
    let res = await fetch(apiUrl(path), {
      credentials: "include",
      headers,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        const next = getStoredAccessToken();
        const retryHeaders = new Headers();
        if (next) {
          retryHeaders.set("Authorization", `Bearer ${next}`);
          retryHeaders.set("X-Nexternel-Token", next);
        }
        res = await fetch(apiUrl(path), {
          credentials: "include",
          headers: retryHeaders,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || `${stem}-install.yaml`;
    return { blob, filename };
  },

  repairDashboardBindings: () =>
    apiFetch<{ ok: boolean; dashboardsUpdated: number; bindingsRemapped: number }>(
      "/api/v1/system/config/repair-dashboard-bindings",
      { method: "POST", body: "{}" }
    ),

  weather: (lat: number, lon: number) =>
    apiFetch<WeatherResponse>(
      `/api/v1/weather?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lon))}`
    ),

  weatherGeocode: (q: string) => apiFetch<{ results: FoundPlace[] }>(`/api/v1/weather/geocode?q=${encodeURIComponent(q)}`),

  users: () => apiFetch<{ users: AdminUser[] }>("/api/v1/users"),

  createUser: (body: {
    username: string;
    password: string;
    displayName?: string;
    role: string;
    themePrefs?: UserThemePrefs;
    avatarData?: string | null;
    email?: string | null;
  }) =>
    apiFetch<{ user: AdminUser }>("/api/v1/users", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  patchUser: (
    id: string,
    body: {
      displayName?: string | null;
      role?: string;
      isActive?: boolean;
      password?: string;
      themePrefs?: UserThemePrefs;
      avatarData?: string | null;
      email?: string | null;
    }
  ) =>
    apiFetch<{ user: AdminUser; accessToken?: string; refreshToken?: string }>(`/api/v1/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }).then(keepFreshLogin),

  /** Unlock an account for signing in from outside (after too many wrong passwords). */
  unlockOutside: (id: string) =>
    apiFetch<{ ok: boolean; changed: boolean }>(`/api/v1/users/${id}/unlock-outside`, { method: "POST" }),

  roles: () => apiFetch<{ roles: RoleDef[] }>("/api/v1/roles"),

  createRole: (body: {
    slug: string;
    name: string;
    description?: string | null;
    isAdmin?: boolean;
    permissions?: import("./lib/permissions").RolePermissions;
    sortOrder?: number;
  }) =>
    apiFetch<{ role: RoleDef }>("/api/v1/roles", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  patchRole: (
    id: string,
    body: {
      name?: string;
      description?: string | null;
      isAdmin?: boolean;
      permissions?: import("./lib/permissions").RolePermissions;
      sortOrder?: number;
    }
  ) =>
    apiFetch<{ role: RoleDef }>(`/api/v1/roles/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  deleteRole: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/roles/${id}`, { method: "DELETE" }),

  createBackupJob: (body: {
    password: string;
    confirmPassword: string;
    includeHistory?: boolean;
  }) =>
    apiFetch<{ job: BackupJob }>("/api/v1/backup/jobs", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getBackupJob: (id: string) =>
    apiFetch<{ job: BackupJob }>(`/api/v1/backup/jobs/${id}`),

  downloadBackupJob: async (id: string) => {
    const headers = new Headers();
    const access = getStoredAccessToken();
    if (access) {
      headers.set("Authorization", `Bearer ${access}`);
      headers.set("X-Nexternel-Token", access);
    }
    let res = await fetch(apiUrl(`/api/v1/backup/jobs/${id}/download`), {
      credentials: "include",
      headers,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        const next = getStoredAccessToken();
        const retryHeaders = new Headers();
        if (next) {
          retryHeaders.set("Authorization", `Bearer ${next}`);
          retryHeaders.set("X-Nexternel-Token", next);
        }
        res = await fetch(apiUrl(`/api/v1/backup/jobs/${id}/download`), {
          credentials: "include",
          headers: retryHeaders,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    const blob = await res.blob();
    const disposition = res.headers.get("Content-Disposition") || "";
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || "nexternel-backup.nexbackup";
    return { blob, filename };
  },

  backupSchedule: () =>
    apiFetch<{ schedule: BackupSchedule; files: StoredBackup[] }>("/api/v1/backup/schedule"),

  saveBackupSchedule: (patch: Partial<Pick<BackupSchedule, "enabled" | "hour" | "keep" | "includeHistory">>) =>
    apiFetch<{ schedule: BackupSchedule; files: StoredBackup[] }>("/api/v1/backup/schedule", {
      method: "PUT",
      body: JSON.stringify(patch),
    }),

  backupNow: () =>
    apiFetch<{ result: { ok: boolean; message: string }; schedule: BackupSchedule; files: StoredBackup[] }>(
      "/api/v1/backup/stored",
      { method: "POST" }
    ),

  downloadStoredBackup: (name: string) =>
    apiDownload(`/api/v1/backup/stored/${encodeURIComponent(name)}`, name),

  deleteStoredBackup: (name: string) =>
    apiFetch<{ files: StoredBackup[] }>(`/api/v1/backup/stored/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  restoreStoredBackup: (name: string) =>
    apiFetch<{ job: BackupJob }>(`/api/v1/backup/stored/${encodeURIComponent(name)}/restore`, {
      method: "POST",
      body: JSON.stringify({ confirm: "RESTORE" }),
    }),

  downloadEmergencyKit: () => apiDownload("/api/v1/backup/emergency-kit", "nexternel-emergency-kit.txt"),

  inspectBackup: async (opts: { file: File; password: string }) => {
    const form = new FormData();
    form.append("file", opts.file);
    form.append("password", opts.password);
    const authHeaders = () => {
      const headers = new Headers();
      const access = getStoredAccessToken();
      if (access) {
        headers.set("Authorization", `Bearer ${access}`);
        headers.set("X-Nexternel-Token", access);
      }
      return headers;
    };
    let res = await fetch(apiUrl("/api/v1/backup/inspect"), {
      method: "POST",
      credentials: "include",
      headers: authHeaders(),
      body: form,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        res = await fetch(apiUrl("/api/v1/backup/inspect"), {
          method: "POST",
          credentials: "include",
          headers: authHeaders(),
          body: form,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json() as Promise<BackupInspectResult>;
  },

  restoreBackup: async (opts: {
    file: File;
    password: string;
    confirm: string;
    wifiSsid?: string;
    wifiPassword?: string;
  }) => {
    const form = new FormData();
    form.append("file", opts.file);
    form.append("password", opts.password);
    form.append("confirm", opts.confirm);
    if (opts.wifiSsid) form.append("wifiSsid", opts.wifiSsid);
    if (opts.wifiPassword) form.append("wifiPassword", opts.wifiPassword);
    const authHeaders = () => {
      const headers = new Headers();
      const access = getStoredAccessToken();
      if (access) {
        headers.set("Authorization", `Bearer ${access}`);
        headers.set("X-Nexternel-Token", access);
      }
      return headers;
    };
    let res = await fetch(apiUrl("/api/v1/backup/restore"), {
      method: "POST",
      credentials: "include",
      headers: authHeaders(),
      body: form,
    });
    if (res.status === 401) {
      const refreshed = await tryRefreshSession();
      if (refreshed === "ok") {
        res = await fetch(apiUrl("/api/v1/backup/restore"), {
          method: "POST",
          credentials: "include",
          headers: authHeaders(),
          body: form,
        });
      }
    }
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json() as Promise<{ job: BackupJob }>;
  },
};

/** An area (room or place) of the home. */
export type AreaRecord = {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  /** Icon id from the icon list; null = the standard place icon. */
  icon: string | null;
  deviceCount: number;
};

export type SystemInfo = {
  version: string;
  service: string;
  uptimeSeconds: number;
  hostUptimeSeconds?: number | null;
  cpu: { model: string; cores: number; loadPercent: number };
  memory: { totalMb: number; usedMb: number; freeMb: number; percent?: number };
  /** Host CPU / board temperature (°C), when thermal zones are available */
  temperatureC?: number | null;
  lanIp: string | null;
  database: string;
  mqtt: string;
  mqttError: string | null;
  measuredAt?: string;
  /** The disk Nexternel's files are on. */
  storage?: { totalGb: number; usedGb: number; percent: number } | null;
  /** Switched-on devices and how many of them are sending. */
  devices?: { total: number; online: number } | null;
};

/** One minute of the server computer's readings (Settings → System → Overview). */
export type SystemReading = {
  at: string;
  cpuPercent: number;
  temperatureC: number | null;
  memoryUsedMb: number;
  memoryTotalMb: number;
  storageUsedGb: number | null;
  storageTotalGb: number | null;
};

export type PluginPermissionKey = "devices" | "read" | "control" | "notify" | "calendar";

export type PluginGrants = {
  devices: boolean;
  /** null = not allowed; "all" = every area; otherwise the chosen area ids. */
  read: null | "all" | string[];
  /** Items the plugin may switch on or off. */
  control: string[];
  notify: boolean;
  calendar: boolean;
};

export type PluginSettingField = {
  key: string;
  label: string;
  /** "data" is kept for the extension's own page and never drawn as a field. */
  type: "text" | "secret" | "number" | "select" | "toggle" | "time" | "data";
  help?: string;
  required?: boolean;
  default?: string | number | boolean;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
};

export type PluginSettingValue =
  | { type: "secret"; isSet: boolean; unreadable?: boolean }
  | { type: "data" }
  | { type: Exclude<PluginSettingField["type"], "secret" | "data">; value: string | number | boolean | null };

export type PluginRunState = "running" | "starting" | "stopped" | "crashed" | "waiting";

export type PluginInfo = {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  source: "catalog" | "file";
  enabled: boolean;
  status: PluginRunState;
  /** The extension's own report while it runs: ok, warning or error (null until it reports). */
  statusLevel: "ok" | "warning" | "error" | null;
  statusMessage: string | null;
  statusAt: string | null;
  permissions: Partial<Record<PluginPermissionKey, string>>;
  grants: PluginGrants;
  settingsFields: PluginSettingField[];
  settings: Record<string, PluginSettingValue>;
  missingSettings: string[];
  /** Dashboard panels the plugin offers; type is plugin.<id>.<panel id>. */
  panels: PluginPanelInfo[];
  /** Pages the plugin adds to the side menu. */
  pages?: PluginPageInfo[];
  /** Which of its messages reach the bell: all, important (warnings) or none. */
  bell?: "all" | "important" | "none";
  installedAt: string;
};

export type PluginPanelInfo = {
  id: string;
  type: string;
  label: string;
  block: "conversation" | "text" | "map";
  description?: string;
  defaultSize?: { w: number; h: number };
  minSize?: { w: number; h: number };
};

export type PluginPageInfo = { id: string; label: string; block: "tracking" | "setup" | "dates" };

export type PluginPanelAnswer = { text: string; done: boolean; error: string | null };

export type PluginsResponse = {
  plugins: PluginInfo[];
  host: { connected: boolean; lastContact: string | null };
  officialCatalog: boolean;
};

export type PluginCatalogEntry = {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  minNexternel?: string;
  permissions: Partial<Record<PluginPermissionKey, string>>;
  installedVersion: string | null;
  updateAvailable: boolean;
  compatible: boolean;
};

/** What a plugin file says about itself, before installing. */
export type PluginManifestInfo = {
  id: string;
  name?: string;
  version: string;
  description?: string;
  author?: string;
  permissions?: Partial<Record<PluginPermissionKey, string>>;
};

export type PluginActivity = {
  logs: { t: string; stream: "stdout" | "stderr"; line: string }[];
  actions: { action: string; detail: Record<string, unknown>; at: string }[];
};

/** Settings → System → Nexternel Anywhere (see apps/api/src/system/anywhere.ts). */
export type AnywhereView = {
  licensed: boolean;
  setUp: boolean;
  name: string | null;
  domain: string;
  enabled: boolean;
  address: string | null;
  light: "off" | "green" | "orange" | "red";
  text: string;
  certificateValidTo: string | null;
  qrSvg: string | null;
  gps: { host: string; ip: string | null; port: number } | null;
};

export type HttpsStatus = {
  settings: { enabled: boolean; extraNames: string[]; domain: string | null };
  httpsPort: number;
  addresses: string[];
  localAddresses: string[];
  homeCertificate: { name: string; validTo: string; fingerprint: string } | null;
  domainCertificate: { validTo: string; issuer: string } | null;
};

export type Maintenance = {
  active: boolean;
  reason: "update" | "restore" | null;
  detail: string | null;
  since: string | null;
};

export type UpdateFailure = { step: string | null; reason: string; lines: string[] };
/** What an update used: the whole server, while it ran. */
export type UpdateUse = {
  cpuAverage: number | null;
  cpuHighest: number | null;
  memoryHighestKb: number | null;
  memoryKb: number;
  diskBeforeKb: number;
  diskAfterKb: number;
};
export type UpdateRecord = {
  from: string | null;
  to: string;
  ok: boolean;
  /** Null for an update from before V5.22.1: its log has no times. */
  startedAt: string | null;
  seconds: number | null;
  endedAt: string;
  steps: { name: string; at: string | null; seconds: number | null }[];
  use: UpdateUse | null;
  lines: number;
  failure: UpdateFailure | null;
};
export type PartLogEntry = {
  id: string;
  part: string;
  partName: string;
  level: "error" | "warning";
  text: string;
  /** The message in plain words, when it is a known one. */
  meaning: string | null;
  firstAt: string;
  lastAt: string;
  times: number;
};
export type SystemLogs = { updates: UpdateRecord[]; entries: PartLogEntry[]; parts: { id: string; name: string }[]; more: boolean };

export type UpdateStatus = {
  current: string;
  latest: { version: string; notes: string; publishedAt: string | null; size: number | null } | null;
  updateAvailable: boolean;
  lastCheckedAt: string | null;
  lastCheckError: string | null;
  downloaded: string | null;
  run: {
    state: "idle" | "updating" | "succeeded" | "failed";
    target: string | null;
    startedAt: string | null;
    step: string | null;
    log: string;
    endedAt: string | null;
    /** Only for an update that did not finish. */
    failure: UpdateFailure | null;
    /** The finished update: times, steps, what it used. */
    record?: UpdateRecord | null;
  };
  /** Local time of the nightly check, "01:15". */
  nightlyCheck: string;
  canUpdate: boolean;
};

/** A day with something on it; `colour` null = the theme's. */
export type CalendarEntry = { date: string; label: string; colour: string | null };
/** One extension's dates, and what must be known about them (not renewed, running out). */
export type CalendarSource = { id: string; name: string; entries: CalendarEntry[]; problem: string | null };
export type CalendarResponse = { sources: CalendarSource[] };

export type NotificationItem = {
  id: string;
  source: string;
  sourceName: string;
  level: "info" | "warning" | "alert";
  title: string;
  body: string;
  createdAt: string;
};

export type NotificationsResponse = {
  items: NotificationItem[];
  /** You cleared messages that can still be read. */
  hasCleared: boolean;
  unreadCount: number;
  /** The most important unread message's level (the bell's colour). */
  unreadLevel?: "info" | "warning" | "alert" | null;
  lastReadAt: string | null;
};


export type BackupJob = {
  id: string;
  type: "create" | "restore";
  status: string;
  percent: number;
  message: string;
  createdAt: string;
  updatedAt: string;
  filename?: string;
  manifest?: BackupManifestSummary;
  error?: { code: string; message: string };
  restoreResult?: {
    ok: boolean;
    warnings: string[];
    errors: string[];
    phases: { name: string; ok: boolean; message?: string }[];
  };
};

export type BackupManifestSummary = {
  format: string;
  formatVersion: number;
  appVersion: string;
  createdAt: string;
  counts: {
    areas: number;
    devices: number;
    capabilities: number;
    dashboards: number;
    panels: number;
    plugins: number;
    cameras: number;
    users: number;
    automationsIncluded: boolean;
    historyIncluded: boolean;
  };
  /** Parts that could not be read and are not in the backup, in words. */
  missing?: string[];
};

export type SetupStatusResponse = {
  needsSetup: boolean;
  /** Opened from the internet: ask for the setup code first. */
  setupCodeNeeded: boolean;
  version: string;
  serverIp: string | null;
  /** How to open Nexternel at home: the name first, then this machine's address. */
  localAddresses: string[];
  timeZone: string;
  termsVersion: string;
  installationReady: boolean;
};

export type PasswordCheck = { id: string; label: string; ok: boolean };

/** A place found by town name or postcode; `label` tells places of the same name apart. */
export type FoundPlace = {
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  admin1: string;
  timezone: string;
  label: string;
};

/** The home as a whole: its name is its Nexternel Anywhere name (empty without Anywhere). */
export type HomeInfo = { name: string };

export type NetworkAdaptationPreview = {
  differentInstallation: boolean;
  backupServerIp: string | null;
  currentServerIp: string | null;
  backupMqttTopicPrefix: string;
  currentMqttTopicPrefix: string;
  adaptations: { label: string; from: string; to: string }[];
  wifiMayBeRequired: boolean;
  usersInBackup: number;
  automationsIncluded: boolean;
  historyIncluded: boolean;
};

export type BackupInspectResult = {
  valid: boolean;
  manifest?: BackupManifestSummary;
  compatible: boolean;
  warnings: string[];
  blockingErrors: string[];
  networkAdaptation?: NetworkAdaptationPreview;
};

export type ConfigStatusResponse = {
  currentServerIp: string | null;
  mqttTopicPrefix?: string;
  esphomeMounted: boolean;
  ready: boolean;
};

export type WeatherForecastDay = {
  date: string;
  weatherCode: number;
  description: string;
  tempMax?: number;
  tempMin?: number;
  precipProbability?: number | null;
  precipMm?: number;
  windMax?: number;
};

export type WeatherResponse = {
  temperature?: number;
  humidity?: number;
  windSpeed?: number;
  weatherCode?: number;
  description?: string;
  time?: string;
  requestedLatitude?: number;
  requestedLongitude?: number;
  latitude?: number;
  longitude?: number;
  timezone?: string;
  source?: string;
  forecast: WeatherForecastDay[];
};

export type OctopusSettingsPublic = {
  accountNumber: string;
  hasApiKey: boolean;
  electricityDeviceId: string;
  gasDeviceId: string;
  enabled: boolean;
  pollIntervalSec: number;
  lastPollAt: string | null;
  lastError: string | null;
  deviceRegistered: boolean;
};

export type AdminUser = {
  id: string;
  username: string;
  displayName: string | null;
  isActive: boolean;
  role: string;
  roleName?: string;
  isAdmin?: boolean;
  createdAt: string;
  themePrefs?: UserThemePrefs;
  avatarData?: string | null;
  email?: string | null;
  /** Locked for signing in from outside after too many wrong passwords. */
  lockedOutside?: boolean;
  /** The second check (Authenticator app) is on. */
  secondCheck?: boolean;
};

export type RoleDef = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isAdmin: boolean;
  isSystem: boolean;
  sortOrder: number;
  permissions?: import("./lib/permissions").RolePermissions;
  createdAt: string;
  updatedAt: string;
};

export type EsphomeSensorInput = {
  name: string;
  slug: string;
  sensorType: string;
  unit?: string;
  esphomeEntityId: string;
};

export type EsphomeRelayInput = {
  name: string;
  slug: string;
  esphomeEntityId: string;
  gpioPin?: number;
};

export type EsphomeImportSuggestion = {
  esphomeName: string;
  mqttTopicPrefix: string;
  yamlFile: string;
  sensors: EsphomeSensorInput[];
  relays: EsphomeRelayInput[];
};

export type EsphomeCatalogEntry = {
  fileName: string;
  /** Server path under esphome/, e.g. living-room.yaml or devices/test.yaml */
  yamlPath: string;
  esphomeName: string;
  mqttTopicPrefix: string;
  registered: boolean;
  sensorCount: number;
  relayCount: number;
  suggestion: EsphomeImportSuggestion | null;
};

export type EsphomeBuilderValidationIssue = {
  path: string;
  message: string;
  code: string;
};

export type EsphomeBuilderValidation = {
  ok: boolean;
  valid: boolean;
  issues: EsphomeBuilderValidationIssue[];
};

export type EsphomeBuilderMapped = {
  kind: string;
  name: string;
  unit?: string | null;
  sourceType: "sensor" | "relay";
  stateTopic: string;
  commandTopic?: string | null;
  systemId: string | null;
};

export type EsphomeBuilderPreview = {
  ok: boolean;
  validation: { valid: boolean; issues: EsphomeBuilderValidationIssue[] };
  mapped: EsphomeBuilderMapped[] | null;
  yaml?: string | null;
};

export type EsphomeBuilderCreateResult = {
  ok: boolean;
  deviceId: string;
  yamlPath: string;
  lifecycleState: string;
  managementMode: string;
};

export type EsphomeCompileResult = {
  ok: boolean;
  lifecycleState: string;
  log: string;
  yamlPath: string;
};

export type EsphomeBuildPrerequisites = {
  ready: boolean;
  missing: string[];
  wifiConfigured: boolean;
  secretsFileExists: boolean;
};

export type PhoneRecord = { id: string; name: string; createdAt: string; lastSeenAt: string };
export type PhoneChoices = { automations: boolean; problems: boolean; extensions: boolean };

export type CameraRecord = {
  id: string;
  name: string;
  streamId: string;
  areaId: string | null;
  areaName: string | null;
  enabled: boolean;
  sortOrder: number;
  hasRtspUrl: boolean;
  /** Editors only — never includes the password value. */
  host?: string;
  port?: number;
  path?: string;
  username?: string;
  hasPassword?: boolean;
  connectionPreview?: string;
};

export type CameraBrandPreset = {
  id: string;
  label: string;
  pathTemplate: string;
  hint: string;
};

/** A device a new one may replace (Devices → Add device). */
export type DeviceReplaceCandidate = {
  deviceId: string;
  name: string;
  firmwareType: string;
  connection: DeviceRecord["connection"];
  online: boolean;
  moved: { name: string; kind: string }[];
  missing: { name: string; kind: string }[];
};

/** One thing a connected Matter or Zigbee device can do, before it is added. */
export type FoundDeviceItem = { slug: string; name: string; kind: string; unit: string | null; value: unknown };
export type MatterConnectState = (
  | { step: "idle" | "preparing" | "connecting" }
  | { step: "failed"; message: string }
  | { step: "found"; about: { maker: string | null; model: string | null }; items: FoundDeviceItem[] }
) & { bluetooth: boolean | null };
export type ZigbeeConnectState =
  | { step: "idle" | "preparing" | "looking" | "connecting" }
  | { step: "failed"; message: string }
  | { step: "found"; about: { maker: string | null; model: string | null; description: string | null }; items: FoundDeviceItem[] };
/** The Zigbee sticks plugged in. `locked`: devices already use the stick `using`, so no other can be chosen. */
export type ZigbeeSticks = { sticks: { id: string; name: string }[]; using: string | null; locked: boolean };

/** What was used in a period and what it cost. Costs: null without a price. */
export type General = HomeFormat & { timeZone: string };

export type EnergyUse = {
  period: EnergyPeriod;
  /** First and last day (YYYY-MM-DD). */
  start: string;
  end: string;
  /** It is still going on. */
  current: boolean;
  /** The moment it was asked, on the server. */
  now: number;
  /** The day to ask for to see the period before or after; null when there is none. */
  before: string | null;
  after: string | null;
  currency: string;
  bars: number[];
  sources: {
    id: string;
    kind: EnergyKind;
    name: string;
    unit: string;
    used: number;
    /** With the standing charge. */
    cost: number | null;
    standing: number | null;
    bars: number[];
    costBars: (number | null)[];
    /** Why its meter cannot be read now ("Offline"). */
    why: string | null;
  }[];
  sent: number;
  devices: EnergyDeviceUse[];
  everythingElse: { id: string; used: number; cost: number | null } | null;
  /** Something here measures its own use. */
  canChoose: boolean;
  /** The owner's name for it. */
  restColour: string | null;
  restName: string | null;
  /** The same part of the period before; null when it was not measured. `until` is the home's own time (2026-12-15T17:00). */
  previous: { until: string | null; sources: { id: string; used: number; cost: number | null }[] } | null;
  /** Asked for with Compare: each bar of the whole period before; null where a source was not measured yet. */
  beside: { bars: number[]; sources: { id: string; bars: (number | null)[]; costBars: (number | null)[] }[] } | null;
};
export type EnergyDeviceUse = { id: string; name: string; colour?: string | null; used: number; cost: number | null };

/** The owner's name, icon and colour; what is not there is automatic. */
export type EnergyLook = { name?: string; icon?: string; colour?: string };

/** What one meter counted today. */
export type EnergyToday = {
  id: string;
  kind: EnergyKind;
  name: string;
  unit: string;
  used: number;
  /** In each hour of the day, from midnight. */
  hours: number[];
  /** Up to this moment of the day before; null when that was not measured. */
  before: number | null;
  /** What measures it now. */
  device: string | null;
  recent: boolean;
  why: string | null;
};

/** The power now, in W. */
export type EnergyNow = {
  /** The time of day at the home, in hours. */
  hour: number;
  /** An electricity meter is chosen in Settings → Energy. */
  meter: boolean;
  grid: number | null;
  gridWhy: string | null;
  hasSolar: boolean;
  solar: number | null;
  solarWhy: string | null;
  sent: number;
  home: number | null;
  /** `watts` above zero: from the battery into the home. `charge`: how full, in %. */
  battery: { watts: number | null; charge: number | null; why: string | null; device: string | null } | null;
  /** What each meter counted today. Gas, water …: that is all their meters say. */
  today: EnergyToday[];
  /** Sent to the grid today, in kWh. */
  sentToday: number;
  /** How Everything else looks. */
  rest: EnergyLook | null;
  devices: { id: string; name: string; icon: string | null; colour: string | null; watts: number | null }[];
};

export type EnergySourceBody = {
  kind: EnergyKind;
  name?: string;
  itemId: string;
  sentItemId?: string | null;
  /** Another device that measures the same: it counts when the one in use gives no reading. */
  secondItemId?: string | null;
  /** Battery: how full it is (%), and whether its power above zero is filling it. */
  chargeItemId?: string | null;
  fillsAboveZero?: boolean;
  /** null: gas shown in m³. */
  kwhPerM3?: number | null;
  prices: EnergyPrice[];
};
export type EnergySource = EnergySourceBody & {
  id: string;
  name: string;
  unit: string;
  why: string | null;
  secondWhy: string | null;
  /** The reading that counts now. */
  inUse: string;
  /** The first day there is anything for. */
  since: string | null;
};
export type EnergyReading = { id: string; device: string; name: string; unit: string | null; value: number | null };
export type SecurityChoice = { id: string; name: string; area: string | null; device: string; kind: string };
export type SecuritySettings = {
  config: SecurityConfig;
  sensors: SecurityChoice[];
  sirens: SecurityChoice[];
  lights: SecurityChoice[];
  people: { id: string; name: string; phones: number }[];
  cameras: { id: string; name: string }[];
  /** Everyone who can sign in; `asks`: must type a code. */
  accounts: { id: string; name: string; wall: boolean; code: boolean; asks: boolean; you: boolean }[];
  armed: boolean;
};

export type EnergySettings = {
  currency: string;
  /** Prices and costs are shown; false: only the use. */
  costs: boolean;
  sources: EnergySource[];
  devices: { id: string; name: string; room: string | null; watts: number | null; on: boolean; icon: string | null; colour: string | null; /** Its name and icon by themselves, and the icon its owner chose here. */ autoName: string; autoIcon: string | null; ownIcon: string | null }[];
  readings: EnergyReading[];
};

/** A reading that can be calculated with, as it counts now. */
export type CalcReading = {
  id: string;
  deviceId: string;
  deviceName: string;
  areaName: string | null;
  name: string;
  kind: string;
  unit: string | null;
  value: number | null;
  /** How far apart two readings are. */
  difference?: boolean;
  /** Why it has no value ("Offline"). */
  short: string | null;
  /** A calculated reading: the readings it is made from. */
  madeFrom: string[] | null;
};
export type CalcBody = { name: string; roomId: string | null; op: CalcOp; whenMissing: CalcWhenMissing; sources: string[] };

export type DeviceRecord = {
  id: string;
  roomId: string | null;
  roomName: string | null;
  name: string;
  slug: string;
  mqttTopicPrefix: string | null;
  /** How Nexternel reaches the device. */
  connection: "mqtt" | "extension" | "zherodius" | "octopus" | "matter" | "zigbee" | "calculated" | "nexternel";
  /** A paired Zherodius device: its serial number, software version and address. */
  zherodius: {
    serial: string;
    version: string | null;
    address: string;
    hubName: string | null;
    /** The device no longer accepts this Nexternel: "forgotten" (removed on its page) or "reset"; null: fine. Offer Reconnect. */
    needsPairing: "forgotten" | "reset" | null;
  } | null;
  /** A Zigbee device: what it says about itself. */
  zigbee: { maker: string | null; model: string | null; description: string | null; version: string | null; battery: boolean; address: string } | null;
  /** A Matter device: what it says about itself. */
  matter: { maker: string | null; model: string | null; serial: string | null; version: string | null; network: string | null } | null;
  /** A calculated reading: what it is and the items it is made from. `broken`: readings it needs were removed. */
  calculated: { op: CalcOp; whenMissing: CalcWhenMissing; sources: string[]; broken: boolean } | null;
  esphomeName: string | null;
  firmwareType?: string;
  ipAddress: string | null;
  macAddress: string | null;
  isEnabled: boolean;
  isOnline: boolean;
  connectivityState?: "online" | "no_recent_data" | "offline";
  lastSeenAt: string | null;
  esphomeManagementMode?: string | null;
  esphomeLifecycleState?: string | null;
  esphomeYamlPath?: string | null;
  sensors: {
    id: string;
    name: string;
    slug: string;
    sensorType: string;
    unit: string | null;
    esphomeEntityId: string | null;
    mqttStateTopic: string | null;
    isEnabled: boolean;
    capabilityId?: string | null;
    systemId?: string | null;
    /** The owner's own name (null = the device's name above). */
    customName?: string | null;
    icon?: string | null;
  }[];
  relays: {
    id: string;
    name: string;
    slug: string;
    esphomeEntityId: string | null;
    mqttCommandTopic: string | null;
    mqttStateTopic: string | null;
    lastState: string | null;
    isEnabled: boolean;
    capabilityId?: string | null;
    systemId?: string | null;
    /** The owner's own name (null = the device's name above). */
    customName?: string | null;
    icon?: string | null;
  }[];
  /** Lights, blinds, fans, heating and air conditioning: their state is their item's live value. */
  controls: {
    id: string;
    name: string;
    slug: string;
    controlType: string;
    isEnabled: boolean;
    capabilityId: string | null;
    systemId: string | null;
    customName: string | null;
    icon: string | null;
  }[];
};

export type HistoryRange = "1h" | "6h" | "24h" | "7d";

export type HistoryPoint = { t: string; v: number };

export type HistoryResponse = {
  capabilityId: string;
  name: string;
  unit: string | null;
  range: HistoryRange;
  aggregateEvery: string;
  points: HistoryPoint[];
};

export type HistorySeriesResult = {
  capabilityId: string;
  name: string;
  unit: string | null;
  aggregateEvery: string;
  points: HistoryPoint[];
  error?: string;
};

export type HistoryBatchResponse = {
  range: HistoryRange;
  series: HistorySeriesResult[];
};

const HISTORY_CACHE_MS = 45_000;
const historyCache = new Map<string, { expires: number; data: HistoryResponse }>();
const historyBatchCache = new Map<string, { expires: number; data: HistoryBatchResponse }>();

function historyCacheKey(capabilityId: string, range: HistoryRange): string {
  return `${capabilityId}|${range}`;
}

async function fetchHistory(
  capabilityId: string,
  range: HistoryRange = "24h"
): Promise<HistoryResponse> {
  const key = historyCacheKey(capabilityId, range);
  const hit = historyCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data;

  return dashboardHistoryScheduler.run(`single|${key}`, async () => {
    const cached = historyCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.data;
    const data = await apiFetch<HistoryResponse>(
      `/api/v1/history?capabilityId=${encodeURIComponent(capabilityId)}&range=${encodeURIComponent(range)}`
    );
    historyCache.set(key, { expires: Date.now() + HISTORY_CACHE_MS, data });
    return data;
  });
}

async function fetchHistoryBatch(
  capabilityIds: string[],
  range: HistoryRange = "24h"
): Promise<HistoryBatchResponse> {
  const unique = [...new Set(capabilityIds.map((id) => id.trim()).filter(Boolean))].sort();
  if (unique.length === 0) {
    return { range, series: [] };
  }

  const batchKey = `${unique.join(",")}|${range}`;
  const hit = historyBatchCache.get(batchKey);
  if (hit && hit.expires > Date.now()) return hit.data;

  return dashboardHistoryScheduler.run(`batch|${batchKey}`, async () => {
    const cached = historyBatchCache.get(batchKey);
    if (cached && cached.expires > Date.now()) return cached.data;
    const raw = await apiFetch<HistoryBatchResponse | HistoryResponse>(
      `/api/v1/history?capabilityIds=${unique.map((id) => encodeURIComponent(id)).join(",")}&range=${encodeURIComponent(range)}`
    );
    const isBatch = (r: HistoryBatchResponse | HistoryResponse): r is HistoryBatchResponse =>
      "series" in r && Array.isArray(r.series);
    const data: HistoryBatchResponse = isBatch(raw)
      ? raw
      : {
          range: raw.range ?? range,
          series: [
            {
              capabilityId: raw.capabilityId,
              name: raw.name,
              unit: raw.unit,
              aggregateEvery: raw.aggregateEvery,
              points: raw.points,
            },
          ],
        };
    historyBatchCache.set(batchKey, { expires: Date.now() + HISTORY_CACHE_MS, data });

    for (const series of data.series) {
      historyCache.set(historyCacheKey(series.capabilityId, data.range), {
        expires: Date.now() + HISTORY_CACHE_MS,
        data: {
          capabilityId: series.capabilityId,
          name: series.name,
          unit: series.unit,
          range: data.range,
          aggregateEvery: series.aggregateEvery,
          points: series.points,
        },
      });
    }

    return data;
  });
}

/** V5 panel instance — persisted as `sections.panels[]` in schema v3. */
export type PanelInstance = {
  id: string;
  type: string;
  title?: string;
  layout: {
    i: string;
    x: number;
    y: number;
    w: number;
    h: number;
    minW?: number;
    minH?: number;
    maxW?: number;
    maxH?: number;
  };
  bindings: Record<string, unknown>;
  config: Record<string, unknown>;
};

/** @deprecated Legacy type name — use `PanelInstance`. Retained for editor/compatibility reads. */
export type WidgetInstance = PanelInstance;

/** Legacy v2 section fields — read compatibility only; not written by V5 save path. */
export type LegacyDashboardSectionFields = {
  widgets?: PanelInstance[];
};

export type DashboardSection = {
  id: string;
  title: string;
  order: number;
  collapsed?: boolean;
  roomId?: string | null;
  icon?: string;
  /** Section width on the page's 12-column grid: 12 full, 6 half, 4 third, 3 quarter */
  colSpan?: number;
  /** false: no title bar (icon, name, panel count) outside editing — just the frame round the panels. */
  showTitle?: boolean;
  /** V5 canonical placement records (schema v3+). */
  panels: PanelInstance[];
};

export type DashboardDocument = {
  schemaVersion: 2 | 3;
  name: string;
  tabIcon?: string;
  showTabLabel?: boolean;
  /** Section quick-jump chips below tab bar (off by default). */
  showSectionNav?: boolean;
  /** Steps panels are arranged on (six to a square): 60 (5 across) or 48 (4 across). */
  gridCols?: DashboardGridCols;
  sections: DashboardSection[];
};

export type BackupSchedule = {
  enabled: boolean;
  hour: number;
  keep: number;
  includeHistory: boolean;
  lastRunAt: string | null;
  lastOk: boolean | null;
  lastMessage: string | null;
  /** What is not in the last backup, in words (null: it is complete). */
  lastWithout: string | null;
};

export type StoredBackup = { name: string; sizeBytes: number; createdAt: string; automatic: boolean };

export type DashboardSummary = {
  id: string;
  name: string;
  isDefault: boolean;
  updatedAt: string;
  tabIcon?: string;
  showTabLabel?: boolean;
};

export type DashboardDetail = DashboardSummary & {
  document: DashboardDocument;
  ownerUserId: string | null;
  createdAt: string;
};

/** A paid add-on installed on this server (Settings → Extensions). */
export type AddonInfo = {
  id: string;
  name: string;
  kind: string;
  version: string;
  description: string | null;
  licenceId: string;
  holder: string | null;
  status: "active" | "expired" | "revoked" | "broken";
  message: string | null;
  validUntil: string | null;
  installedAt: string;
  checkedAt: string | null;
};

export type AddonsResponse = { available: boolean; serverId: string; addons: AddonInfo[] };

/** Nexternel's own kinds of message, each on or off for the bell (Settings → Notifications). */
export type BellTopics = { readings: boolean; devices: boolean; mqtt: boolean; disk: boolean; backup: boolean; updates: boolean; automations: boolean };

/** A device's connection in the last 24 hours (Devices → the device). */
export type AutomationPlace = { name: string; latitude: number; longitude: number };
export type AutomationStatus = { kind: "off" | "running" | "problem" | "waiting" | "ok" | "never"; at: string | null; text: string | null; nextAt: string | null };
export type Automation = { id: string; name: string; enabled: boolean; definition: AutomationDefinition; words: AutomationWords; status: AutomationStatus | null };

/** One line of the Activity log. */
/** A radio station (Radio Browser's id, name, where it is from, its sound). */
export type RadioStation = {
  uuid: string;
  name: string;
  url: string;
  logo: string;
  country: string;
  countryCode: string;
  place: string;
  language: string;
  tags: string;
  codec: string;
  bitrate: number;
};
export type RadioChoice = { value: string; label: string; count: number };
export type RadioNow = { title: string };
export type RadioPreset = { id: string; name: string; gains: number[] };
export type RadioSound = { preset: string; gains: number[]; balance: number; night: boolean; fade: boolean; sameVolume: boolean };
/** The home's radio: what plays, where the sound comes out, volume, sound settings, sleep timer. */
export type SharedRadio = {
  station: RadioStation | null;
  status: "stopped" | "starting" | "playing" | "problem" | "needsTouch" | "speakerGone";
  speaker: string | null;
  since: string | null;
  volume: number;
  sound: RadioSound;
  sleepAt: string | null;
};
/** An open screen that can play the radio. */
export type RadioScreen = { id: string };
/** Where a screen plays a station from, and its logo (both through Nexternel). */
export const radioListenUrl = (uuid: string) => apiUrl(`/api/v1/radio/listen/${encodeURIComponent(uuid)}`);
export const radioLogoUrl = (uuid: string) => apiUrl(`/api/v1/radio/logo/${encodeURIComponent(uuid)}`);
export type ListSummary = { id: string; name: string; open: number; done: number };
export type ListItem = { id: string; text: string; done: boolean; addedBy: string | null; addedAt: string; doneAt: string | null };
export type ListWithItems = { id: string; name: string; items: ListItem[] };
export type ActivityKind = "device" | "switch" | "update" | "dashboard" | "system" | "automation" | "security" | "list";
export type ActivityEntry = { at: string; kind: ActivityKind; deviceId: string | null; device: string | null; text: string; who: string | null; /** An automation's entry: its name, how it went, and what each item did. */ automation?: string | null; result?: "ok" | "problem" | "stopped" | null; detail?: string | null };

/** A board's health report (every minute, and on Check now). */
export type BoardHealthReport = {
  at: string;
  uptimeS: number;
  rssi: number | null;
  wifiDrops: number | null;
  mqttDrops: number | null;
  heap: number | null;
  heapMin: number | null;
  resetReason: string | null;
  version: string | null;
  ip?: string | null;
  accessPoint?: string | null;
  channel?: number | null;
  lastBreakS?: number | null;
  lastBreakEndedAt?: string | null;
};

/** How a board's health reports went: its signal over time (rssi null: a gap) and reports that did not arrive. */
export type BoardHealthHistory = {
  points: { at: string; rssi: number | null }[];
  received: number;
  expected: number;
  weakest: number | null;
  strongest: number | null;
  mqttDrops: number;
};

/** A board's emergency Wi-Fi hotspot: the shared one (name + password), or one set in its own file. */
export type BoardHotspot = { own: false; name: string; password: string | null } | { own: true; name: string | null };

export type DeviceConnection = {
  state: "online" | "offline" | "unknown";
  since: string | null;
  outages: { from: string; to: string | null; minutes: number }[];
  longestMinutes: number;
  restarts: number;
  wifiDbm: number | null;
  wifiAt?: string | null;
  wifiQuality: string | null;
  restartedAt: string | null;
  health?: BoardHealthReport | null;
};

/** An ESPHome board as ESPHome sees it (Devices → board updates). */
export type BoardStatus = {
  deviceId: string;
  name: string;
  kind: "esphome" | "zherodius";
  file: string | null;
  known: boolean;
  linkProblem: "none" | "several" | null;
  choices: string[];
  needsUpdate: boolean;
  /** Why it needs an update, in plain words (never "update" without one). */
  updateReason?: string | null;
  /** Zherodius: what is new in the waiting version, for the device's own page. */
  updateNotes?: string | null;
  /**
   * current: runs the newest software; update: needs one; unknown: the board does not report which software it runs yet;
   * own-page: a Zherodius board too old to be updated from Nexternel (updated once on its own page, then Nexternel can).
   */
  updateState: "current" | "update" | "unknown" | "own-page";
  /** The software fingerprint the board reports (what it runs), or null. */
  fingerprint: string | null;
  reachable: boolean;
  deployedVersion: string | null;
  currentVersion: string | null;
  /** How often it dropped off Wi-Fi in the last 15 minutes (UNSTEADY_DROPS or more: unsteady). */
  recentDrops: number;
};
/** From this many drop-outs in 15 minutes a board's Wi-Fi counts as unsteady (same as the server). */
export const UNSTEADY_DROPS = 3;
/** One kept board update: outcome and everything ESPHome wrote. */
export type BoardUpdateLog = { id: string; deviceId: string; startedAt: string; finishedAt: string; outcome: string; message: string; log: string };
/** New board software being prepared after the shared board settings changed (build only). */
export type BoardPrepareRun = { running: boolean; done: number; total: number; current: string | null };
export type BoardUpdateStep = "waiting" | "preparing" | "sending" | "restarting" | "done" | "failed";
/** A failed board update nobody has closed yet (the board's newest kept update). */
export type BoardUpdateFailure = { logId: string; deviceId: string; name: string; finishedAt: string; message: string };

export type BoardUpdateRun = {
  running: boolean;
  startedAt: string | null;
  /** Who started it. */
  startedBy?: string | null;
  items: { deviceId: string; name: string; kind: "esphome" | "zherodius"; step: BoardUpdateStep; message: string; startedAt: string | null; finishedAt: string | null; logId: string | null }[];
};
