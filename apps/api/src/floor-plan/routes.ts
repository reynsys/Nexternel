/**
 * The floor plan: read by everyone who can see Areas or dashboards (Floor plan panels), drawn and saved on the
 * Areas page by those who may edit Areas. Saving reaches every open screen by itself (live "floor-plan").
 */
import type { FastifyPluginAsync } from "fastify";
import { FloorPlanSchema } from "@nexternel/domain";
import { hasPermission, requirePermission } from "../auth/rbac.js";
import { sunTimes } from "../automations/sun.js";
import { getPlace } from "../system/home.js";
import { getPool } from "../db.js";
import { readHomeFloorPlan, writeHomeFloorPlan } from "./store.js";

export const floorPlanRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/floor-plan", async (request, reply) => {
    // dashboards' Floor plan panels show it to those who may not open the Areas page too
    const user = request.user;
    if (!user || !(hasPermission(user, "viewAreas") || hasPermission(user, "viewDashboards"))) {
      requirePermission(request, reply, "viewAreas");
      return;
    }
    const plan = await readHomeFloorPlan();
    const drawn = [...new Set(plan.areas.map((a) => a.areaId))];
    const [names, place] = await Promise.all([
      drawn.length ? getPool().query<{ id: string; name: string }>(`SELECT id, name FROM rooms WHERE id = ANY($1::uuid[])`, [drawn]) : { rows: [] },
      getPlace(),
    ]);
    // today's sunrise and sunset where the home is, for panels whose Light follows the time
    const sun = place ? sunTimes(new Date(), place.latitude, place.longitude) : null;
    return { plan, areas: names.rows, sun };
  });

  app.put("/api/v1/floor-plan", async (request, reply) => {
    if (!requirePermission(request, reply, "editAreas")) return;
    const parsed = FloorPlanSchema.safeParse((request.body as { plan?: unknown } | null)?.plan);
    if (!parsed.success) {
      return reply.code(400).send({ error: { code: "validation_error", message: "The floor plan could not be saved: something in the drawing is not valid." } });
    }
    return { plan: await writeHomeFloorPlan(parsed.data) };
  });
};
