import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  automationListSchema,
  automationRecipeSchema,
  automationRunListSchema,
  automationRunSchema,
  automationRunsQuerySchema,
  automationSchema,
  automationUpdateSchema,
  siteAuditStartSchema,
  siteAuditStateSchema,
  weeklyReportSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Automations } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];
const recipeParam = z.object({ recipe: automationRecipeSchema });

export function automationRoutes(auth: Auth, automations: Automations) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/automations", requireAdmin(auth));
  app.use("/admin/automations/*", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Each recipe with its settings and last run, and what the channels can point at",
            content: json(automationListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(privacyOf(c).people(await automations.list()), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/weekly-report/preview",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The weekly report's numbers as they'd be sent now: the last 7 whole UTC days against the 7 before",
            content: json(weeklyReportSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(privacyOf(c).people(await automations.preview()), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/site-audit/latest",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The latest site audit with its problems by page, the audit running now and how far it's got, and why the latest run stopped when it did",
            content: json(siteAuditStateSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(privacyOf(c).people(await automations.latestAudit()), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/site-audit/run",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Starts the site audit now and answers with its progress, or says one is already running and who started it; it sends to the channels that are on and logs the run",
            content: json(siteAuditStartSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await automations.startAudit(c.get("session").user.email), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/automations/{recipe}",
        tags,
        security: signedIn,
        request: {
          params: recipeParam,
          body: { required: true, content: json(automationUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "Turns a recipe on or off, or changes its schedule or channels",
            content: json(automationSchema),
          },
          400: errorResponse("The change is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await automations.update(
            c.req.valid("param").recipe,
            c.req.valid("json"),
            c.get("session").user.id,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/{recipe}/test",
        tags,
        security: signedIn,
        request: { params: recipeParam },
        responses: {
          200: {
            description:
              "Runs the recipe now on the channels that are on, whether it's on or not, and logs the run. The site audit has Run now instead (400).",
            content: json(automationRunSchema),
          },
          400: errorResponse("The site audit has no test send"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { user } = c.get("session");
        return c.json(
          await automations.test(c.req.valid("param").recipe, {
            id: user.id,
            email: user.email,
            name: user.name,
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/{recipe}/runs",
        tags,
        security: signedIn,
        request: { params: recipeParam, query: automationRunsQuerySchema },
        responses: {
          200: {
            description: "The recipe's latest runs, newest first",
            content: json(automationRunListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          privacyOf(c).people(
            await automations.runs(
              c.req.valid("param").recipe,
              c.req.valid("query").limit,
            ),
          ),
          200,
        ),
    );
}
