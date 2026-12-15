/**
 * Devices → Add device → Calculated reading (apps/ui …/CalculatedReadingForm.tsx):
 *   GET  /api/v1/calculated/readings   the readings that can be chosen, with their values now
 *   POST /api/v1/calculated            add one
 *   PUT  /api/v1/calculated/:id        change one (id = its device)
 * Removing it is removing its device.
 */
import type { FastifyInstance } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { CalcRefusedError, calculatedReadings } from "../calculated/service.js";
import { publishChange } from "../live/changes.js";
import { afterDeviceMutation } from "./devices.js";

const refused = (message: string) => ({ error: { code: "validation_error", message } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function calculatedRoutes(app: FastifyInstance) {
  app.get("/api/v1/calculated/readings", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    return { readings: calculatedReadings.readings() };
  });

  app.post("/api/v1/calculated", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      const id = await calculatedReadings.add(request.body, afterDeviceMutation, request.user?.username ?? null);
      publishChange("devices");
      return reply.code(201).send({ device: { id } });
    } catch (err) {
      if (err instanceof CalcRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });

  app.put<{ Params: { id: string } }>("/api/v1/calculated/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      if (!UUID.test(request.params.id) || !(await calculatedReadings.change(request.params.id, request.body, afterDeviceMutation, request.user?.username ?? null))) {
        return reply.code(404).send({ error: { code: "not_found", message: "This calculated reading is no longer there" } });
      }
      publishChange("devices");
      return { ok: true };
    } catch (err) {
      if (err instanceof CalcRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });
}
