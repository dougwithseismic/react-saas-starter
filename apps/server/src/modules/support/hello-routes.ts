/*
 * Support from Admin → Live's routes (PRD 141, part B); see hello.ts:
 *
 * - `POST /api/admin/live/hello`: Say hi to a visitor listed in Live.
 * - `POST /api/admin/support/here`: an admin's open admin says so, for the
 *   bubble's "We're here".
 * - `POST /api/support/hello`: the bubble takes the hello waiting for it.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  liveChatLimits,
  liveHelloSchema,
  liveHelloStateSchema,
  supportHelloAnswerSchema,
  supportVisitorCookie,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import type { Context } from "hono";
import { deleteCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import { liveVisitorOf } from "../analytics/live.js";
import type { Auth } from "../auth/auth.js";
import { visitorId } from "../experiments/visitor.js";
import { bubbleOn, type Hellos, type TeamPresence } from "./hello.js";
import { keepVisitor, whoOf } from "./routes.js";
import { type Support, supportSettingsOf } from "./service.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];

export function supportHelloRoutes(
  auth: Auth,
  db: Database,
  {
    support,
    hellos,
    team,
    cookies,
  }: {
    support: Pick<Support, "claim" | "hello" | "me">;
    hellos: Hellos;
    team: TeamPresence;
    cookies: { secret: string; secure: boolean };
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // supportRoutes, mounted before these, guards `/admin/support/*` and
  // keeps `/support/*` and `/admin/support/*` out of caches.
  app.use("/admin/live/hello", requireAdmin(auth));
  app.use("/admin/live/hello", async (c, next) => {
    await next();
    c.header("Cache-Control", "private, no-store");
  });

  const budgets = {
    hello: fixedWindow({
      limit: liveChatLimits.hellosPerMinute,
      windowMs: 60_000,
    }),
    take: fixedWindow({ limit: 10, windowMs: 60_000 }),
  };
  function spend(
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    key: string,
  ) {
    const taken = budgets[budget].take(key);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a little and try again.",
    });
  }

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/live/hello",
        tags: adminTags,
        security: signedIn,
        request: { body: { required: true, content: json(liveHelloSchema) } },
        responses: {
          202: {
            description:
              "Said: the hello waits (30 minutes, in this server's memory) for the visitor's tab, whose next beat says so; their bubble takes it on a page where it shows, and only then is the conversation made, assigned to whoever said hi. Never emailed. Admins only; audited as `support.hello_said` with the page, never the words.",
            content: json(liveHelloStateSchema),
          },
          404: errorResponse("They've left the site"),
          409: errorResponse(
            "The chat bubble isn't on their page, or a hello to them isn't in their chat yet",
          ),
          429: errorResponse("Too many hellos at once"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        if (!session) throw new HTTPException(401, { message: "Sign in" });
        const input = c.req.valid("json");
        spend(c, "hello", session.user.id);
        const [found, placement] = await Promise.all([
          liveVisitorOf(db, input.visitor),
          supportSettingsOf(db),
        ]);
        if (!found)
          throw new HTTPException(404, {
            message: "They've left the site.",
          });
        const surface = bubbleOn(placement, found);
        if (!surface)
          throw new HTTPException(409, {
            message: "The chat bubble isn't on their page.",
          });
        // One at a time: waiting for their tab, or going in now.
        if (hellos.pending(found.visitorId, found.userId))
          throw new HTTPException(409, {
            message: "You've said hi already: it's waiting for their tab.",
          });
        hellos.say({
          key: found.userId
            ? `user:${found.userId}`
            : `visitor:${found.visitorId}`,
          rowId: input.visitor,
          body: input.body,
          adminId: session.user.id,
          path: found.path,
          surface,
        });
        c.set("auditDetails", { path: found.path, surface });
        return c.json(
          {
            can: true,
            said: "waiting" as const,
            conversationId: null,
            openChat: null,
          },
          202,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/support/here",
        tags: adminTags,
        security: signedIn,
        responses: {
          204: {
            description:
              "An admin's open admin says so, once a minute while it's in view: for two minutes the chat bubble says \"We're here\" instead of the office hours. Kept in this server's memory; an admin acting as someone else isn't counted. Not audited, and no passkey step-up.",
          },
        },
      }),
      async (c) => {
        const session = c.get("session");
        if (session?.user.role === "admin" && !session.session.impersonatedBy)
          team.seen(session.user.id);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/support/hello",
        tags,
        responses: {
          200: {
            description:
              "The bubble takes the hello the team said to this browser from Admin → Live (`hello`), known by its analytics cookie or its account: into their open conversation, else a new one, never answering a question waiting on the team there and never emailed. A visitor's first gets their support cookie; someone signed in on a browser that chatted as a visitor has those chats handed to their account first, as `GET /api/support/me` does. Then the bubble's state, as that gives it.",
            content: json(supportHelloAnswerSchema),
          },
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const who = await whoOf(c, auth, cookies);
        // Signed in on a browser that chatted as a visitor: theirs first,
        // so the hello finds the open one there.
        if (await support.claim(who)) {
          deleteCookie(c, supportVisitorCookie, { path: "/" });
          who.visitorId = null;
        }
        const ip = c.req.header(CLIENT_IP_HEADER) ?? "unknown";
        spend(c, "take", who.userId ?? who.visitorId ?? ip);
        const browser = c.get("untracked")
          ? null
          : visitorId(c.req.header("cookie"));
        const hello = hellos.take(browser, who.userId);
        if (!hello)
          return c.json({ hello: false, me: await support.me(who) }, 200);
        let delivered: Awaited<ReturnType<Support["hello"]>>;
        try {
          delivered = await support.hello(who, hello);
        } catch (error) {
          // Back to waiting: the next beat tries again.
          hellos.opened(hello, null);
          throw error;
        }
        if (!delivered) {
          hellos.drop(hello);
          return c.json({ hello: false, me: await support.me(who) }, 200);
        }
        hellos.opened(hello, delivered.conversationId);
        if (!who.userId && who.visitorId !== delivered.contactId) {
          await keepVisitor(c, delivered.contactId, cookies);
          who.visitorId = delivered.contactId;
        }
        return c.json({ hello: true, me: await support.me(who) }, 200);
      },
    );
}
