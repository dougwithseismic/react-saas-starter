/*
 * Admin → Email → Templates (PRD 116, part B): each account email's
 * template in code, an admin's edit of it with its history, a preview of a
 * draft, a test send to yourself and Reset. Viewers (the demo login) read;
 * only admins write, and every write is in the audit log.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  emailKindSchema,
  emailRenderedSchema,
  emailTemplateDetailSchema,
  emailTemplateDraftSchema,
  emailTemplateListSchema,
  emailTemplateTestResultSchema,
  emailTemplateTestSchema,
  emailTemplateVersionWordsSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import {
  type EmailEnv,
  emailConfigured,
  emailSetupHint,
  type SendEmail,
} from "../auth/email.js";
import type { EmailTemplates } from "./templates.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Email"];
const kindParams = z.object({ kind: emailKindSchema });

export function emailTemplateRoutes(
  auth: Auth,
  templates: EmailTemplates,
  env: EmailEnv,
  send: SendEmail,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/email/*", requireAdmin(auth));
  const session = (c: {
    get(key: "session"): AppEnv["Variables"]["session"];
  }) => c.get("session").user;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/templates",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every account email in the order the admin lists them, each with whether an admin's edit is what sends and who saved it last",
            content: json(emailTemplateListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await templates.list(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/templates/{kind}",
        tags,
        security: signedIn,
        request: { params: kindParams },
        responses: {
          200: {
            description:
              "One email: its variables, its template in code as the editor starts from it, what sends now rendered with sample values, the latest edit and the last 50 versions (without their words)",
            content: json(emailTemplateDetailSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await templates.detail(c.req.valid("param").kind), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/email/templates/{kind}/versions/{version}",
        tags,
        security: signedIn,
        request: {
          params: kindParams.extend({
            version: z.coerce.number().int().min(1),
          }),
        },
        responses: {
          200: {
            description:
              "One saved version's words, to load into the editor; null for a Reset",
            content: json(emailTemplateVersionWordsSchema),
          },
          404: errorResponse("There's no such version of this email"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { kind, version } = c.req.valid("param");
        return c.json(await templates.version(kind, version), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/templates/{kind}/preview",
        tags,
        security: signedIn,
        request: {
          params: kindParams,
          body: { required: true, content: json(emailTemplateDraftSchema) },
        },
        responses: {
          200: {
            description:
              "A draft as it would arrive, with sample values, and its size against Gmail's clip. Saves nothing.",
            content: json(emailRenderedSchema),
          },
          400: errorResponse("The draft isn't a template"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await templates.preview(
            c.req.valid("param").kind,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/email/templates/{kind}",
        tags,
        security: signedIn,
        request: {
          params: kindParams,
          body: { required: true, content: json(emailTemplateDraftSchema) },
        },
        responses: {
          200: {
            description:
              "Saved as a new version: the next email of the kind uses it",
            content: json(emailTemplateDetailSchema),
          },
          400: errorResponse(
            "A variable the email needs is missing, or one it isn't given is used (the message names it)",
          ),
          409: errorResponse(
            "The email is built in the editor, so its words are changed there",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await templates.save(
            c.req.valid("param").kind,
            c.req.valid("json"),
            session(c).id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/templates/{kind}/reset",
        tags,
        security: signedIn,
        request: { params: kindParams },
        responses: {
          200: {
            description:
              "Back to the template in code, kept in the history as a version",
            content: json(emailTemplateDetailSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await templates.reset(c.req.valid("param").kind, session(c).id),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/email/templates/{kind}/test",
        tags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: {
          params: kindParams,
          body: { content: json(emailTemplateTestSchema) },
        },
        responses: {
          200: {
            description:
              "Sent to your own address with sample values: the draft given, or what sends now",
            content: json(emailTemplateTestResultSchema),
          },
          400: errorResponse(
            "The draft isn't a template, or Save would refuse it (the message says why)",
          ),
          409: errorResponse(
            "Email isn't set up (the message names the settings to add)",
          ),
          502: errorResponse("The email provider refused the test email"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { kind } = c.req.valid("param");
        const { draft } = c.req.valid("json");
        if (!emailConfigured(env))
          throw new HTTPException(409, {
            message: `Email isn't set up: add ${emailSetupHint(env)}`,
          });
        const { email } = session(c);
        try {
          await templates.sendTest(kind, email, draft ?? null, send);
        } catch (error) {
          if (error instanceof HTTPException) throw error;
          throw new HTTPException(502, {
            message:
              "The email provider refused the test email. Admin → Setup shows what it needs.",
          });
        }
        return c.json({ to: email }, 200);
      },
    );
}
