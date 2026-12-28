import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { PluginGrants, PluginManifest } from "@nexternel/plugin-sdk";
import { getPool } from "../db.js";
import { parseCalendarEntries, setCalendarDates } from "../calendar/calendar.js";
import { listCapabilities } from "../capabilities/store.js";
import { isHistoryRange, type HistoryRange } from "../history/influx.js";
import { queryCapabilityHistory } from "../history/query.js";
import { addNotification, normalizePluginBell, pluginMessageLevel, type PluginBell } from "../notifications/service.js";
import { getLiveState } from "../telemetry/state-cache.js";
import { statusEngine } from "../capabilities/status-lights.js";
import { CELSIUS, shownUnit, STATUS_WORDS, statusReason, toShown, type Measure } from "@nexternel/domain";
import { APP_VERSION } from "../version.js";
import { definePluginDevices, parseDeviceDefs, recordPluginReadings } from "./devices.js";
import { waitForPluginEvents } from "./events.js";
import { replyToPageCall } from "./pages.js";
import { replyToPanelRequest, setPanelContent } from "./panels.js";
import { pluginOwnSecret, pluginIdFromToken, tokenMatches } from "./secrets.js";
import { logPluginAction, normalizeGrants, pluginSettingsForRuntime, savePluginSettings } from "./service.js";

/**
 * The plugin doorway: the only part of Nexternel a plugin can talk to.
 * Every request carries the plugin's own token; every action is checked against what the
 * person approved for that plugin.
 */
type Caller = { id: string; name: string; manifest: PluginManifest; grants: PluginGrants; settings: Record<string, unknown>; bell: PluginBell };

declare module "fastify" {
  interface FastifyRequest {
    plugin?: Caller;
  }
}

function deny(reply: FastifyReply, code: number, message: string) {
  return reply.code(code).send({ error: { code: code === 403 ? "not_allowed" : "unauthorized", message } });
}

async function identify(request: FastifyRequest): Promise<Caller | null> {
  const header = request.headers.authorization;
  const m = typeof header === "string" ? /^Bearer\s+(nxp_\S+)$/.exec(header) : null;
  if (!m) return null;
  const token = m[1]!;
  const id = pluginIdFromToken(token);
  if (!id) return null;
  const res = await getPool().query<{
    id: string; enabled: boolean; manifest: PluginManifest; grants: Partial<PluginGrants>; settings: Record<string, unknown>; token_hash: string | null; bell: string;
  }>(`SELECT id, enabled, manifest, grants, settings, token_hash, bell FROM installed_plugins WHERE id = $1`, [id]);
  const row = res.rows[0];
  if (!row || !row.enabled || !tokenMatches(token, row.token_hash)) return null;
  return {
    id: row.id,
    name: row.manifest.name ?? row.id,
    manifest: row.manifest,
    grants: normalizeGrants(row.grants, row.manifest.permissions ?? {}),
    settings: row.settings,
    bell: normalizePluginBell(row.bell),
  };
}

/** Areas the plugin may read; null = none, "all" = every area. */
function readableAreas(grants: PluginGrants): null | "all" | Set<string> {
  if (grants.read === null) return null;
  if (grants.read === "all") return "all";
  return new Set(grants.read);
}

// At most this many notifications per plugin per hour, so a faulty plugin cannot flood the bell.
const NOTIFY_PER_HOUR = 30;
const notifyTimes = new Map<string, number[]>();

/**
 * A reading's status light by the owner's own limits (Settings of the reading): "warning"
 * or "alarm", and which limit it passed. Null when it is normal or has no light. Extensions use
 * this instead of judging readings themselves.
 */
function readingStatus(id: string, value: unknown, measure: Measure): { state: "watch" | "alert"; words: string; reason: string } | null {
  const st = statusEngine.get(id);
  if (!st?.settings || (st.state !== "watch" && st.state !== "alert") || typeof value !== "number") return null;
  return { state: st.state, words: STATUS_WORDS[st.state], reason: statusReason(value, st.settings.limits, st.state, measure) };
}

/** An item's value for an extension: temperatures in the home's own unit, like the unit sent with it. */
function valueFor(value: unknown, measure: Measure): unknown {
  if (typeof value === "number") return toShown(value, measure);
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  // Heating and air conditioning.
  const o = value as Record<string, unknown>;
  const degrees = ["target", "current", "outside"].filter((k) => typeof o[k] === "number").map((k) => [k, toShown(o[k] as number, CELSIUS)]);
  return { ...o, ...Object.fromEntries(degrees) };
}

export const pluginDoorwayRoutes: FastifyPluginAsync = async (app) => {
  app.addHook("preHandler", async (request, reply) => {
    const caller = await identify(request);
    if (!caller) return deny(reply, 401, "Unknown or expired plugin token");
    request.plugin = caller;
  });

  app.get("/api/v1/plugin-api/self", async (request) => {
    const p = request.plugin!;
    return {
      id: p.id,
      name: p.name,
      version: p.manifest.version,
      nexternelVersion: APP_VERSION,
      grants: p.grants,
      secret: pluginOwnSecret(p.id),
      settings: pluginSettingsForRuntime(p.manifest, p.settings),
    };
  });

  app.put<{ Body: { devices?: unknown } }>("/api/v1/plugin-api/devices", async (request, reply) => {
    const p = request.plugin!;
    if (!p.grants.devices) return deny(reply, 403, "Adding devices was not approved for this plugin");
    const parsed = parseDeviceDefs(request.body?.devices);
    if (!parsed.ok) return reply.code(400).send({ error: { code: "bad_request", message: parsed.error } });
    await definePluginDevices(p.id, parsed.devices);
    return { ok: true, devices: parsed.devices.length };
  });

  app.put<{ Body: { entries?: unknown; problem?: unknown } }>("/api/v1/plugin-api/calendar", async (request, reply) => {
    const p = request.plugin!;
    if (!p.grants.calendar) return deny(reply, 403, "Showing dates in the Calendar was not approved for this plugin");
    const parsed = parseCalendarEntries(request.body?.entries);
    if (!parsed.ok) return reply.code(400).send({ error: { code: "bad_request", message: parsed.error } });
    const problem = typeof request.body?.problem === "string" ? request.body.problem.trim().slice(0, 300) : "";
    await setCalendarDates(p.id, parsed.entries, problem || null);
    return { ok: true, dates: parsed.entries.length };
  });

  app.put<{ Body: { values?: unknown } }>("/api/v1/plugin-api/settings", async (request, reply) => {
    const p = request.plugin!;
    const values = request.body?.values;
    if (typeof values !== "object" || values === null || Array.isArray(values)) {
      return reply.code(400).send({ error: { code: "bad_request", message: "values must be an object" } });
    }
    const result = await savePluginSettings(p.id, values as Record<string, unknown>, { restart: false });
    if (!result.ok) return reply.code(400).send({ error: { code: "bad_request", message: result.errors.join("; ") } });
    return { ok: true };
  });

  app.post<{ Body: { readings?: unknown } }>("/api/v1/plugin-api/readings", async (request, reply) => {
    const p = request.plugin!;
    if (!p.grants.devices) return deny(reply, 403, "Adding devices was not approved for this plugin");
    const list = Array.isArray(request.body?.readings) ? request.body!.readings : null;
    if (!list || list.length > 500) {
      return reply.code(400).send({ error: { code: "bad_request", message: "readings must be a list of at most 500" } });
    }
    const readings = list
      .filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null)
      .map((r) => ({ device: String(r.device ?? ""), item: String(r.item ?? ""), value: r.value }));
    const unknown = await recordPluginReadings(p.id, readings);
    return { ok: true, unknown };
  });

  app.get<{ Querystring: { wait?: string } }>("/api/v1/plugin-api/events", async (request) => {
    const waitMs = Math.min(Math.max(Number(request.query.wait ?? 25) || 25, 0), 25) * 1000;
    return { events: await waitForPluginEvents(request.plugin!.id, waitMs) };
  });

  app.get("/api/v1/plugin-api/capabilities", async (request, reply) => {
    const p = request.plugin!;
    const areas = readableAreas(p.grants);
    if (areas === null) return deny(reply, 403, "Reading was not approved for this plugin");
    const control = new Set(p.grants.control);
    const rows = await listCapabilities();
    return {
      capabilities: rows
        .filter((c) => areas === "all" || areas.has(c.area_id ?? c.room_id ?? ""))
        .map((c) => {
          const s = getLiveState(c.id);
          return {
            id: c.id,
            name: c.name,
            kind: c.kind,
            unit: shownUnit(c) || null,
            device: c.device_name,
            area: c.room_name,
            areaId: c.area_id ?? c.room_id,
            value: valueFor(s?.value ?? null, c),
            quality: s?.quality ?? "unknown",
            updatedAt: s?.updatedAt ?? null,
            canControl: control.has(c.id),
            status: readingStatus(c.id, s?.value, c),
          };
        }),
    };
  });

  app.get<{ Querystring: { ids?: string; range?: string } }>("/api/v1/plugin-api/history", async (request, reply) => {
    const p = request.plugin!;
    const areas = readableAreas(p.grants);
    if (areas === null) return deny(reply, 403, "Reading was not approved for this plugin");
    const range = (request.query.range ?? "24h") as HistoryRange;
    if (!isHistoryRange(range)) {
      return reply.code(400).send({ error: { code: "bad_request", message: "range must be one of: 1h, 6h, 24h, 7d" } });
    }
    const ids = (request.query.ids ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 24);
    const readable = new Map((await listCapabilities()).map((c) => [c.id, c]));
    const allowed = ids.filter((id) => {
      const c = readable.get(id);
      return c && (areas === "all" || areas.has(c.area_id ?? c.room_id ?? ""));
    });
    const series = await Promise.all(allowed.map((id) => queryCapabilityHistory(id, range)));
    return {
      range,
      series: series.map((s) => {
        const c = readable.get(s.capabilityId);
        return c ? { ...s, unit: shownUnit(c) || null, points: s.points.map((p) => ({ ...p, v: toShown(p.v, c) })) } : s;
      }),
    };
  });

  app.post<{ Body: { capabilityId?: string; action?: string } }>("/api/v1/plugin-api/control", async (request, reply) => {
    const p = request.plugin!;
    const id = request.body?.capabilityId ?? "";
    const action = request.body?.action;
    if (!p.grants.control.includes(id)) return deny(reply, 403, "Controlling this device was not approved for this plugin");
    if (action !== "on" && action !== "off" && action !== "toggle") {
      return reply.code(400).send({ error: { code: "bad_request", message: "action must be on, off or toggle" } });
    }
    const { devicePath } = await import("../devices/device-path-store.js");
    try {
      const result = await devicePath.switchItem(id, action, `Plugin ${p.id}`);
      await logPluginAction(p.id, "control", { capabilityId: id, action, value: result.value });
      return { ok: true, value: result.value };
    } catch (err) {
      return reply.code(400).send({ error: { code: "command_failed", message: err instanceof Error ? err.message : "Command failed" } });
    }
  });

  app.post<{ Body: { title?: string; body?: string; level?: string } }>("/api/v1/plugin-api/notify", async (request, reply) => {
    const p = request.plugin!;
    if (!p.grants.notify) return deny(reply, 403, "Notifications were not approved for this plugin");
    const title = typeof request.body?.title === "string" ? request.body.title.trim() : "";
    if (!title) return reply.code(400).send({ error: { code: "bad_request", message: "title is required" } });
    const now = Date.now();
    const recent = (notifyTimes.get(p.id) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= NOTIFY_PER_HOUR) {
      return reply.code(429).send({ error: { code: "too_many", message: `At most ${NOTIFY_PER_HOUR} notifications per hour` } });
    }
    recent.push(now);
    notifyTimes.set(p.id, recent);
    // The person chooses which of this plugin's messages reach the bell; the plugin is not told.
    const level = pluginMessageLevel(request.body?.level, p.bell);
    if (!level) return { ok: true, id: null };
    const n = await addNotification({
      source: `plugin:${p.id}`,
      sourceName: p.name,
      level,
      title,
      body: typeof request.body?.body === "string" ? request.body.body : "",
    });
    return { ok: true, id: n.id };
  });

  /** The answer to a question asked on one of this plugin's panels (send the full text so far). */
  app.post<{ Params: { id: string }; Body: { text?: unknown; done?: unknown; error?: unknown } }>(
    "/api/v1/plugin-api/panel-replies/:id",
    async (request, reply) => {
      const ok = replyToPanelRequest(request.plugin!.id, request.params.id, request.body ?? {});
      if (!ok) return reply.code(404).send({ error: { code: "not_found", message: "Unknown, finished or expired question" } });
      return { ok: true };
    }
  );

  /** The reply to a question from one of this plugin's pages. */
  app.post<{ Params: { id: string }; Body: { result?: unknown; error?: unknown } }>(
    "/api/v1/plugin-api/page-replies/:id",
    async (request, reply) => {
      const ok = replyToPageCall(request.plugin!.id, request.params.id, request.body ?? {});
      if (!ok) return reply.code(404).send({ error: { code: "not_found", message: "Unknown or expired call" } });
      return { ok: true };
    }
  );

  app.put<{ Params: { panelId: string }; Body: { title?: unknown; body?: unknown } }>(
    "/api/v1/plugin-api/panels/:panelId/content",
    async (request, reply) => {
      const p = request.plugin!;
      const error = await setPanelContent(p.id, request.params.panelId, p.manifest, request.body ?? {});
      if (error) return reply.code(400).send({ error: { code: "bad_request", message: error } });
      return { ok: true };
    }
  );

  app.post<{ Body: { state?: string; message?: string } }>("/api/v1/plugin-api/status", async (request) => {
    const p = request.plugin!;
    const state = request.body?.state === "error" || request.body?.state === "warning" ? request.body.state : "ok";
    const message = typeof request.body?.message === "string" ? request.body.message.slice(0, 300) : "";
    // Shown in the extension's row under Manage extensions: the level in the status chip, the message under the name.
    // The container reports whether it is running.
    await getPool().query(
      `UPDATE installed_plugins SET status_level = $2, status_message = $3, status_at = NOW() WHERE id = $1`,
      [p.id, state, message || null]
    );
    return { ok: true };
  });
};
