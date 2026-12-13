/**
 * Lists for List panels. Anyone who can see dashboards adds and ticks things; making, renaming and
 * deleting a whole list is done in a panel's Edit menu, so it needs "Edit dashboards".
 * Every change reaches every open screen by itself (live "lists" changes, see live/changes.ts).
 */
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { logActivity } from "../activity/activity.js";
import {
  LIST_ITEMS_MAX,
  LIST_NAME_MAX,
  LIST_TEXT_MAX,
  LISTS_MAX,
  clearDone,
  countItems,
  countLists,
  deleteItem,
  deleteList,
  insertItem,
  insertList,
  listLists,
  listName,
  readList,
  renameList,
  setItemDone,
} from "./store.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Spaces tidied; "" when nothing is left. */
export function tidyText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

const refuse = (reply: FastifyReply, message: string) => reply.code(400).send({ error: { code: "validation_error", message } });
const gone = (reply: FastifyReply) => reply.code(404).send({ error: { code: "not_found", message: "This list is no longer there." } });
const itemGone = (reply: FastifyReply) => reply.code(404).send({ error: { code: "not_found", message: "This is no longer on the list." } });

function readName(body: unknown): string | { error: string } {
  const name = tidyText((body as { name?: unknown } | null)?.name);
  if (!name) return { error: "Give the list a name." };
  if (name.length > LIST_NAME_MAX) return { error: `The name can have up to ${LIST_NAME_MAX} letters.` };
  return name;
}

const quoted = (text: string) => `“${text.length > 60 ? `${text.slice(0, 59)}…` : text}”`;

export const listRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/lists", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return { lists: await listLists() };
  });

  app.get<{ Params: { id: string } }>("/api/v1/lists/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const list = UUID.test(request.params.id) ? await readList(request.params.id) : null;
    return list ? { list } : gone(reply);
  });

  app.post("/api/v1/lists", async (request, reply) => {
    if (!requirePermission(request, reply, "editDashboards")) return;
    const name = readName(request.body);
    if (typeof name !== "string") return refuse(reply, name.error);
    if ((await countLists()) >= LISTS_MAX) return refuse(reply, `Nexternel keeps up to ${LISTS_MAX} lists.`);
    const id = await insertList(name);
    await logActivity({ kind: "list", text: `List ${quoted(name)} made`, who: request.user!.username });
    return { id };
  });

  app.put<{ Params: { id: string } }>("/api/v1/lists/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "editDashboards")) return;
    if (!UUID.test(request.params.id)) return gone(reply);
    const name = readName(request.body);
    if (typeof name !== "string") return refuse(reply, name.error);
    const old = await renameList(request.params.id, name);
    if (old === null) return gone(reply);
    if (old !== name) await logActivity({ kind: "list", text: `List ${quoted(old)} renamed ${quoted(name)}`, who: request.user!.username });
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>("/api/v1/lists/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "editDashboards")) return;
    if (!UUID.test(request.params.id)) return gone(reply);
    const name = await deleteList(request.params.id);
    if (name === null) return gone(reply);
    await logActivity({ kind: "list", text: `List ${quoted(name)} deleted`, who: request.user!.username });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/v1/lists/:id/items", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const { id } = request.params;
    const list = UUID.test(id) ? await listName(id) : null;
    if (list === null) return gone(reply);
    const text = tidyText((request.body as { text?: unknown } | null)?.text);
    if (!text) return refuse(reply, "Type what to add.");
    if (text.length > LIST_TEXT_MAX) return refuse(reply, `Up to ${LIST_TEXT_MAX} letters.`);
    if ((await countItems(id)) >= LIST_ITEMS_MAX) return refuse(reply, `A list holds up to ${LIST_ITEMS_MAX} things. Clear the done ones first.`);
    const itemId = await insertItem(id, text, request.user!.username);
    await logActivity({ kind: "list", text: `${list} · ${quoted(text)} added`, who: request.user!.username });
    return { id: itemId };
  });

  app.put<{ Params: { id: string; itemId: string } }>("/api/v1/lists/:id/items/:itemId", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const { id, itemId } = request.params;
    if (!UUID.test(id) || !UUID.test(itemId)) return itemGone(reply);
    const done = (request.body as { done?: unknown } | null)?.done;
    if (typeof done !== "boolean") return refuse(reply, "Say whether it is done.");
    const r = await setItemDone(id, itemId, done);
    if (!r) return itemGone(reply);
    if (r.changed) {
      const list = (await listName(id)) ?? "List";
      await logActivity({ kind: "list", text: `${list} · ${quoted(r.text)} ${done ? "done" : "not done"}`, who: request.user!.username });
    }
    return { ok: true };
  });

  app.delete<{ Params: { id: string; itemId: string } }>("/api/v1/lists/:id/items/:itemId", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const { id, itemId } = request.params;
    if (!UUID.test(id) || !UUID.test(itemId)) return itemGone(reply);
    const text = await deleteItem(id, itemId);
    if (text === null) return itemGone(reply);
    const list = (await listName(id)) ?? "List";
    await logActivity({ kind: "list", text: `${list} · ${quoted(text)} removed`, who: request.user!.username });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/v1/lists/:id/clear-done", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const { id } = request.params;
    const list = UUID.test(id) ? await listName(id) : null;
    if (list === null) return gone(reply);
    const n = await clearDone(id);
    if (n) await logActivity({ kind: "list", text: `${list} · ${n === 1 ? "1 done thing" : `${n} done things`} cleared`, who: request.user!.username });
    return { cleared: n };
  });
};
