/**
 * The Radio panel: My stations (shared by everyone who can see dashboards), finding stations in
 * the world list, playing them through Nexternel, the song now playing, logos, and equaliser
 * settings saved under people's own names. Changes reach every open screen by themselves (live
 * "radio" changes).
 */
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { requirePermission } from "../auth/rbac.js";
import { DirectoryError, countryChoices, languageChoices, searchStations, stationByUuid, tagChoices, type RadioStation } from "./directory.js";
import { stationLogo } from "./logo.js";
import {
  PRESETS_MAX,
  PRESET_NAME_MAX,
  STATIONS_MAX,
  addStation,
  countPresets,
  countStations,
  deletePreset,
  listPresets,
  myStation,
  myStations,
  orderStations,
  presetExists,
  readGains,
  removeStation,
  savePreset,
} from "./store.js";
import { StreamError, nowPlaying, sendStation } from "./stream.js";
import { PLAY_ID, SCREEN_NAME_MAX, playingNow, recentlyStopped, startPlay, stopPlay, wasStopped } from "./players.js";
import { screenLabel } from "../auth/second-check.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (reply: FastifyReply, message: string) => reply.code(400).send({ error: { code: "validation_error", message } });
const gone = (reply: FastifyReply) => reply.code(404).send({ error: { code: "not_found", message: "This station is no longer there." } });
const unreachable = (reply: FastifyReply, message: string) => reply.code(502).send({ error: { code: "station_unreachable", message } });

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A station from My stations, or else from the world list. */
async function findStation(uuid: string): Promise<RadioStation | null> {
  return (await myStation(uuid)) ?? (await stationByUuid(uuid));
}

export const radioRoutes: FastifyPluginAsync = async (app) => {
  app.get("/api/v1/radio/stations", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return { stations: await myStations() };
  });

  app.post("/api/v1/radio/stations", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const uuid = text((request.body as { uuid?: unknown } | null)?.uuid, 64);
    if (!UUID.test(uuid)) return refuse(reply, "Choose a station.");
    if ((await countStations()) >= STATIONS_MAX) return refuse(reply, `My stations holds up to ${STATIONS_MAX} stations.`);
    let station: RadioStation | null;
    try {
      station = await stationByUuid(uuid);
    } catch (err) {
      return unreachable(reply, err instanceof DirectoryError ? err.message : "The world list of stations can’t be reached right now.");
    }
    if (!station) return gone(reply);
    await addStation(station, request.user!.username);
    return { ok: true };
  });

  app.delete<{ Params: { uuid: string } }>("/api/v1/radio/stations/:uuid", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!UUID.test(request.params.uuid)) return gone(reply);
    const name = await removeStation(request.params.uuid);
    return name === null ? gone(reply) : { ok: true };
  });

  app.put("/api/v1/radio/stations/order", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const raw = (request.body as { uuids?: unknown } | null)?.uuids;
    if (!Array.isArray(raw) || raw.length > STATIONS_MAX || !raw.every((u) => typeof u === "string" && UUID.test(u))) {
      return refuse(reply, "Give the stations in their new order.");
    }
    await orderStations(raw as string[]);
    return { ok: true };
  });

  app.get<{ Querystring: Record<string, string | undefined> }>("/api/v1/radio/search", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const q = request.query;
    const countryCode = text(q.country, 2).toUpperCase();
    try {
      return await searchStations({
        name: text(q.name, 80) || undefined,
        countryCode: /^[A-Z]{2}$/.test(countryCode) ? countryCode : undefined,
        language: text(q.language, 60) || undefined,
        tag: text(q.tag, 60) || undefined,
        offset: Number.parseInt(q.offset ?? "0", 10) || 0,
      });
    } catch (err) {
      return unreachable(reply, err instanceof DirectoryError ? err.message : "The world list of stations can’t be reached right now.");
    }
  });

  app.get("/api/v1/radio/choices", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    try {
      const [countries, languages, tags] = await Promise.all([countryChoices(), languageChoices(), tagChoices()]);
      return { countries, languages, tags };
    } catch (err) {
      return unreachable(reply, err instanceof DirectoryError ? err.message : "The world list of stations can’t be reached right now.");
    }
  });

  app.get<{ Params: { uuid: string }; Querystring: { play?: string; screen?: string } }>("/api/v1/radio/listen/:uuid", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!UUID.test(request.params.uuid)) return gone(reply);
    const playId = typeof request.query.play === "string" && PLAY_ID.test(request.query.play) ? request.query.play : null;
    if (playId && wasStopped(playId)) {
      return reply.code(409).send({ error: { code: "stopped_elsewhere", message: "Stopped on another screen." } });
    }
    const screen = text(request.query.screen, SCREEN_NAME_MAX) || screenLabel(request.headers["user-agent"]);
    let station: RadioStation | null;
    try {
      station = await findStation(request.params.uuid);
    } catch {
      return unreachable(reply, "Station not answering");
    }
    if (!station) return gone(reply);
    try {
      const st = station;
      await sendStation(reply, st.uuid, st.url, (close) =>
        playId ? startPlay({ id: playId, screen, station: { uuid: st.uuid, name: st.name } }, close) : () => undefined
      );
    } catch (err) {
      return unreachable(reply, err instanceof StreamError ? err.message : "Station not answering");
    }
  });

  /** Where the radio is playing now (every screen). */
  app.get("/api/v1/radio/playing", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return { playing: playingNow(), stopped: recentlyStopped() };
  });

  /** Stops the radio on another screen. */
  app.post<{ Params: { id: string } }>("/api/v1/radio/playing/:id/stop", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!PLAY_ID.test(request.params.id)) return reply.code(404).send({ error: { code: "not_found", message: "This is no longer playing." } });
    stopPlay(request.params.id);
    return { ok: true };
  });

  app.get<{ Params: { uuid: string } }>("/api/v1/radio/now/:uuid", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!UUID.test(request.params.uuid)) return gone(reply);
    return nowPlaying(request.params.uuid);
  });

  app.get<{ Params: { uuid: string } }>("/api/v1/radio/logo/:uuid", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!UUID.test(request.params.uuid)) return gone(reply);
    let station: RadioStation | null = null;
    try {
      station = await findStation(request.params.uuid);
    } catch {
      /* no logo */
    }
    const logo = station ? await stationLogo(station.uuid, station.logo) : null;
    if (!logo) return reply.code(404).send({ error: { code: "not_found", message: "No logo." } });
    return reply
      .header("content-type", logo.type)
      .header("cache-control", "private, max-age=86400")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'")
      .send(logo.body);
  });

  app.get("/api/v1/radio/presets", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    return { presets: await listPresets() };
  });

  app.post("/api/v1/radio/presets", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    const body = request.body as { name?: unknown; gains?: unknown } | null;
    const name = text(body?.name, 200);
    if (!name) return refuse(reply, "Give it a name.");
    if (name.length > PRESET_NAME_MAX) return refuse(reply, `The name can have up to ${PRESET_NAME_MAX} letters.`);
    const gains = readGains(body?.gains);
    if (!gains) return refuse(reply, "The equaliser settings are not complete.");
    if (!(await presetExists(name)) && (await countPresets()) >= PRESETS_MAX) return refuse(reply, `Nexternel keeps up to ${PRESETS_MAX} of your own.`);
    return { id: await savePreset(name, gains) };
  });

  app.delete<{ Params: { id: string } }>("/api/v1/radio/presets/:id", async (request, reply) => {
    if (!requirePermission(request, reply, "viewDashboards")) return;
    if (!UUID.test(request.params.id)) return gone(reply);
    const name = await deletePreset(request.params.id);
    return name === null ? reply.code(404).send({ error: { code: "not_found", message: "This is no longer there." } }) : { ok: true };
  });
};
