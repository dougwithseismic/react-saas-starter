/*
 * Automations for people (PRD 123): Admin → Automations → For people, and
 * the public unsubscribe and open pixel their emails carry. Admins write;
 * read-only accounts read, with people masked; every write is recorded in
 * the audit log (audit/actions.ts).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  flowActivityListSchema,
  flowCreateSchema,
  flowDetailSchema,
  flowEmailPreviewSchema,
  flowInputSchema,
  flowListSchema,
  flowPeopleQuerySchema,
  flowPeopleSchema,
  flowSchema,
  flowTestResultSchema,
  flowTestSchema,
  flowTurnSchema,
  flowUnsubscribeResultSchema,
  flowUnsubscribeSchema,
  newsletterEmailHtmlSchema,
} from "@repo/contracts";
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
import { pixelResponse, visitorOf } from "../../lib/tracking-pixel.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { spendEmailPreview } from "../email/preview-limit.js";
import type { EmailHistory } from "../email/versions.js";
import type { AutomationFlows } from "./flows.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const missing = { 404: errorResponse("That automation doesn't exist") };
const tags = ["Admin"];
const publicTags = ["Automations"];
const flowParam = z.object({ flowId: z.string().min(1).max(100) });
const tokenQuery = z.object({ token: z.string().trim().min(16).max(600) });
const ok = z.object({ ok: z.literal(true) });
const badLink = () =>
  new HTTPException(404, { message: "That link isn't valid" });

export function automationFlowRoutes(
  auth: Auth,
  flows: AutomationFlows,
  // Each email's history (PRD 146, part C), noted as the automation saves.
  history?: EmailHistory,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/automations/flows", requireAdmin(auth));
  app.use("/admin/automations/flows/*", requireAdmin(auth));
  app.use("/admin/automations/email-preview", requireAdmin(auth));
  const actor = (id: string) => ({ id, agent: false });
  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/email-preview",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(flowEmailPreviewSchema) },
        },
        responses: {
          200: {
            description:
              "An email step as the editor has it, drawn as its test is, in the email brand (PRD 146). Saves and sends nothing.",
            content: json(newsletterEmailHtmlSchema),
          },
          429: errorResponse("Too many previews in a minute"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { user } = c.get("session");
        spendEmailPreview(c, user.id);
        const { step, checkout } = c.req.valid("json");
        return c.json(
          await flows.preview(
            step,
            { email: user.email, name: user.name },
            checkout,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/flows",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every automation for people with how many are in it, the starter automations, the editor's choices (plans, courses, products, tags) and whether emails can be sent",
            content: json(flowListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(privacyOf(c).people(await flows.list()), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/flows",
        tags,
        security: signedIn,
        request: { body: { required: true, content: json(flowCreateSchema) } },
        responses: {
          201: {
            description:
              "Makes an automation as a draft, from a starter (`{starter}`) or as given. It does nothing until an admin turns it on.",
            content: json(flowSchema),
          },
          400: errorResponse("The automation isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await flows.create(
            actor(c.get("session").user.id),
            c.req.valid("json"),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/flows/{flowId}",
        tags,
        security: signedIn,
        request: { params: flowParam },
        responses: {
          200: {
            description:
              "An automation with how many people are in it, done and gone, each step's numbers (here now, done, skipped, failed; for emails sent, unsubscribes and what they earned) and whether emails can be sent",
            content: json(flowDetailSchema),
          },
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(
          privacyOf(c).people(await flows.detail(c.req.valid("param").flowId)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/automations/flows/{flowId}",
        tags,
        security: signedIn,
        request: {
          params: flowParam,
          body: { required: true, content: json(flowInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves an automation. When it's on, anyone on a removed step moves to the next step that stayed, and waits count from when each person reached them, at their new length.",
            content: json(flowSchema),
          },
          400: errorResponse("The automation isn't valid"),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) => {
        const { id } = c.get("session").user;
        const flow = await flows.update(
          actor(id),
          c.req.valid("param").flowId,
          c.req.valid("json"),
        );
        await history?.flow(flow, id);
        return c.json(flow, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/flows/{flowId}/turn",
        tags,
        security: signedIn,
        request: {
          params: flowParam,
          body: { required: true, content: json(flowTurnSchema) },
        },
        responses: {
          200: {
            description:
              "Turns an automation on (what happens from now starts people), or off: no one new starts, and the people in it finish their steps or leave now",
            content: json(flowSchema),
          },
          400: errorResponse("Something stops it being turned on"),
          409: errorResponse(
            "Turning it off: it isn't on. Turning it on: it was saved since you opened it",
          ),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(
          await flows.turn(
            actor(c.get("session").user.id),
            c.req.valid("param").flowId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/automations/flows/{flowId}",
        tags,
        security: signedIn,
        request: { params: flowParam },
        responses: {
          204: { description: "Deletes an automation that isn't on" },
          409: errorResponse("It's on"),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) => {
        await flows.remove(c.req.valid("param").flowId);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/flows/{flowId}/test",
        tags,
        security: signedIn,
        request: {
          params: flowParam,
          body: { required: true, content: json(flowTestSchema) },
        },
        responses: {
          200: {
            description:
              "Sends one of its emails, as saved, to the admin asking, marked as a test",
            content: json(flowTestResultSchema),
          },
          400: errorResponse("That step isn't an email, or it's empty"),
          409: errorResponse("Emails can't be sent now"),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) => {
        const { user } = c.get("session");
        return c.json(
          await flows.test(
            c.req.valid("param").flowId,
            c.req.valid("json").stepId,
            { email: user.email, name: user.name },
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/flows/{flowId}/people",
        tags,
        security: signedIn,
        request: { params: flowParam, query: flowPeopleQuerySchema },
        responses: {
          200: {
            description:
              "The people who've been through it, newest first, 50 at a time: by status, and by the step they're on or stopped at",
            content: json(flowPeopleSchema),
          },
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(
          privacyOf(c).people(
            await flows.people(
              c.req.valid("param").flowId,
              c.req.valid("query"),
            ),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/flows/{flowId}/activity",
        tags,
        security: signedIn,
        request: { params: flowParam },
        responses: {
          200: {
            description:
              "The latest 50 steps people took, with what each did or why it didn't",
            content: json(flowActivityListSchema),
          },
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(
          privacyOf(c).people(
            await flows.activity(c.req.valid("param").flowId),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/automations/unsubscribe",
        tags: publicTags,
        request: {
          body: { required: true, content: json(flowUnsubscribeSchema) },
        },
        responses: {
          200: {
            description:
              "Stops automations' emails to the address an email's link was for, without signing in. Public.",
            content: json(flowUnsubscribeResultSchema),
          },
          404: errorResponse("That link isn't valid"),
        },
      }),
      async (c) => {
        const done = await flows.unsubscribe(c.req.valid("json").token);
        if (!done) throw badLink();
        c.set("auditSkip", true);
        return c.json(done, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/automations/unsubscribe/one-click",
        tags: publicTags,
        request: { query: tokenQuery },
        responses: {
          200: {
            description:
              "RFC 8058 one-click unsubscribe, for an automation email's `List-Unsubscribe-Post` header with the token in the query. The body is ignored. Public.",
            content: json(ok),
          },
          404: errorResponse("That link isn't valid"),
        },
      }),
      async (c) => {
        const done = await flows.unsubscribe(c.req.valid("query").token);
        if (!done) throw badLink();
        c.set("auditSkip", true);
        return c.json({ ok: true as const }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/automations/open/{token}",
        tags: publicTags,
        request: {
          params: z.object({ token: z.string().min(16).max(400) }),
        },
        responses: {
          200: {
            description:
              "An automation email's open pixel: a 1×1 GIF that records the email's first open, for a branch on \"opened\". Scanners' loads (by user agent, or within 10 seconds of sending) don't count. Mail apps that load images for privacy open every email, so an open is a hint. Public.",
            content: {
              "image/gif": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
        },
      }),
      async (c) => {
        await flows
          .open(c.req.valid("param").token, visitorOf(c))
          .catch(() => false);
        return pixelResponse(c);
      },
    );
}
