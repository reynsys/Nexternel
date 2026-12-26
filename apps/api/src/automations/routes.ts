import {
  AUTOMATION_NAME_MAX,
  AUTOMATION_PARTS,
  AutomationError,
  automationItemGroup,
  controlHasOnOff,
  describeAutomation,
  parseAutomation,
  type AutomationDefinition,
} from "@nexternel/domain";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { cleanControlChange, isControlType, type ControlFeatures } from "../devices/controls.js";
import { canCommand } from "../devices/device-path.js";
import { getPlace, parsePlace, setPlace } from "../system/home.js";
import { listCameras } from "../cameras/service.js";
import { listPeople } from "../phones/service.js";
import { automations } from "./service.js";
import { deleteAutomation, insertAutomation, listAutomations, setAutomationEnabled, updateAutomation } from "./store.js";

/** Every item is there and can do what is asked (the screen offers only that; this is the check that counts). */
function checkItems(d: AutomationDefinition): void {
  const item = (id: string, where: string) => {
    const c = automations.item(id);
    if (!c) throw new AutomationError(`${where}: a device is no longer in Nexternel.`);
    return c;
  };
  const yesNo = (id: string, where: string) => {
    const c = item(id, where);
    const g = automationItemGroup(c.kind);
    if (g === "number" || g === "remote" || (g === "control" && !controlHasOnOff(c.kind))) throw new AutomationError(`${where}: ${c.name} is not on or off.`);
  };
  for (const [part, where] of [[d.when, AUTOMATION_PARTS.when], ...d.onlyIf.map((c) => [c, AUTOMATION_PARTS.onlyIf] as const)] as const) {
    if (!("itemId" in part)) continue;
    if (part.type === "remote") {
      const c = item(part.itemId, where);
      const presses = (c.features as { presses?: unknown } | null)?.presses;
      if (c.kind !== "remote" || !Array.isArray(presses) || !presses.includes(part.press)) throw new AutomationError(`${where}: ${c.name} does not have this button.`);
    } else if (part.type !== "reading") yesNo(part.itemId, where);
    else if (automationItemGroup(item(part.itemId, where).kind) !== "number") throw new AutomationError(`${where}: choose a reading with a number.`);
  }
  // A message's button is checked like an item in Then: it is switched the same way when pressed.
  const told = d.then.flatMap((a) => (a.type !== "notify" ? [a] : a.button ? [a.button] : []));
  for (const a of told) {
    const c = item(a.itemId, AUTOMATION_PARTS.then);
    if (!canCommand(c)) throw new AutomationError(`${AUTOMATION_PARTS.then}: ${c.name} cannot be switched.`);
    if (a.type === "switch") {
      if (c.kind !== "switch") throw new AutomationError(`${AUTOMATION_PARTS.then}: ${c.name} is not a switch.`);
      continue;
    }
    const clean = isControlType(c.kind) ? cleanControlChange(c.kind, (c.features ?? {}) as ControlFeatures, a.change) : null;
    const asked = Object.keys(a.change) as (keyof typeof a.change)[];
    if (!clean || asked.some((k) => clean[k] !== a.change[k])) throw new AutomationError(`${AUTOMATION_PARTS.then}: ${c.name} cannot do that.`);
  }
}

async function read(body: unknown): Promise<{ name: string; definition: AutomationDefinition }> {
  const b = (body ?? {}) as { name?: unknown; definition?: unknown };
  const name = typeof b.name === "string" ? b.name.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new AutomationError("Give the automation a name.");
  if (name.length > AUTOMATION_NAME_MAX) throw new AutomationError(`The name can have up to ${AUTOMATION_NAME_MAX} letters.`);
  const definition = parseAutomation(b.definition);
  await automations.freshItems();
  checkItems(definition);
  await checkMessages(definition);
  return { name, definition };
}

/** The people and cameras a message names are still there. */
async function checkMessages(d: AutomationDefinition): Promise<void> {
  const messages = d.then.filter((a) => a.type === "notify");
  if (!messages.length) return;
  const { people, cameras } = await messageNames();
  for (const m of messages) {
    if (m.to?.some((id) => !people.some((p) => p.id === id))) throw new AutomationError("Message: someone chosen is no longer in Nexternel.");
    if (m.picture && !cameras.some((c) => c.id === m.picture)) throw new AutomationError("Message: the camera chosen is no longer in Nexternel.");
  }
}

/** Names for the words: people a message goes to, cameras whose picture goes with it. */
async function messageNames() {
  const [people, cameras] = await Promise.all([listPeople(), listCameras()]);
  return { people, cameras: cameras.map((c) => ({ id: c.id, name: c.name })) };
}

const refuse = (reply: FastifyReply, err: unknown) => {
  if (!(err instanceof AutomationError)) throw err;
  return reply.code(400).send({ error: { code: "validation_error", message: err.message } });
};
const notFound = (reply: FastifyReply) => reply.code(404).send({ error: { code: "not_found", message: "This automation is no longer there." } });

/** An automation switches devices: making or changing one needs both permissions. */
const mayEdit = (request: FastifyRequest, reply: FastifyReply) => requirePermission(request, reply, "editDevices") && requirePermission(request, reply, "controlRelays");

export const automationRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/automations", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDevices")) return;
    const { list } = await listAutomations();
    const words = automations.words();
    const names = await messageNames();
    return {
      automations: list.map((a) => ({
        id: a.id,
        name: a.name,
        enabled: a.enabled,
        definition: a.definition,
        words: describeAutomation(a.definition, words, names),
        status: automations.status(a.id),
      })),
      place: await getPlace(),
    };
  });

  app.post("/api/v1/automations", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    try {
      const { name, definition } = await read(request.body);
      const id = await insertAutomation(name, definition);
      await automations.reload();
      return { id };
    } catch (err) {
      return refuse(reply, err);
    }
  });

  app.put<{ Params: { id: string } }>("/api/v1/automations/:id", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    try {
      const { name, definition } = await read(request.body);
      if (!(await updateAutomation(request.params.id, name, definition))) return notFound(reply);
      await automations.reload();
      return { ok: true };
    } catch (err) {
      return refuse(reply, err);
    }
  });

  app.put<{ Params: { id: string }; Body: { enabled?: unknown } }>("/api/v1/automations/:id/enabled", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    const enabled = request.body?.enabled === true;
    if (!(await setAutomationEnabled(request.params.id, enabled))) return notFound(reply);
    if (!enabled) await automations.switchedOff(request.params.id);
    await automations.reload();
    return { ok: true };
  });

  /** Deleted while running: what it turned on is turned off first. `force`: delete even when that did not work. */
  app.delete<{ Params: { id: string }; Querystring: { force?: string } }>("/api/v1/automations/:id", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    const { id } = request.params;
    if (request.query.force !== "1") {
      const left = await automations.endForDelete(id);
      if (left) {
        await setAutomationEnabled(id, false);
        await automations.reload();
        return reply.code(409).send({ error: { code: "still_on", message: left } });
      }
    }
    if (!(await deleteAutomation(id))) return notFound(reply);
    await automations.reload();
    return { ok: true };
  });

  /** The Then part of an automation being made, once, now. */
  app.post<{ Body: { then?: unknown } }>("/api/v1/automations/test", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    try {
      const d = parseAutomation({ when: { type: "time", at: "00:00", days: [0] }, then: request.body?.then });
      await automations.freshItems();
      checkItems(d);
      return { results: await automations.tryNow(d.then, request.user!.username) };
    } catch (err) {
      return refuse(reply, err);
    }
  });

  /** Where this Nexternel is, for sunrise and sunset. */
  app.put("/api/v1/automations/place", async (request, reply) => {
    if (!mayEdit(request, reply)) return;
    const place = parsePlace(request.body);
    if (!place) return reply.code(400).send({ error: { code: "validation_error", message: "Choose a place from the list." } });
    await setPlace(place);
    await automations.reload();
    return { place };
  });
};
