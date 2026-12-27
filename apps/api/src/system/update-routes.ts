import type { FastifyPluginAsync } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { allUpdateLogs, checkForUpdate, dismissUpdateRun, startUpdate, updateStatus } from "./updates.js";
import { currentMaintenance } from "./maintenance.js";

export const updateRoutes: FastifyPluginAsync = async (app) => {
  const failed = (err: unknown) => ({
    error: { code: "update_failed", message: err instanceof Error ? err.message : "Something went wrong" },
  });

  /** Whether maintenance mode is on (shown as a banner to everyone signed in). */
  app.get("/api/v1/system/maintenance", async () => currentMaintenance());

  app.get("/api/v1/system/update", async (request, reply) => {
    if (!requirePermission(request, reply, "viewSystem")) return;
    return updateStatus();
  });

  /** The full logs of the last updates, as one text file. */
  app.get("/api/v1/system/update/logs", async (request, reply) => {
    if (!requirePermission(request, reply, "viewSystem")) return;
    const text = await allUpdateLogs();
    if (!text) return reply.code(404).send({ error: { code: "not_found", message: "There is no update log yet." } });
    return reply.type("text/plain; charset=utf-8").send(text);
  });

  app.post("/api/v1/system/update/check", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    return checkForUpdate();
  });

  app.post("/api/v1/system/update/start", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    try {
      return await startUpdate();
    } catch (err) {
      return reply.code(400).send(failed(err));
    }
  });

  app.post("/api/v1/system/update/dismiss", async (request, reply) => {
    if (!requirePermission(request, reply, "manageUsers")) return;
    try {
      return await dismissUpdateRun();
    } catch (err) {
      return reply.code(400).send(failed(err));
    }
  });
};
