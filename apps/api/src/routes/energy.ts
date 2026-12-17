/**
 * Energy.
 *   GET    /api/v1/energy/use?period=day|week|month|year&date=YYYY-MM-DD   for Energy panels
 *   GET    /api/v1/energy/now        the power now
 *   GET    /api/v1/energy/settings   Settings → Energy
 *   PUT    /api/v1/energy/currency · /api/v1/energy/costs · /api/v1/energy/look · /api/v1/energy/devices
 *   POST   /api/v1/energy/sources · PUT, DELETE /api/v1/energy/sources/:id
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { energy, EnergyRefusedError } from "../energy/service.js";

const GONE = { error: { code: "not_found", message: "This meter is no longer there" } };

export async function energyRoutes(app: FastifyInstance) {
  /** Only who may change devices; words for the owner when it cannot be done. */
  const write = (work: (request: FastifyRequest, reply: FastifyReply) => Promise<unknown>) => async (request: FastifyRequest, reply: FastifyReply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      return await work(request, reply);
    } catch (err) {
      if (err instanceof EnergyRefusedError) return reply.code(400).send({ error: { code: "validation_error", message: err.message } });
      throw err;
    }
  };
  const idOf = (request: FastifyRequest) => (request.params as { id: string }).id;
  const bodyOf = (request: FastifyRequest) => (request.body ?? {}) as Record<string, unknown>;

  app.get<{ Querystring: { period?: string; date?: string; compare?: string } }>("/api/v1/energy/use", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return energy.use(request.query.period, request.query.date, request.query.compare);
  });
  app.get("/api/v1/energy/now", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return energy.now();
  });

  app.get("/api/v1/energy/settings", async (request, reply) => {
    if (!requirePermission(request, reply, "viewSystem")) return;
    return energy.settings();
  });
  app.put("/api/v1/energy/currency", write(async (request) => {
    await energy.setCurrency(bodyOf(request).currency);
    return { ok: true };
  }));
  app.put("/api/v1/energy/costs", write(async (request) => {
    await energy.setCosts(bodyOf(request).costs);
    return { ok: true };
  }));
  app.put("/api/v1/energy/look", write(async (request) => {
    await energy.setLook(request.body);
    return { ok: true };
  }));
  app.put("/api/v1/energy/devices", write(async (request) => {
    await energy.setDevices(bodyOf(request).ids);
    return { ok: true };
  }));
  app.post("/api/v1/energy/sources", write(async (request, reply) => reply.code(201).send({ id: await energy.addSource(request.body) })));
  app.put("/api/v1/energy/sources/:id", write(async (request, reply) => ((await energy.changeSource(idOf(request), request.body)) ? { ok: true } : reply.code(404).send(GONE))));
  app.delete("/api/v1/energy/sources/:id", write(async (request, reply) => ((await energy.removeSource(idOf(request))) ? { ok: true } : reply.code(404).send(GONE))));
}
