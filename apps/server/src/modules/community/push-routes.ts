/*
 * Web push's routes (PRD 102, part D): whether push is set up and its key,
 * and turning notifications on or off in a browser. Only a signed-in
 * member can, never a banned one; a read-only account can't write at all
 * (middleware/read-only.ts). See push.ts for what's sent.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  communityPushKeySchema,
  communityPushOffText,
  communityPushRemoveSchema,
  communityPushSubscriptionSchema,
  okSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import type { Auth } from "../auth/auth.js";
import type { CommunityPush } from "./push.js";
import { requestScope } from "./routes.js";
import { bannedText, type Community } from "./service.js";

const tags = ["Community"];

export function communityPushRoutes(
  auth: Auth,
  community: Pick<Community, "scopeFor">,
  push: Pick<CommunityPush, "key" | "subscribe" | "unsubscribe">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });

  async function signedInScope(c: Context<AppEnv>) {
    const scope = await requestScope(c, auth, community);
    if (!scope.person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return { ...scope, person: scope.person };
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/community/push",
        tags,
        responses: {
          200: {
            description:
              "Whether this site sends notifications to devices (web push), and the public key a browser subscribes with. Off until the server has its VAPID keys.",
            content: json(communityPushKeySchema),
          },
        },
      }),
      (c) => c.json(push.key(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/community/push/subscriptions",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(communityPushSubscriptionSchema),
          },
        },
        responses: {
          200: {
            description:
              "Turns notifications on in this browser for this member: their bell's new notifications are pushed to it.",
            content: json(okSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Banned from the community"),
          409: errorResponse("Web push isn't set up on this site"),
        },
      }),
      async (c) => {
        const { person, banned } = await signedInScope(c);
        if (banned) throw new HTTPException(403, { message: bannedText });
        const done = await push.subscribe(person.id, c.req.valid("json"));
        if (!done.ok)
          throw new HTTPException(409, { message: communityPushOffText });
        return c.json({ ok: true as const }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/community/push/subscriptions",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(communityPushRemoveSchema) },
        },
        responses: {
          200: {
            description:
              "Turns notifications off in this browser (this member's own subscription only).",
            content: json(okSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => {
        const { person } = await signedInScope(c);
        await push.unsubscribe(person.id, c.req.valid("json").endpoint);
        return c.json({ ok: true as const }, 200);
      },
    );
}
