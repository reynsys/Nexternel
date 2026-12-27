import type { FastifyPluginAsync } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { APP_VERSION } from "../version.js";
import { lastLines, listPartLog, partsWithEntries, readLogsNow } from "./log-keeper.js";
import { PARTS } from "./log-lines.js";
import { allUpdateLogs, updateHistory, updateLogOf } from "./updates.js";

const PAGE = 100;

/** Settings → System → Logs. For people who may manage users: logs say who did what from where. */
export const logRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Querystring: { part?: string; before?: string } }>("/api/v1/system/logs", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    const { part, before } = request.query;
    if ((part && !(part in PARTS)) || (before && Number.isNaN(Date.parse(before)))) {
      return reply.code(400).send({ error: { code: "bad_request", message: "Unknown part or time" } });
    }
    // What happened a moment ago too, not only up to the last minute's reading.
    if (!before) await readLogsNow().catch((err) => request.log.warn({ err }, "the logs of Nexternel's parts could not be read"));
    const entries = await listPartLog({ part, before, limit: PAGE });
    return { updates: await updateHistory(), entries, parts: await partsWithEntries(), more: entries.length === PAGE };
  });

  /** The whole log of one update, every line. */
  app.get<{ Querystring: { ended?: string } }>("/api/v1/system/logs/update", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    const log = await updateLogOf(request.query.ended ?? "");
    if (log === null) return reply.code(404).send({ error: { code: "not_found", message: "This update log is no longer kept." } });
    return { log };
  });

  /** Everything in one text file, without passwords. */
  app.get("/api/v1/system/logs/download", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    const kept = await listPartLog({ limit: 5_000 });
    const lines = kept.map((e) => `${e.lastAt}  ${e.level.padEnd(7)}  ${e.partName}${e.times > 1 ? ` (${e.times} times since ${e.firstAt})` : ""}: ${e.text}`);
    const text = [
      `Nexternel ${APP_VERSION}, logs of ${new Date().toISOString()} (times in UTC)`,
      `===== Errors and warnings, last 30 days =====\n${lines.join("\n") || "None"}\n`,
      await allUpdateLogs(),
      await lastLines().catch((e: Error) => `The parts' own logs could not be read: ${e.message}`),
    ].join("\n\n");
    return reply
      .type("text/plain; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="nexternel-logs-${new Date().toISOString().slice(0, 10)}.txt"`)
      .send(text);
  });
};
