/**
 * Devices → Add device → MQTT device (the add window, apps/ui …/MqttDeviceWizard.tsx):
 *   POST /api/v1/mqtt-devices/login   its own login (name + password, shown once) and where to connect
 *   DELETE /api/v1/mqtt-devices/login/:username   the window closed without adding: that login stops working
 *   POST /api/v1/mqtt-devices/listen  start or keep listening; answers with what has been heard
 *   POST /api/v1/mqtt-devices         add the device with the readings and switches chosen
 *   POST /api/v1/mqtt-devices/:id/new-password   a new password for a device's own login
 */
import type { FastifyPluginAsync } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { config } from "../config.js";
import { afterDeviceMutation } from "../routes/devices.js";
import { getDeviceDetailed } from "../devices/service.js";
import { detectedHostIp, localHostName } from "../system/host-ip.js";
import { refreshTelemetrySubscriptions } from "../telemetry/mqtt.js";
import { logActivity } from "../activity/activity.js";
import { heardMessages, keepListening } from "./listen.js";
import { forgetUnusedLogin, makeDeviceLogin, newPasswordForDevice } from "./logins.js";
import { cleanMqttDeviceInput, createMqttDevice, giveHistoryPlaces, MqttDeviceInputError } from "./service.js";

/** Where a device connects: this computer's address and name, and the message service's port. */
function connectTo() {
  let port = 1883;
  try {
    const p = Number(new URL(config.mqttBroker()).port);
    if (p) port = p;
  } catch {
    /* the usual port */
  }
  return { address: detectedHostIp() ?? (config.serverIp() || null), name: localHostName(), port };
}

function badRequest(reply: { code(n: number): { send(b: unknown): unknown } }, message: string) {
  return reply.code(400).send({ error: { code: "validation_error", message } });
}

export const mqttDeviceRoutes: FastifyPluginAsync = async (app) => {
  app.post("/api/v1/mqtt-devices/login", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const name = typeof (request.body as { name?: unknown })?.name === "string" ? (request.body as { name: string }).name : "";
    if (!name.trim()) return badRequest(reply, "Name is missing");
    try {
      const login = await makeDeviceLogin(name);
      return { ...login, ...connectTo() };
    } catch (err) {
      return reply.code(500).send({ error: { code: "login_failed", message: err instanceof Error ? err.message : "Could not make the login" } });
    }
  });

  app.delete<{ Params: { username: string } }>("/api/v1/mqtt-devices/login/:username", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    await forgetUnusedLogin(request.params.username);
    return { ok: true };
  });

  app.post("/api/v1/mqtt-devices/listen", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    keepListening();
    return heardMessages();
  });

  app.post("/api/v1/mqtt-devices", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    let input: ReturnType<typeof cleanMqttDeviceInput>;
    try {
      input = cleanMqttDeviceInput(request.body);
    } catch (err) {
      if (err instanceof MqttDeviceInputError) return badRequest(reply, err.message);
      throw err;
    }
    const deviceId = await createMqttDevice(input);
    await afterDeviceMutation([deviceId]);
    await giveHistoryPlaces(deviceId);
    await refreshTelemetrySubscriptions();
    void logActivity({ kind: "device", deviceId, text: `${input.name} added (MQTT device)`, who: request.user?.username ?? null });
    return reply.code(201).send({ device: await getDeviceDetailed(deviceId) });
  });

  app.post<{ Params: { id: string } }>("/api/v1/mqtt-devices/:id/new-password", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const login = await newPasswordForDevice(request.params.id);
    if (!login) return reply.code(404).send({ error: { code: "not_found", message: "This device has no login of its own" } });
    return { ...login, ...connectTo() };
  });
};
