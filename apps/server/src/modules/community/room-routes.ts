/*
 * An event's live room's routes (PRD 118, part C): the room, sending,
 * deleting, the host's and moderators' actions, votes, and the page's
 * heartbeat that says who's in the room. Each write answers with the room
 * as the writer now reads it, and `room.changed` on the event's `event:`
 * topic tells everyone else to read it again. A read-only account reads it
 * masked (privacy.ts) and can't write (middleware/read-only.ts).
 *
 * Reading the room takes the viewer's scope as the real-time check does
 * (`hearingScope`, kept two seconds), as every listener reads it again on
 * each change; writes build it fresh. The heartbeat counts no one while an
 * admin acts as them: it answers with the room and writes nothing.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  eventRoomMessageInputSchema,
  eventRoomModerateInputSchema,
  eventRoomSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { eventRoomView } from "./privacy.js";
import type { EventRoomService } from "./room.js";
import { requestScope } from "./routes.js";
import type { Community } from "./service.js";

const tags = ["Community"];
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const messageParams = eventParams.extend({
  messageId: z.string().min(1).max(100),
});
const roomContent = (description: string) => ({
  description,
  content: json(eventRoomSchema),
});
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "This account can't do that here: read-only, muted, or a space it can't read",
  ),
  404: errorResponse(
    "Not here, not online, or in a space this account can't read",
  ),
};

export function eventRoomRoutes(
  auth: Auth,
  community: Pick<Community, "scopeFor" | "hearingScope">,
  room: EventRoomService,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Per member and server: a lively chat's worth, not a script's.
  const budgets = {
    send: fixedWindow({ limit: 120, windowMs: 10 * 60_000 }),
    act: fixedWindow({ limit: 300, windowMs: 10 * 60_000 }),
    // Every 30 seconds, from a few tabs.
    here: fixedWindow({ limit: 100, windowMs: 10 * 60_000 }),
  };
  const scopeOf = (c: Context<AppEnv>) => requestScope(c, auth, community);
  async function readerOf(c: Context<AppEnv>) {
    const session = await requestSession(c, auth);
    return (
      (session && (await community.hearingScope(session.user.id))) ??
      community.scopeFor(null)
    );
  }
  const view = (c: Context<AppEnv>) => eventRoomView(privacyOf(c));
  function spend(
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    userId: string | undefined,
  ) {
    if (!userId) return;
    const taken = budgets[budget].take(userId);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a few minutes and try again.",
    });
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/community/events/{eventId}/room",
        tags,
        request: { params: eventParams },
        responses: {
          200: roomContent(
            "An online event's live room: the pinned message, the latest 200 chat messages (oldest first), questions by upvotes, who's in the room and who came. It's open to write from 15 minutes before the start until the end. `event:<id>` on the real-time stream says when to read it again.",
          ),
          ...memberErrors,
        },
      }),
      async (c) => {
        const scope = await readerOf(c);
        return c.json(
          view(c)(await room.room(scope, c.req.valid("param").eventId)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/community/events/{eventId}/room/messages",
        tags,
        security: signedIn,
        request: {
          params: eventParams,
          body: { content: json(eventRoomMessageInputSchema), required: true },
        },
        responses: {
          200: roomContent(
            "Sends a chat message (up to 500 characters) or asks a question (up to 300), in plain text, while the room is open. The space's slow mode counts the room's messages.",
          ),
          ...memberErrors,
          409: errorResponse("The room isn't open: not yet, or it's over"),
          429: errorResponse("Slow mode, or too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "send", scope.person?.id);
        return c.json(
          view(c)(
            await room.send(
              scope,
              c.req.valid("param").eventId,
              c.req.valid("json"),
            ),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/community/events/{eventId}/room/messages/{messageId}",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: roomContent(
            "Deletes a message for good: the author's own, or any for the host and moderators.",
          ),
          ...memberErrors,
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "act", scope.person?.id);
        const { eventId, messageId } = c.req.valid("param");
        return c.json(
          view(c)(await room.remove(scope, eventId, messageId)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/community/events/{eventId}/room/messages/{messageId}/moderate",
        tags,
        security: signedIn,
        request: {
          params: messageParams,
          body: {
            content: json(eventRoomModerateInputSchema),
            required: true,
          },
        },
        responses: {
          200: roomContent(
            "The host's, moderators' and admins' actions: pin (one message at a time) or unpin, hide or restore, and mark a question answered or not.",
          ),
          ...memberErrors,
          409: errorResponse(
            "Answering something that isn't a question, or pinning a hidden message",
          ),
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "act", scope.person?.id);
        const { eventId, messageId } = c.req.valid("param");
        return c.json(
          view(c)(
            await room.moderate(scope, eventId, messageId, c.req.valid("json")),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/community/events/{eventId}/room/messages/{messageId}/vote",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: roomContent(
            "Upvotes someone else's question, once, while the room is open.",
          ),
          ...memberErrors,
          409: errorResponse(
            "Not a question, your own, or the room isn't open",
          ),
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "act", scope.person?.id);
        const { eventId, messageId } = c.req.valid("param");
        return c.json(
          view(c)(await room.vote(scope, eventId, messageId, true)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/community/events/{eventId}/room/messages/{messageId}/vote",
        tags,
        security: signedIn,
        request: { params: messageParams },
        responses: {
          200: roomContent("Takes back an upvote."),
          ...memberErrors,
          409: errorResponse("Not a question, or the room isn't open"),
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "act", scope.person?.id);
        const { eventId, messageId } = c.req.valid("param");
        return c.json(
          view(c)(await room.vote(scope, eventId, messageId, false)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/community/events/{eventId}/room/presence",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: roomContent(
            "The room's page is open: sent every 30 seconds while it shows. Someone heard from in the last 75 seconds is in the room, and anyone heard from while it was open came to the event. While an admin acts as a member, it only answers with the room.",
          ),
          ...memberErrors,
          429: errorResponse("Too many at once"),
        },
      }),
      async (c) => {
        const scope = await scopeOf(c);
        spend(c, "here", scope.person?.id);
        const { eventId } = c.req.valid("param");
        // An admin acting as a member doesn't make them come.
        const acting = (await requestSession(c, auth))?.session.impersonatedBy;
        return c.json(
          view(c)(
            await (acting
              ? room.room(scope, eventId)
              : room.here(scope, eventId)),
          ),
          200,
        );
      },
    );
}
