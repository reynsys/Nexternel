import type { FastifyPluginAsync } from "fastify";
import { requireUser } from "../auth/plugin.js";
import { pluginHostLastContact } from "../plugins/host-routes.js";
import { listCalendar } from "./calendar.js";

/** Until the part that runs the extensions is first heard, its silence counts from Nexternel's own start. */
const startedAt = Date.now();

export const calendarRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/calendar", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return { sources: await listCalendar(pluginHostLastContact() || startedAt) };
  });
};
