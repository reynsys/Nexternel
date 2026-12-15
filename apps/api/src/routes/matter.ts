/**
 * Devices → Add device → Matter device (apps/ui …/MatterDeviceWizard.tsx):
 *   GET    /api/v1/matter/connect   how connecting goes, and what the device can do once it is connected
 *   POST   /api/v1/matter/connect   connect a device with its setup code (answers at once)
 *   DELETE /api/v1/matter/connect   the window closed: a device connected but not added is let go
 *   POST   /api/v1/matter/devices   add the connected device with the readings and switches chosen
 */
import type { FastifyInstance } from "fastify";
import { logActivity } from "../activity/activity.js";
import { requirePermission } from "../auth/rbac.js";
import { getDeviceDetailed } from "../devices/service.js";
import { addConnectedDevice, connectDevice, connectState, dropConnecting, matterHasBluetooth, MatterRefusedError } from "../matter/service.js";

const refused = (message: string) => ({ error: { code: "validation_error", message } });
const textOf = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 100) : "");

export async function matterRoutes(app: FastifyInstance) {
  app.get("/api/v1/matter/connect", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    return { ...connectState(), bluetooth: matterHasBluetooth() };
  });

  app.post<{ Body: { code?: unknown; name?: unknown } }>("/api/v1/matter/connect", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const name = textOf(request.body?.name);
    if (!name) return reply.code(400).send(refused("Name is missing"));
    try {
      connectDevice(request.body?.code, name);
      return { ok: true };
    } catch (err) {
      if (err instanceof MatterRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });

  app.delete("/api/v1/matter/connect", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    dropConnecting();
    return { ok: true };
  });

  app.post<{ Body: { name?: unknown; roomId?: unknown; items?: unknown } }>("/api/v1/matter/devices", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const b = request.body ?? {};
    const name = textOf(b.name);
    if (!name) return reply.code(400).send(refused("Name is missing"));
    const items = (Array.isArray(b.items) ? b.items : [])
      .map((i) => ({ slug: textOf((i as Record<string, unknown>)?.slug), name: textOf((i as Record<string, unknown>)?.name) }))
      .filter((i) => i.slug);
    try {
      const deviceId = await addConnectedDevice({ name, roomId: typeof b.roomId === "string" && b.roomId ? b.roomId : null, items });
      void logActivity({ kind: "device", deviceId, text: `${name} added (Matter device)`, who: request.user?.username ?? null });
      return reply.code(201).send({ device: await getDeviceDetailed(deviceId) });
    } catch (err) {
      if (err instanceof MatterRefusedError) return reply.code(400).send(refused(err.message));
      throw err;
    }
  });
}
