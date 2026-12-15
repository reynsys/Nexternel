/**
 * Devices → Add device → Nexternel switch (apps/ui …/NexternelSwitchForm.tsx):
 *   POST /api/v1/nexternel-switches       add one
 *   PUT  /api/v1/nexternel-switches/:id   change its name and area (id = its device)
 * Removing it is removing its device.
 */
import type { FastifyInstance } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { publishChange } from "../live/changes.js";
import { addNexternelSwitch, changeNexternelSwitch, SwitchRefusedError } from "../nexternel-switch/service.js";
import { afterDeviceMutation } from "./devices.js";

const refused = (message: string) => ({ error: { code: "validation_error", message } });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function nexternelSwitchRoutes(app: FastifyInstance) {
  app.post("/api/v1/nexternel-switches", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      const id = await addNexternelSwitch(request.body, afterDeviceMutation, request.user?.username ?? null);
      publishChange("devices");
      return reply.code(201).send({ device: { id } });
    } catch (err) {
      if (err instanceof SwitchRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });

  app.put<{ Params: { id: string } }>("/api/v1/nexternel-switches/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      if (!UUID.test(request.params.id) || !(await changeNexternelSwitch(request.params.id, request.body, afterDeviceMutation, request.user?.username ?? null))) {
        return reply.code(404).send({ error: { code: "not_found", message: "This Nexternel switch is no longer there" } });
      }
      publishChange("devices");
      return { ok: true };
    } catch (err) {
      if (err instanceof SwitchRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });
}
