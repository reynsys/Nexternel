import type { FastifyPluginAsync } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { boardUpdateHistory, closeFailure, listBoardStatus, openFailures, startBoardUpdates, updateLog, updateRun } from "./board-updates.js";
import { linkDeviceYamlFile } from "../esphome/builder/firmware.js";
import { prepareRun } from "../esphome/shared-settings.js";
// Each kind of board takes part in board updates when its module is loaded.
import "../esphome/board-updates.js";
import "../zherodius/board-updates.js";

export const boardUpdateRoutes: FastifyPluginAsync = async (app) => {
  /** Every board (ESPHome and Zherodius): does it need an update, can it be reached; and the update in progress. */
  app.get("/api/v1/boards", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    const boards = await listBoardStatus();
    const runs = new Map(boards.map((b) => [b.deviceId, b.deployedVersion]));
    return { boards, run: updateRun(), preparing: prepareRun(), failed: await openFailures(runs) };
  });

  app.get("/api/v1/boards/updates", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    return { run: updateRun() };
  });

  /** One kept update record: the outcome and everything that happened. */
  app.get<{ Params: { id: string } }>("/api/v1/boards/updates/log/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    const entry = await updateLog(request.params.id);
    if (!entry) return reply.code(404).send({ error: { code: "not_found", message: "This update record is no longer kept." } });
    return { entry };
  });

  /** Close a failed update on the Devices page (for everyone); the record stays in the board's history. */
  app.post<{ Params: { id: string } }>("/api/v1/boards/updates/log/:id/close", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    await closeFailure(request.params.id);
    return { ok: true };
  });

  /** A board's kept updates, newest first. */
  app.get<{ Params: { deviceId: string } }>("/api/v1/boards/:deviceId/updates", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    if (!/^[0-9a-f-]{36}$/i.test(request.params.deviceId)) return { updates: [] };
    const runs = (await listBoardStatus()).find((b) => b.deviceId === request.params.deviceId)?.deployedVersion ?? null;
    return { updates: await boardUpdateHistory(request.params.deviceId, runs) };
  });

  /** Update these boards over Wi-Fi, one after another, in the background. */
  app.post<{ Body: { deviceIds?: string[] } }>("/api/v1/boards/updates", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const wanted = new Set((request.body?.deviceIds ?? []).filter((id) => typeof id === "string"));
    const boards = (await listBoardStatus()).filter((b) => wanted.has(b.deviceId));
    if (!boards.length) return reply.code(400).send({ error: { code: "bad_request", message: "Choose at least one board." } });
    try {
      return { run: startBoardUpdates(boards, request.user!.username) };
    } catch (err) {
      return reply.code(409).send({ error: { code: "busy", message: err instanceof Error ? err.message : "Busy" } });
    }
  });

  /** Link a board to its settings file (only a file with the board's own message address). */
  app.post<{ Body: { deviceId?: string; file?: string } }>("/api/v1/esphome/link", async (request, reply) => {
    if (!requirePermission(request, reply, "editDevices")) return;
    const { deviceId, file } = request.body ?? {};
    if (!deviceId || !file) return reply.code(400).send({ error: { code: "bad_request", message: "Choose a board and a file." } });
    try {
      await linkDeviceYamlFile(deviceId, file);
      return { ok: true };
    } catch (err) {
      return reply.code(400).send({ error: { code: "not_linked", message: err instanceof Error ? err.message : "Could not link" } });
    }
  });
};
