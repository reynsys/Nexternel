import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { requireUser } from "../auth/plugin.js";
import { requirePermission } from "../auth/rbac.js";
import { currentRole } from "../auth/token-version.js";
import { automations } from "../automations/service.js";
import {
  buttonToPress,
  getPhoneChoices,
  linkPhone,
  listPeople,
  listPhones,
  messagePicture,
  nextMessages,
  notePressed,
  phoneFromKey,
  removePhone,
  setPhoneChoices,
} from "./service.js";

export const PHONE_KEY_HEADER = "x-nexternel-phone";
/** How long one question from the phone may wait for a message (the phone asks again at once). */
const MAX_WAIT_MS = 55_000;

/** The phone (by its key), or a 401 that tells the app to stop and ask the person to turn messages on again. */
async function phoneOf(request: FastifyRequest, reply: FastifyReply) {
  const phone = await phoneFromKey(request.headers[PHONE_KEY_HEADER]);
  if (!phone) reply.code(401).send({ error: { code: "phone_unknown", message: "Turn on messages again in the app." } });
  return phone;
}

export const phonesRoutes: FastifyPluginAsync = async (app) => {
  // ----- from the signed-in screens -----

  /** This person's phones and what reaches them. */
  app.get("/api/v1/phones", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return { phones: await listPhones(request.user!.id), choices: await getPhoneChoices(request.user!.id) };
  });

  /** The app on this phone turns messages on: a key for its background part. */
  app.post<{ Body: { name?: unknown } }>("/api/v1/phones", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return linkPhone(request.user!.id, request.body?.name);
  });

  app.delete<{ Params: { id: string } }>("/api/v1/phones/:id", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    if (!(await removePhone(request.user!.id, request.params.id))) return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
    return { ok: true };
  });

  app.put<{ Body: { choices?: unknown } }>("/api/v1/phones/choices", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return { choices: await setPhoneChoices(request.user!.id, request.body?.choices) };
  });

  /** Who a message in an automation can go to. */
  app.get("/api/v1/phones/people", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    return { people: await listPeople() };
  });

  // ----- from the phone's background part (its key, not a sign-in) -----

  app.get<{ Querystring: { after?: string; wait?: string } }>("/api/v1/phone/messages", async (request, reply) => {
    const phone = await phoneOf(request, reply);
    if (!phone) return;
    const stop = new AbortController();
    request.raw.on("close", () => stop.abort());
    const wait = Math.min(Math.max(Number(request.query.wait ?? 0) || 0, 0) * 1000, MAX_WAIT_MS);
    reply.header("cache-control", "no-store");
    return nextMessages(phone.userId, request.query.after, wait, stop.signal);
  });

  app.get<{ Params: { id: string } }>("/api/v1/phone/messages/:id/picture", async (request, reply) => {
    const phone = await phoneOf(request, reply);
    if (!phone) return;
    const jpeg = await messagePicture(phone.userId, request.params.id);
    if (!jpeg) return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
    return reply.header("content-type", "image/jpeg").header("cache-control", "private, max-age=604800").send(jpeg);
  });

  /** The button in a message: done by the person, through the same path as a switch on a dashboard. */
  app.post<{ Params: { id: string } }>("/api/v1/phone/messages/:id/press", async (request, reply) => {
    const phone = await phoneOf(request, reply);
    if (!phone) return;
    const role = await currentRole(phone.userId);
    if (!role || !(role.isAdmin || role.permissions.controlRelays)) {
      return reply.code(403).send({ error: { code: "forbidden", message: "You may not switch things in Nexternel." } });
    }
    const button = await buttonToPress(phone.userId, request.params.id);
    if ("refused" in button) return reply.code(409).send({ error: { code: "refused", message: button.refused } });
    try {
      await automations.act(button.action, phone.userName);
    } catch (err) {
      const why = err instanceof Error ? err.message : "Did not work";
      return reply.code(502).send({ error: { code: "not_done", message: `${button.label}: ${why}` } });
    }
    await notePressed(phone.userId, request.params.id, button.label);
    return { ok: true, text: `${button.label}: done` };
  });

  /** The app turns messages off (or the person signs out in it). */
  app.delete("/api/v1/phone", async (request, reply) => {
    const phone = await phoneOf(request, reply);
    if (!phone) return;
    await removePhone(phone.userId, phone.phoneId);
    return { ok: true };
  });
};
