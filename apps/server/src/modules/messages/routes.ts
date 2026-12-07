/*
 * Direct messages' routes (PRD 118, part A), under /api/community/messages.
 * Only members of the community; a read-only account reads counts and
 * can't write (middleware/read-only.ts). See service.ts for the rules.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  directBlockInputSchema,
  directConversationSchema,
  directInboxSchema,
  directMessageLimits,
  directMessageReportItemSchema,
  directMessageSchema,
  directRecipientsQuerySchema,
  directRecipientsSchema,
  directReportInputSchema,
  directReportSchema,
  directResolveInputSchema,
  directSendInputSchema,
  directSettingsInputSchema,
  directSettingsSchema,
  directStartInputSchema,
  directStartSchema,
  okSchema,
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
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { requestScope } from "../community/routes.js";
import type { Community } from "../community/service.js";
import type { Messages } from "./service.js";

const tags = ["Messages"];
const errors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Not in the community, banned, read-only, or not taking messages from this account",
  ),
  404: errorResponse("Not here, or not this account's"),
};
const conversationParams = z.object({ conversationId: z.uuid() });
const messageParams = conversationParams.extend({ messageId: z.uuid() });
const userParams = z.object({ userId: z.string().min(1).max(100) });
const reportParams = z.object({ reportId: z.uuid() });
const pageQuery = z.object({ before: z.uuid().optional() });
const ok = { ok: true as const };

export function messageRoutes(
  auth: Auth,
  community: Pick<Community, "scopeFor">,
  messages: Messages,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Each member's own: nothing keeps it.
  for (const path of ["/community/messages", "/community/messages/*"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });

  // Per server, in memory: enough to talk, not to spam.
  const budgets = {
    send: fixedWindow({
      limit: directMessageLimits.perMinute,
      windowMs: 60_000,
    }),
    // Per conversation, which is one sender and one recipient.
    toPerson: fixedWindow({
      limit: directMessageLimits.perPersonPerHour,
      windowMs: 60 * 60_000,
    }),
    start: fixedWindow({
      limit: directMessageLimits.startsPerDay,
      windowMs: 24 * 60 * 60_000,
    }),
    report: fixedWindow({ limit: 20, windowMs: 10 * 60_000 }),
    change: fixedWindow({ limit: 120, windowMs: 60_000 }),
    // The new-message picker, a search on each pause in typing.
    search: fixedWindow({
      limit: directMessageLimits.searchesPerMinute,
      windowMs: 60_000,
    }),
  };
  function spend(
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    userId: string,
  ) {
    const taken = budgets[budget].take(userId);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a little and try again.",
    });
  }
  async function member(c: Context<AppEnv>) {
    const scope = await requestScope(c, auth, community);
    if (!scope.person)
      throw new HTTPException(401, { message: "Sign in to continue" });
    return { scope, person: scope.person };
  }

  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/community/messages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "This member's conversations, latest first, with how many messages in each they haven't read.",
              content: json(directInboxSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(await messages.inbox(scope, privacyOf(c)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(directStartInputSchema) },
          },
          responses: {
            200: {
              description:
                "The conversation with this member: the one already there, or a new one if they take messages from this member.",
              content: json(directStartSchema),
            },
            400: errorResponse("That's this member"),
            ...errors,
            429: errorResponse("Too many new conversations today"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          const { userId } = c.req.valid("json");
          return c.json(
            await messages.start(scope, userId, privacyOf(c), () =>
              spend(c, "start", person.id),
            ),
            200,
          );
        },
      )
      // Before `{conversationId}`, which these addresses would match.
      .openapi(
        createRoute({
          method: "get",
          path: "/community/messages/people",
          tags,
          security: signedIn,
          request: { query: directRecipientsQuerySchema },
          responses: {
            200: {
              description: `The new-message picker: up to ${directMessageLimits.searchResults} members whose name matches (${directMessageLimits.searchMin} letters at least) and whom this member may message now, by their name and photo, never an email. Hidden profiles, banned and read-only accounts, people not let in yet, people this member blocked and people not taking messages from them are left out. Empty, with why, when this member can't write to anyone.`,
              content: json(directRecipientsSchema),
            },
            ...errors,
            429: errorResponse("Too many searches in a minute"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "search", person.id);
          return c.json(
            await messages.recipients(
              scope,
              c.req.valid("query").q,
              privacyOf(c),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/messages/settings",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Who can message this member, and whom they blocked.",
              content: json(directSettingsSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(await messages.settings(scope, privacyOf(c)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/messages/settings",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(directSettingsInputSchema) },
          },
          responses: {
            200: {
              description:
                "Saves who can message this member: everyone in the community, people they've messaged, or nobody.",
              content: json(okSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          await messages.saveSettings(scope, c.req.valid("json").whoCanMessage);
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages/blocks",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(directBlockInputSchema) },
          },
          responses: {
            200: {
              description:
                "Blocks a member: nothing they send reaches this member from now on, and nothing tells them.",
              content: json(okSchema),
            },
            400: errorResponse("That's this member"),
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          await messages.block(scope, c.req.valid("json").userId);
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/messages/blocks/{userId}",
          tags,
          security: signedIn,
          request: { params: userParams },
          responses: {
            200: { description: "Unblocks a member.", content: json(okSchema) },
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          await messages.unblock(scope, c.req.valid("param").userId);
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/messages/reports",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Reported messages waiting, each with the messages around it as they were when reported. Admins and moderators of every space only.",
              content: json(z.array(directMessageReportItemSchema)),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(await messages.reports(scope, privacyOf(c)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages/reports/{reportId}",
          tags,
          security: signedIn,
          request: {
            params: reportParams,
            body: { required: true, content: json(directResolveInputSchema) },
          },
          responses: {
            200: {
              description:
                "Leaves the message (the report is dismissed) or takes it down (every report on it is resolved).",
              content: json(okSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          await messages.resolve(
            scope,
            c.req.valid("param").reportId,
            c.req.valid("json").action,
          );
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/messages/{conversationId}",
          tags,
          security: signedIn,
          request: { params: conversationParams, query: pageQuery },
          responses: {
            200: {
              description:
                "A page of a conversation, oldest first (the latest, or the one before `before`), and whether this member can write in it.",
              content: json(directConversationSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope } = await member(c);
          return c.json(
            await messages.conversation(
              scope,
              c.req.valid("param").conversationId,
              c.req.valid("query"),
              privacyOf(c),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages/{conversationId}",
          tags,
          security: signedIn,
          request: {
            params: conversationParams,
            body: { required: true, content: json(directSendInputSchema) },
          },
          responses: {
            200: {
              description: "Sends a message in the conversation.",
              content: json(directMessageSchema),
            },
            ...errors,
            429: errorResponse(
              "Too many messages in a minute, or to this person in an hour",
            ),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          const { conversationId } = c.req.valid("param");
          spend(c, "send", person.id);
          spend(c, "toPerson", `${person.id}:${conversationId}`);
          return c.json(
            await messages.send(
              scope,
              conversationId,
              c.req.valid("json").body,
              privacyOf(c),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages/{conversationId}/read",
          tags,
          security: signedIn,
          request: { params: conversationParams },
          responses: {
            200: {
              description: "This member has read the conversation up to now.",
              content: json(okSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          await messages.read(scope, c.req.valid("param").conversationId);
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/community/messages/{conversationId}/messages/{messageId}",
          tags,
          security: signedIn,
          request: { params: messageParams },
          responses: {
            200: {
              description:
                "Takes down one of this member's own messages: its text goes, for both of them.",
              content: json(okSchema),
            },
            ...errors,
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "change", person.id);
          const { conversationId, messageId } = c.req.valid("param");
          await messages.remove(scope, conversationId, messageId);
          return c.json(ok, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/messages/{conversationId}/messages/{messageId}/report",
          tags,
          security: signedIn,
          request: {
            params: messageParams,
            body: { required: true, content: json(directReportInputSchema) },
          },
          responses: {
            200: {
              description:
                "Reports a message the other person sent: it goes to the moderation queue with the messages around it. `already` when this member's report of it is still waiting.",
              content: json(directReportSchema),
            },
            ...errors,
            429: errorResponse("Too many reports at once"),
          },
        }),
        async (c) => {
          const { scope, person } = await member(c);
          spend(c, "report", person.id);
          const { conversationId, messageId } = c.req.valid("param");
          return c.json(
            await messages.report(
              scope,
              conversationId,
              messageId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
  );
}
