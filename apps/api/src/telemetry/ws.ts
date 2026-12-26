import type { FastifyPluginAsync } from "fastify";
import websocket from "@fastify/websocket";
import { verifyTokenDetailed } from "../auth/tokens.js";
import { isLoginCurrent, signInChanges } from "../auth/token-version.js";
import { requireUser } from "../auth/plugin.js";
import { ACCESS_COOKIE } from "../config.js";
import { getAllLiveStates, subscribeLive } from "../telemetry/state-cache.js";
import { statusEngine } from "../capabilities/status-lights.js";
import { subscribeChanges } from "../live/changes.js";
import { APP_VERSION } from "../version.js";
import { automations } from "../automations/service.js";
import { switchTimers } from "../timers/service.js";

function tokenFromRequest(request: {
  headers: { authorization?: string; cookie?: string };
  query: unknown;
}): string | null {
  const q = request.query as { access_token?: string };
  if (q.access_token) return q.access_token;
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  const cookieHeader = request.headers.cookie ?? "";
  const match = cookieHeader.match(new RegExp(`${ACCESS_COOKIE}=([^;]+)`));
  if (match) return decodeURIComponent(match[1]);
  return null;
}

/** What a line hears first: everything as it is now. */
function firstMessages(changesOnly: boolean): unknown[] {
  if (changesOnly) return [{ type: "hello", channel: "changes", version: APP_VERSION }];
  return [
    { type: "hello", states: [...getAllLiveStates(), ...automations.buttonStates()], statuses: statusEngine.all() },
    switchTimers.shown(),
  ];
}

const onlyChanges = (query: unknown) => (query as { channel?: string }).channel === "changes";

export const wsRoutes: FastifyPluginAsync = async (app) => {
  await app.register(websocket);

  // The same first messages by an ordinary request, for a screen whose line is away.
  app.get("/api/v1/live", async (request, reply) => {
    if (!requireUser(request, reply)) return;
    return { events: firstMessages(onlyChanges(request.query)) };
  });

  app.get("/api/v1/ws", { websocket: true }, (socket, request) => {
    void (async () => {
      const token = tokenFromRequest(request);
      if (!token) {
        socket.send(JSON.stringify({ type: "error", message: "Authentication required" }));
        socket.close();
        return;
      }
      const verified = await verifyTokenDetailed(token);
      if (
        !verified.ok ||
        verified.payload.tokenType !== "access" ||
        !(await isLoginCurrent(verified.payload.userId, verified.payload.tokenVersion))
      ) {
        socket.send(JSON.stringify({ type: "error", message: "Invalid token" }));
        socket.close();
        return;
      }

      const send = (event: unknown) => {
        if (socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify(event));
        }
      };

      // ?channel=changes: only the "something changed" messages (every screen keeps one open).
      const changesOnly = onlyChanges(request.query);
      const stops: Array<() => void> = [];
      // Signed out everywhere else, new password, or account switched off: close this connection.
      // A screen that is still signed in reconnects with its fresh login.
      const userId = verified.payload.userId;
      const loginVersion = verified.payload.tokenVersion;
      const onSignIn = (changed: string) => {
        if (changed !== userId) return;
        void isLoginCurrent(userId, loginVersion).then((ok) => {
          if (!ok) socket.close(4001, "signed out");
        });
      };
      signInChanges.on("changed", onSignIn);
      stops.push(() => signInChanges.off("changed", onSignIn));
      for (const message of firstMessages(changesOnly)) send(message);
      if (changesOnly) {
        stops.push(subscribeChanges(send));
      } else {
        stops.push(subscribeLive(send), statusEngine.subscribe(send), automations.subscribeButtons(send), switchTimers.subscribe(send));
      }

      socket.on("close", () => {
        for (const stop of stops) stop();
      });

      socket.on("message", (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as { type?: string };
          if (msg.type === "ping") {
            socket.send(JSON.stringify({ type: "pong" }));
          }
        } catch {
          /* ignore */
        }
      });
    })();
  });
};
