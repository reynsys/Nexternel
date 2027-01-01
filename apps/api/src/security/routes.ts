/**
 * Security (Arm / Disarm).
 *   GET   /api/v1/security            what a Security panel shows
 *   POST  /api/v1/security/arm        { mode, without?, code? } → { problems } (empty: armed)
 *   POST  /api/v1/security/disarm · /api/v1/security/siren-off   { code? }
 *   GET, PUT  /api/v1/security/settings
 *   PUT, DELETE /api/v1/security/codes/:userId
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { hasPermission, requirePermission } from "../auth/rbac.js";
import type { PermissionKey } from "../auth/permissions.js";
import { security, SecurityRefusedError } from "./service.js";

/** What they hold, for "Rey, phone". */
export function deviceWord(userAgent: string | undefined): "phone" | "tablet" | "computer" {
  const ua = userAgent ?? "";
  if (/iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return "tablet";
  return /Mobile|iPhone|Android/.test(ua) ? "phone" : "computer";
}

export async function securityRoutes(app: FastifyInstance) {
  type Work = (r: { request: FastifyRequest; userId: string; device: string; body: Record<string, unknown> }) => Promise<unknown>;
  const route = (needs: PermissionKey[], work: Work) => async (request: FastifyRequest, reply: FastifyReply) => {
    for (const key of needs) if (!requirePermission(request, reply, key)) return;
    try {
      return await work({ request, userId: request.user!.id, device: deviceWord(request.headers["user-agent"]), body: (request.body ?? {}) as Record<string, unknown> });
    } catch (err) {
      if (err instanceof SecurityRefusedError) return reply.code(400).send({ error: { code: err.code, message: err.message } });
      throw err;
    }
  };
  const use: PermissionKey[] = ["controlRelays"];
  const edit: PermissionKey[] = ["editDevices", "controlRelays"];

  app.get("/api/v1/security", route(["viewDashboards"], ({ userId }) => security.now(userId)));
  app.post("/api/v1/security/arm", route(use, async ({ userId, device, body }) => ({ problems: await security.arm(userId, device, body) })));
  app.post("/api/v1/security/disarm", route(use, async ({ userId, device, body }) => (await security.disarm(userId, device, body.code), { ok: true })));
  app.post("/api/v1/security/siren-off", route(use, async ({ userId, device, body }) => (await security.sirenOff(userId, device, body.code), { ok: true })));

  app.get("/api/v1/security/settings", route(["viewSystem"], ({ userId }) => security.settings(userId)));
  app.put("/api/v1/security/settings", route(edit, async ({ userId, body }) => (await security.change(userId, body), { ok: true })));

  /** Everyone their own code; who manages users, everyone's. */
  const code = (value: (body: Record<string, unknown>) => unknown): Work => async ({ request, userId, body }) => {
    const forId = (request.params as { userId: string }).userId;
    if (forId !== userId && !hasPermission(request.user!, "manageUsers")) throw new SecurityRefusedError("Only an administrator can change someone else's code");
    await security.setCode(userId, forId, value(body));
    return { ok: true };
  };
  app.put("/api/v1/security/codes/:userId", route(use, code((b) => b.code ?? "")));
  app.delete("/api/v1/security/codes/:userId", route(use, code(() => null)));
}
