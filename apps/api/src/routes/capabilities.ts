import type { FastifyPluginAsync } from "fastify";
import { requireUser } from "../auth/plugin.js";
import { requirePermission } from "../auth/rbac.js";
import { listCapabilities, getCapabilityById } from "../capabilities/store.js";
import { syncCapabilitiesFromLegacy } from "../capabilities/sync.js";
import { updateCapabilitySettings } from "../capabilities/settings.js";
import {
  parseStatusSettings,
  resetStatusSettings,
  saveStatusSettings,
  statusEngine,
} from "../capabilities/status-lights.js";
import { getLiveState, getAllLiveStates } from "../telemetry/state-cache.js";
import {
  refreshTelemetrySubscriptions,
} from "../telemetry/mqtt.js";
import { devicePath } from "../devices/device-path-store.js";
import { canCommand, ControlRefusedError, NotConfirmedError } from "../devices/device-path.js";
import { automations } from "../automations/service.js";
import { switchTimers, TimerRefusedError } from "../timers/service.js";

export const capabilitiesRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/capabilities", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    const rows = await listCapabilities();
    const live = new Map(getAllLiveStates().map((s) => [s.capabilityId, s]));
    return {
      capabilities: rows.map((c) => {
        const state = live.get(c.id) ?? getLiveState(c.id);
        return {
          id: c.id,
          deviceId: c.device_id,
          deviceName: c.device_name,
          roomId: c.room_id,
          roomName: c.room_name,
          areaId: c.area_id ?? c.room_id,
          systemId: c.system_id,
          groupId: c.group_id,
          serviceId: c.service_id,
          kind: c.kind,
          name: c.name,
          originalName: c.original_name,
          customName: c.custom_name,
          icon: c.icon,
          unit: c.unit,
          difference: c.difference,
          sourceType: c.source_type,
          sourceId: c.source_id,
          hasCommand: canCommand(c),
          features: c.features,
          statusLight: statusEngine.get(c.id),
          state: state
            ? {
                value: state.value,
                quality: state.quality,
                updatedAt: state.updatedAt,
              }
            : null,
        };
      }),
      // Press to Start automations can be picked in a panel too: its title counts them as items.
      automationIds: automations.buttons().map((b) => b.id),
    };
  });

  app.post("/api/v1/capabilities/sync", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const { reconcileAllEsphomeDevicesFromYaml } = await import("../devices/service.js");
    const { pruneInternalRelayRows } = await import("../capabilities/cleanup.js");
    const reconcile = await reconcileAllEsphomeDevicesFromYaml();
    const prunedInternal = await pruneInternalRelayRows();
    const result = await syncCapabilitiesFromLegacy();
    const { repairDashboardCapabilityBindings } = await import(
      "../migrate/repair-dashboard-bindings.js"
    );
    const repaired = await repairDashboardCapabilityBindings();
    await refreshTelemetrySubscriptions();
    return {
      ok: true,
      reconcile,
      prunedInternal,
      ...result,
      dashboardBindingsRemapped: repaired.bindingsRemapped,
    };
  });

  /** A reading's own name and icon (null name = back to the device's name; "auto" icon = by kind). */
  app.patch<{
    Params: { id: string };
    Body: { name?: string | null; icon?: string | null };
  }>("/api/v1/capabilities/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    try {
      const ok = await updateCapabilitySettings(request.params.id, {
        name: request.body?.name,
        icon: request.body?.icon,
      });
      if (!ok) return reply.code(404).send({ error: { code: "not_found", message: "Reading not found" } });
      const cap = await getCapabilityById(request.params.id);
      return {
        capability: cap && {
          id: cap.id,
          name: cap.name,
          originalName: cap.original_name,
          customName: cap.custom_name,
          icon: cap.icon,
        },
      };
    } catch (err) {
      return reply.code(400).send({
        error: { code: "validation_error", message: err instanceof Error ? err.message : "Update failed" },
      });
    }
  });

  /** A reading's status light limits. They apply wherever the reading is shown, and to the bell. */
  app.put<{ Params: { id: string }; Body: unknown }>(
    "/api/v1/capabilities/:id/status-limits",
    async (request, reply) => {
      if (!requirePermission(request, reply, "editDevices")) return;
      if (!(await getCapabilityById(request.params.id))) {
        return reply.code(404).send({ error: { code: "not_found", message: "Reading not found" } });
      }
      try {
        await saveStatusSettings(request.params.id, parseStatusSettings(request.body));
      } catch (err) {
        return reply.code(400).send({
          error: { code: "validation_error", message: err instanceof Error ? err.message : "Could not save the limits" },
        });
      }
      return { statusLight: statusEngine.get(request.params.id) };
    }
  );

  /** Back to the starting limits for this kind of reading. */
  app.delete<{ Params: { id: string } }>("/api/v1/capabilities/:id/status-limits", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    await resetStatusSettings(request.params.id);
    return { statusLight: statusEngine.get(request.params.id) };
  });

  app.post<{
    Params: { id: string };
    Body: { action?: string };
  }>("/api/v1/capabilities/:id/command", async (request, reply) => {
    if (!requirePermission(request, reply, "controlRelays")) return;
    const action = (request.body?.action ?? "").toLowerCase();
    if (action !== "on" && action !== "off" && action !== "toggle") {
      return reply.code(400).send({
        error: {
          code: "bad_request",
          message: "action must be on, off, or toggle",
        },
      });
    }
    // A Press to Start automation is a switch too: on does its Actions, off puts them back.
    if (automations.isButton(request.params.id)) {
      const r = await automations.setButton(request.params.id, action === "toggle" ? "toggle" : action === "on", request.user!.username);
      if (r.ok) return { ok: true, value: r.on };
      return reply.code(504).send({ error: { code: "no_answer", message: r.text } });
    }
    const cap = await getCapabilityById(request.params.id);
    if (!cap) {
      return reply.code(404).send({
        error: { code: "not_found", message: "Item not found" },
      });
    }
    try {
      // Answers once the board reports the new position; who pressed it goes into the Activity log.
      const result = await devicePath.switchItem(request.params.id, action as "on" | "off" | "toggle", request.user!.username);
      return { ok: true, value: result.value };
    } catch (err) {
      return reply.code(err instanceof NotConfirmedError ? 504 : 400).send({
        error: {
          code: err instanceof NotConfirmedError ? "no_answer" : "command_failed",
          message: err instanceof Error ? err.message : "Command failed",
        },
      });
    }
  });

  /** On for a set time, then off by itself: answers once the item is on. A new time replaces the one before. */
  app.put<{ Params: { id: string }; Body: { minutes?: unknown } }>("/api/v1/capabilities/:id/timer", async (request, reply) => {
    if (!requirePermission(request, reply, "controlRelays")) return;
    try {
      await switchTimers.set(request.params.id, request.body?.minutes, request.user!.username);
      return { ok: true };
    } catch (err) {
      const refused = err instanceof TimerRefusedError;
      return reply.code(refused ? 400 : 504).send({
        error: { code: refused ? "bad_request" : "no_answer", message: err instanceof Error ? err.message : "Command failed" },
      });
    }
  });

  /** Stay on: the timer is removed, nothing is switched. */
  app.delete<{ Params: { id: string } }>("/api/v1/capabilities/:id/timer", async (request, reply) => {
    if (!requirePermission(request, reply, "controlRelays")) return;
    switchTimers.cancel(request.params.id, request.user!.username);
    return { ok: true };
  });

  /** Change a device control (temperature, mode, brightness…): answers once the device confirms it. */
  app.post<{ Params: { id: string }; Body: { change?: unknown } }>("/api/v1/capabilities/:id/control", async (request, reply) => {
    if (!requirePermission(request, reply, "controlRelays")) return;
    try {
      return { ok: true, value: await devicePath.setControl(request.params.id, request.body?.change, request.user!.username) };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Command failed";
      if (err instanceof NotConfirmedError) return reply.code(504).send({ error: { code: "no_answer", message } });
      if (err instanceof ControlRefusedError) return reply.code(400).send({ error: { code: "bad_request", message } });
      return reply.code(400).send({ error: { code: "command_failed", message } });
    }
  });
};
