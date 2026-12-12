import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  isReadOnly,
  notificationListQuerySchema,
  notificationListSchema,
  notificationMarkReadResultSchema,
  notificationPreferencesResponseSchema,
  notificationPreferencesUpdateSchema,
  notificationUnreadCountSchema,
  realtimeHeartbeatMs,
  realtimeTopic,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import {
  type Realtime,
  type RealtimeEvent,
  realtimeLimits,
} from "../realtime/hub.js";
import type { Notifications } from "./service.js";

const idParams = z.object({ id: z.string().min(1).max(200) });
const tags = ["Notifications"];
const notificationEvents = new Set([
  "ready",
  "reset",
  "notification.created",
  "notification.read",
]);

function lastEventIdOf(value: string | undefined) {
  if (!value || !/^\d{1,15}$/.test(value)) return null;
  return Number(value);
}

const reconnectMs = () => 1_000 + Math.floor(Math.random() * 9_000);

export function notificationRoutes(
  auth: Auth,
  notifications: Notifications,
  realtime: Realtime,
  { heartbeatMs = realtimeHeartbeatMs }: { heartbeatMs?: number } = {},
) {
  const routes = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  routes.use("/notifications", authenticated(auth));
  routes.use("/notifications/*", authenticated(auth));

  const arriving = new Map<string, number>();

  // Live SSE stream scoped strictly to the signed-in user's own `user:<id>`
  // topic on the shared realtime hub (PRD 168, Part A).
  routes.get("/notifications/stream", async (c) => {
    const session = c.get("session");
    const role = session.user.role ?? "user";
    const person = {
      id: session.user.id,
      role,
      readOnly: isReadOnly(role),
    };
    const tabs = realtime.streamsOf(person.id) + (arriving.get(person.id) ?? 0);
    if (tabs >= realtimeLimits.perPerson) {
      throw new HTTPException(429, {
        message: "Too many tabs are listening. Close one and try again.",
      });
    }
    arriving.set(person.id, (arriving.get(person.id) ?? 0) + 1);
    let arrived = false;
    const arrive = () => {
      if (arrived) return;
      arrived = true;
      const left = (arriving.get(person.id) ?? 1) - 1;
      if (left > 0) arriving.set(person.id, left);
      else arriving.delete(person.id);
    };
    const topic = realtimeTopic.user(person.id);
    const lastEventId = lastEventIdOf(
      c.req.header("last-event-id") ?? c.req.query("lastEventId"),
    );
    const headers = c.req.raw.headers;
    const response = streamSSE(c, async (stream) => {
      let done: () => void = () => {};
      const finished = new Promise<void>((resolve) => {
        done = resolve;
      });
      let queue = Promise.resolve();
      let waiting = 0;
      const write = (event: RealtimeEvent) => {
        if (!notificationEvents.has(event.type)) return;
        if (waiting >= realtimeLimits.backlog) return done();
        waiting++;
        queue = queue
          .then(() =>
            stream.writeSSE({
              event: event.type,
              data: JSON.stringify({ topic: event.topic, data: event.data }),
              ...(event.id !== undefined ? { id: String(event.id) } : {}),
              ...(event.type === "ready" ? { retry: reconnectMs() } : {}),
            }),
          )
          .catch(() => done())
          .finally(() => {
            waiting--;
          });
      };
      stream.onAbort(done);
      const handle = await realtime
        .open({
          person,
          topics: [topic],
          lastEventId,
          write,
          end: done,
        })
        .finally(arrive);
      const beat = setInterval(() => {
        queue = queue
          .then(() => stream.write(": ping\n\n"))
          .then(
            () => {},
            () => done(),
          );
        void (async () => {
          const still = await auth.api.getSession({ headers });
          if (!still || still.user.id !== person.id) return done();
        })().catch(() => done());
      }, heartbeatMs);
      try {
        await finished;
      } finally {
        clearInterval(beat);
        handle.close();
      }
    });
    for (const [name, value] of [
      ["Cache-Control", "no-cache, no-transform"],
      ["X-Accel-Buffering", "no"],
    ] as const) {
      c.header(name, value);
      response.headers.set(name, value);
    }
    return response;
  });

  return routes
    .openapi(
      createRoute({
        method: "get",
        path: "/notifications",
        tags,
        security: signedIn,
        summary: "List in-app notifications",
        request: { query: notificationListQuerySchema },
        responses: {
          200: {
            description: "Notifications newest first and total unread count",
            content: json(notificationListSchema),
          },
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        return c.json(
          await notifications.list(c.get("session").user.id, query),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/notifications/unread-count",
        tags,
        security: signedIn,
        summary: "Unread notification count",
        responses: {
          200: {
            description: "Number of unread notifications",
            content: json(notificationUnreadCountSchema),
          },
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) =>
        c.json(await notifications.unreadCount(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/notifications/read-all",
        tags,
        security: signedIn,
        summary: "Mark all notifications as read",
        responses: {
          200: {
            description: "All notifications marked as read",
            content: json(notificationUnreadCountSchema),
          },
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) =>
        c.json(await notifications.markAllRead(c.get("session").user.id), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/notifications/{id}/read",
        tags,
        security: signedIn,
        summary: "Mark one notification as read",
        request: { params: idParams },
        responses: {
          200: {
            description: "Notification marked as read",
            content: json(notificationMarkReadResultSchema),
          },
          401: errorResponse("Authentication required"),
          404: errorResponse("Notification not found"),
        },
      }),
      async (c) =>
        c.json(
          await notifications.markRead(
            c.get("session").user.id,
            c.req.valid("param").id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/notifications/preferences",
        tags,
        security: signedIn,
        summary: "Get notification delivery preferences",
        responses: {
          200: {
            description: "Per-category in-app and email notification settings",
            content: json(notificationPreferencesResponseSchema),
          },
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) =>
        c.json(
          await notifications.getPreferences(c.get("session").user.id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/notifications/preferences",
        tags,
        security: signedIn,
        summary: "Update notification delivery preferences",
        request: {
          body: {
            required: true,
            content: json(notificationPreferencesUpdateSchema),
          },
        },
        responses: {
          200: {
            description: "Updated per-category notification settings",
            content: json(notificationPreferencesResponseSchema),
          },
          400: errorResponse("Invalid preferences"),
          401: errorResponse("Authentication required"),
        },
      }),
      async (c) =>
        c.json(
          await notifications.updatePreferences(
            c.get("session").user.id,
            c.req.valid("json").preferences,
          ),
          200,
        ),
    );
}
