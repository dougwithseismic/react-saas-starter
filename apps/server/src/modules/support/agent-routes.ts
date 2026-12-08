/*
 * Your agent answers support (PRD 142): the team's routes for the agent's
 * mode and name, the draft waiting in a conversation (Send, Edit and Send,
 * Discard) and Make it an answer, under /api/admin/support (admins write,
 * the read-only demo reads masked); and the customer's "Talk to a person"
 * button, `POST /api/support/person`. See agent.ts for the rules.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type SupportDraftSend,
  supportAgentSettingsInputSchema,
  supportAgentSettingsSchema,
  supportAnswerMadeSchema,
  supportConversationSchema,
  supportDraftSendSchema,
  supportDraftStateSchema,
  supportMeSchema,
} from "@repo/contracts";
import type { Context } from "hono";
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
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { SupportAgent } from "./agent.js";
import { whoOf } from "./routes.js";
import type { Support } from "./service.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];
const conversationParams = z.object({ conversationId: z.uuid() });
const draftParams = z.object({ draftId: z.uuid() });

export function supportAgentRoutes(
  auth: Auth,
  support: Support,
  agent: SupportAgent,
  cookies: Parameters<typeof whoOf>[2],
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const path of ["/support/person", "/admin/support/*"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });
  app.use("/admin/support/*", requireAdmin(auth));

  // Per server, in memory: a button pressed now and then.
  const asks = fixedWindow({ limit: 10, windowMs: 60_000 });
  const adminOf = (c: Context<AppEnv>) => {
    const session = c.get("session");
    if (!session) throw new HTTPException(401, { message: "Sign in" });
    return session.user.id;
  };

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/support/person",
        tags,
        middleware: [emptyBodyAsJson] as const,
        responses: {
          200: {
            description:
              "Their latest conversation goes to a person if the agent was answering it: back to Open, unassigned, and the agent stops there.",
            content: json(supportMeSchema),
          },
          429: errorResponse("That's a lot at once: wait a little"),
        },
      }),
      async (c) => {
        const who = await whoOf(c, auth, cookies);
        const key =
          who.userId ??
          who.visitorId ??
          c.req.header(CLIENT_IP_HEADER) ??
          "unknown";
        const taken = asks.take(key);
        if (!taken.ok) {
          c.header("Retry-After", String(taken.retryAfter));
          throw new HTTPException(429, {
            message: "That's a lot at once. Wait a little and try again.",
          });
        }
        const before = await support.me(who);
        if (!before.thread || !(await agent.askForPerson(before.thread.id)))
          return c.json(before, 200);
        return c.json(await support.me(who), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/support/agent",
        tags: adminTags,
        security: signedIn,
        responses: {
          200: {
            description: "The agent's mode (off, approval, on) and its name",
            content: json(supportAgentSettingsSchema),
          },
        },
      }),
      async (c) => c.json(await agent.settings(), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/support/agent",
        tags: adminTags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(supportAgentSettingsInputSchema),
          },
        },
        responses: {
          200: {
            description: "Saved",
            content: json(supportAgentSettingsSchema),
          },
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        c.set("auditDetails", { mode: input.mode, name: input.name });
        return c.json(await agent.saveSettings(input, adminOf(c)), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/support/conversations/{conversationId}/draft",
        tags: adminTags,
        security: signedIn,
        request: { params: conversationParams },
        responses: {
          200: {
            description:
              "The agent's draft waiting in the conversation, if any, and whether the customer asked for a person",
            content: json(supportDraftStateSchema),
          },
          404: errorResponse("No such conversation"),
        },
      }),
      async (c) =>
        c.json(
          await agent.draftState(
            c.req.valid("param").conversationId,
            privacyOf(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/support/drafts/{draftId}/send",
        tags: adminTags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: {
          params: draftParams,
          body: { required: false, content: json(supportDraftSendSchema) },
        },
        responses: {
          200: {
            description:
              "Sent to the customer under the agent's name, as drafted or as edited",
            content: json(supportConversationSchema),
          },
          404: errorResponse("That draft isn't waiting any more"),
        },
      }),
      async (c) => {
        const edit = c.req.valid("json") as SupportDraftSend | undefined;
        const sent = await agent.sendDraft(
          c.req.valid("param").draftId,
          adminOf(c),
          edit ?? {},
        );
        // The words stay in the conversation, not the audit log.
        c.set("auditDetails", {
          conversationId: sent.conversationId,
          messageId: sent.messageId,
          edited: sent.edited,
        });
        return c.json(
          await support.conversation(sent.conversationId, privacyOf(c)),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/support/drafts/{draftId}",
        tags: adminTags,
        security: signedIn,
        request: { params: draftParams },
        responses: {
          204: { description: "Discarded: the customer never sees it" },
          404: errorResponse("That draft isn't waiting any more"),
        },
      }),
      async (c) => {
        const conversationId = await agent.discardDraft(
          c.req.valid("param").draftId,
        );
        c.set("auditDetails", { conversationId });
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/support/conversations/{conversationId}/answer",
        tags: adminTags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: { params: conversationParams },
        responses: {
          200: {
            description:
              "A draft answer in Answers from this resolved conversation, with names, emails and phone numbers taken out",
            content: json(supportAnswerMadeSchema),
          },
          404: errorResponse("No such conversation"),
          409: errorResponse(
            "Not resolved yet, or nobody replied, so there's no answer to make",
          ),
        },
      }),
      async (c) => {
        const made = await agent.makeAnswer(
          c.req.valid("param").conversationId,
          adminOf(c),
        );
        c.set("auditDetails", { answerId: made.id, slug: made.slug });
        return c.json(made, 200);
      },
    );
}
