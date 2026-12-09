/*
 * Support chat's routes (PRD 140): the customer's under /api/support, the
 * team's under /api/admin/support (admins write, the read-only demo reads
 * masked, content editors are refused by requireAdmin). See service.ts
 * for the rules.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  isReadOnly,
  supportChatParam,
  supportContactInputSchema,
  supportConversationSchema,
  supportInboxQuerySchema,
  supportInboxSchema,
  supportLimits,
  supportMeSchema,
  supportMyConversationsSchema,
  supportOpenParam,
  supportOpenValue,
  supportPagePath,
  supportRateForParam,
  supportRateParam,
  supportRatingScoreSchema,
  supportReadSchema,
  supportReplySchema,
  supportSendSchema,
  supportSettingsInputSchema,
  supportSettingsSchema,
  supportThreadSchema,
  supportTypingSchema,
  supportUpdateSchema,
  supportVisitorCookie,
} from "@repo/contracts";
import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { RealtimeGuest } from "../realtime/routes.js";
import type { SupportAgent } from "./agent.js";
import { type Support, type SupportWho, visitorPerson } from "./service.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];
const conversationParams = z.object({ conversationId: z.uuid() });
const contactParams = z.object({ contactId: z.uuid() });
const busy = errorResponse("Too many messages at once: wait a little");

export type CookieOptions = { secret: string; secure: boolean };

/** Who's asking, by their session or their visitor cookie. */
export async function whoOf(
  c: Context<AppEnv>,
  auth: Auth,
  { secret }: CookieOptions,
): Promise<SupportWho> {
  const [session, cookie] = await Promise.all([
    requestSession(c, auth),
    getSignedCookie(c, secret, supportVisitorCookie),
  ]);
  // The read-only demo talks as a visitor: its account is everyone's.
  const userId =
    session && !isReadOnly(session.user.role) ? session.user.id : null;
  return { userId, visitorId: typeof cookie === "string" ? cookie : null };
}

/** Names the visitor's contact in their signed cookie. */
export async function keepVisitor(
  c: Context<AppEnv>,
  contactId: string,
  { secret, secure }: CookieOptions,
) {
  await setSignedCookie(c, supportVisitorCookie, contactId, secret, {
    httpOnly: true,
    sameSite: "Lax",
    secure,
    path: "/",
    maxAge: supportLimits.visitorDays * 86_400,
  });
}

/** For the real-time channel: a visitor known by their cookie. */
export function supportGuest(
  support: Pick<Support, "visitorStill">,
  { secret }: Pick<CookieOptions, "secret">,
): RealtimeGuest {
  const prefix = visitorPerson("");
  return {
    async of(c) {
      const id = await getSignedCookie(c, secret, supportVisitorCookie);
      if (typeof id !== "string" || !(await support.visitorStill(id)))
        return null;
      return visitorPerson(id);
    },
    still: (person) => support.visitorStill(person.slice(prefix.length)),
  };
}

/** Takes one from a per-server budget, or answers 429. */
export function spendFrom(
  c: Context<AppEnv>,
  budget: ReturnType<typeof fixedWindow>,
  key: string,
  message = "That's a lot at once. Wait a little and try again.",
) {
  const taken = budget.take(key);
  if (taken.ok) return;
  c.header("Retry-After", String(taken.retryAfter));
  throw new HTTPException(429, { message });
}
export const ipOf = (c: Context<AppEnv>) =>
  c.req.header(CLIENT_IP_HEADER) ?? "unknown";
/** Whose budget a customer's request spends. */
export const keyOf = (c: Context<AppEnv>, who: SupportWho) =>
  who.userId ?? who.visitorId ?? ipOf(c);
export const adminOf = (c: Context<AppEnv>) => {
  const session = c.get("session");
  if (!session) throw new HTTPException(401, { message: "Sign in" });
  return session.user.id;
};

export function supportRoutes(
  auth: Auth,
  support: Support,
  cookies: CookieOptions,
  /** The owner's agent (PRD 142): a message asking for a person hands over. */
  agent?: Pick<SupportAgent, "customerWrote">,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of ["/support/*", "/admin/support/*"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });
  app.use("/admin/support/*", requireAdmin(auth));

  // Per server, in memory: enough to talk, not to flood the inbox.
  const budgets = {
    send: fixedWindow({ limit: supportLimits.perMinute, windowMs: 60_000 }),
    start: fixedWindow({
      limit: supportLimits.startsPerHour,
      windowMs: 60 * 60_000,
    }),
    change: fixedWindow({ limit: 60, windowMs: 60_000 }),
    // One typing signal per typist and conversation every couple of
    // seconds; the rest are dropped quietly, before any database work.
    typing: fixedWindow({
      limit: 1,
      windowMs: supportLimits.typingEveryMs - 500,
    }),
  };
  const typedJustNow = (key: string) => !budgets.typing.take(key).ok;
  const spend = (
    c: Context<AppEnv>,
    budget: keyof typeof budgets,
    key: string,
  ) =>
    spendFrom(
      c,
      budgets[budget],
      key,
      budget === "start"
        ? "You've started a few conversations already. Try again in a while."
        : undefined,
    );

  const blockAs =
    (on: boolean) =>
    async (
      c: Context<AppEnv, string, { out: { param: { contactId: string } } }>,
    ) => {
      await support.block(c.req.valid("param").contactId, adminOf(c), on);
      return c.body(null, 204);
    };

  return (
    app
      // ---- The customer ----
      .openapi(
        createRoute({
          method: "get",
          path: "/support/me",
          tags,
          responses: {
            200: {
              description:
                "The bubble's state for this browser: where it shows, who they are and their latest conversation.",
              content: json(supportMeSchema),
            },
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          // Signed in on a browser that chatted as a visitor: theirs now.
          if (await support.claim(who)) {
            deleteCookie(c, supportVisitorCookie, { path: "/" });
            who.visitorId = null;
          }
          return c.json(await support.me(who), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/support/messages",
          tags,
          request: {
            body: { required: true, content: json(supportSendSchema) },
          },
          responses: {
            200: {
              description:
                "Sent: into their open conversation, their latest, or a new one. A visitor's first message sets their cookie.",
              content: json(supportMeSchema),
            },
            409: errorResponse(
              "They have a conversation open: a new one, or a reply into another, waits until it's resolved",
            ),
            429: busy,
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const who = await whoOf(c, auth, cookies);
          // A bot filled the field nobody sees: it looks sent.
          if (input.website) return c.json(await support.me(who), 200);
          spend(c, "send", keyOf(c, who));
          const { me, contactId } = await support.send(who, input, () =>
            spend(c, "start", ipOf(c)),
          );
          if (!who.userId && who.visitorId !== contactId)
            await keepVisitor(c, contactId, cookies);
          // "Talk to a person" (PRD 142): handed over, and read again.
          if (
            agent &&
            me.thread &&
            (await agent.customerWrote(me.thread.id, input.body))
          )
            return c.json(
              await support.me(
                who.userId ? who : { ...who, visitorId: contactId },
              ),
              200,
            );
          return c.json(me, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/support/read",
          tags,
          middleware: [emptyBodyAsJson] as const,
          request: {
            body: { required: false, content: json(supportReadSchema) },
          },
          responses: {
            204: { description: "Read: the one named, or their latest" },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          spend(c, "change", keyOf(c, who));
          await support.read(who, c.req.valid("json").conversationId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/support/conversations",
          tags,
          responses: {
            200: {
              description:
                "Their conversations, the open one first, then newest first: the app's Support page.",
              content: json(supportMyConversationsSchema),
            },
          },
        }),
        async (c) =>
          c.json(await support.mine(await whoOf(c, auth, cookies)), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/support/conversations/{conversationId}",
          tags,
          request: { params: conversationParams },
          responses: {
            200: {
              description:
                "One of their conversations, as their panel shows it",
              content: json(supportThreadSchema),
            },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) =>
          c.json(
            await support.one(
              await whoOf(c, auth, cookies),
              c.req.valid("param").conversationId,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/support/typing",
          tags,
          request: {
            body: { required: true, content: json(supportTypingSchema) },
          },
          responses: {
            204: { description: "The team hears they're typing" },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          const { conversationId } = c.req.valid("json");
          if (!typedJustNow(`customer:${keyOf(c, who)}:${conversationId}`))
            await support.customerTyping(who, conversationId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/support/contact",
          tags,
          request: {
            body: { required: true, content: json(supportContactInputSchema) },
          },
          responses: {
            200: {
              description: "Where the team replies if they leave",
              content: json(supportMeSchema),
            },
            404: errorResponse("Send a message first"),
            409: errorResponse("Signed in: replies go to the account's email"),
            429: busy,
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          spend(c, "change", keyOf(c, who));
          return c.json(
            await support.setContact(who, c.req.valid("json")),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/support/link/{token}",
          tags,
          request: {
            params: z.object({ token: z.string().max(100) }),
            // The rating email's answer: the panel opens with it chosen, and
            // nothing is recorded until they send it (scanners open links).
            query: z.object({
              [supportRateParam]: z.string().optional(),
            }),
          },
          responses: {
            302: {
              description:
                "A reply email's link: back to where they started, with the bubble open on that conversation",
            },
          },
        }),
        async (c) => {
          const found = await support.followLink(c.req.valid("param").token);
          const path = found?.path ?? "/";
          if (found?.visitorId) await keepVisitor(c, found.visitorId, cookies);
          const url = new URL(path, "http://here");
          url.searchParams.set(supportOpenParam, supportOpenValue);
          // The conversation it's about, for the bubble, where this browser
          // can open it: a visitor's (the cookie was just set), or an
          // account's signed in here. A signed-in customer reading the
          // email on a phone that isn't gets their own bubble instead of a
          // chat it can't load. The Support page has it in its path.
          const opens =
            !!found &&
            (!!found.visitorId ||
              (!!found.userId &&
                (await requestSession(c, auth))?.user.id === found.userId));
          if (found && opens && !path.startsWith(supportPagePath))
            url.searchParams.set(supportChatParam, found.conversationId);
          const rate = supportRatingScoreSchema.safeParse(
            c.req.valid("query")[supportRateParam],
          );
          // With the conversation it's for, so the panel drops the pick if
          // it opens on another (PRD 143).
          if (rate.success && found) {
            url.searchParams.set(supportRateParam, rate.data);
            url.searchParams.set(supportRateForParam, found.conversationId);
          }
          return c.redirect(`${url.pathname}${url.search}`, 302);
        },
      )

      // ---- The team ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/conversations",
          tags: adminTags,
          security: signedIn,
          request: { query: supportInboxQuerySchema },
          responses: {
            200: {
              description: "The inbox, newest first, with counts per view",
              content: json(supportInboxSchema),
            },
          },
        }),
        async (c) =>
          c.json(
            await support.inbox(c.req.valid("query"), adminOf(c), privacyOf(c)),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/conversations/{conversationId}",
          tags: adminTags,
          security: signedIn,
          request: { params: conversationParams },
          responses: {
            200: {
              description:
                "A conversation, notes and events included, and its customer",
              content: json(supportConversationSchema),
            },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) =>
          c.json(
            await support.conversation(
              c.req.valid("param").conversationId,
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/support/conversations/{conversationId}",
          tags: adminTags,
          security: signedIn,
          request: {
            params: conversationParams,
            body: { required: true, content: json(supportUpdateSchema) },
          },
          responses: {
            200: {
              description: "Its status or who has it, changed",
              content: json(supportConversationSchema),
            },
            400: errorResponse("Only an admin can be assigned"),
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) =>
          c.json(
            await support.update(
              c.req.valid("param").conversationId,
              adminOf(c),
              c.req.valid("json"),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/support/conversations/{conversationId}/messages",
          tags: adminTags,
          security: signedIn,
          request: {
            params: conversationParams,
            body: { required: true, content: json(supportReplySchema) },
          },
          responses: {
            200: {
              description: "A reply to the customer, or a note for the team",
              content: json(supportConversationSchema),
            },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const { messageId, conversation } = await support.reply(
            c.req.valid("param").conversationId,
            adminOf(c),
            input,
            privacyOf(c),
          );
          // The words stay in the conversation, not the audit log.
          c.set("auditDetails", {
            messageId,
            kind: input.kind,
            ...(input.attachments?.length
              ? { files: new Set(input.attachments).size }
              : {}),
            ...(input.resolve ? { resolve: true } : {}),
          });
          return c.json(conversation, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/support/conversations/{conversationId}/read",
          tags: adminTags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: { params: conversationParams },
          responses: {
            204: { description: "Read by the team" },
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) => {
          // A viewer's look leaves no mark.
          if (!privacyOf(c).masks)
            await support.teamRead(c.req.valid("param").conversationId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/support/conversations/{conversationId}/typing",
          tags: adminTags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: { params: conversationParams },
          responses: {
            204: { description: "The customer hears a teammate typing" },
            403: errorResponse("The demo can't type replies"),
            404: errorResponse("No such conversation"),
          },
        }),
        async (c) => {
          if (privacyOf(c).masks)
            throw new HTTPException(403, {
              message: "The demo can't type replies",
            });
          const adminId = adminOf(c);
          const { conversationId } = c.req.valid("param");
          if (!typedJustNow(`team:${adminId}:${conversationId}`))
            await support.teamTyping(adminId, conversationId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/support/contacts/{contactId}/block",
          tags: adminTags,
          security: signedIn,
          middleware: [emptyBodyAsJson] as const,
          request: { params: contactParams },
          responses: {
            204: {
              description: "Blocked: their messages no longer reach the inbox",
            },
            404: errorResponse("No such contact"),
          },
        }),
        blockAs(true),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/support/contacts/{contactId}/block",
          tags: adminTags,
          security: signedIn,
          request: { params: contactParams },
          responses: {
            204: { description: "Unblocked" },
            404: errorResponse("No such contact"),
          },
        }),
        blockAs(false),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/settings",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description: "Where the bubble shows",
              content: json(supportSettingsSchema),
            },
          },
        }),
        async (c) => c.json(await support.settings(), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/support/settings",
          tags: adminTags,
          security: signedIn,
          request: {
            body: { required: true, content: json(supportSettingsInputSchema) },
          },
          responses: {
            200: {
              description: "Saved",
              content: json(supportSettingsSchema),
            },
          },
        }),
        async (c) =>
          c.json(
            await support.saveSettings(c.req.valid("json"), adminOf(c)),
            200,
          ),
      )
  );
}
