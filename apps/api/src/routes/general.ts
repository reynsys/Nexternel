import type { FastifyPluginAsync } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { requireUser } from "../auth/plugin.js";
import { automations } from "../automations/service.js";
import { changeGeneral, general } from "../system/general.js";

/** Settings → General: time zone, clock, dates, first day of the week, wind, temperature. */
export const generalRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/general", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return { general: general() };
  });
  app.put("/api/v1/general", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const was = general().timeZone;
    await changeGeneral(request.body);
    // Times of day and sunrise are worked out again.
    if (general().timeZone !== was) await automations.reload();
    return { general: general() };
  });
};
