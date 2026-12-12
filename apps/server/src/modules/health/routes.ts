import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  activationDismissInputSchema,
  activationStateSchema,
  activationStepKeySchema,
  adminHealthOverviewSchema,
  adminHealthRefreshResponseSchema,
  healthResponseSchema,
  npsDismissInputSchema,
  npsPromptSchema,
  npsRespondInputSchema,
  npsSubmitResultSchema,
} from "@repo/contracts";
import { and, type Database, eq, schema, sql } from "@repo/db";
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
import { requireAdmin } from "../../middleware/admin.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { HealthService } from "./service.js";

const healthProbeContent = {
  "application/json": { schema: healthResponseSchema },
};

export function healthRoutes(db: Database) {
  return new OpenAPIHono<AppEnv>()
    .openapi(
      createRoute({
        method: "get",
        path: "/health",
        tags: ["Health"],
        responses: {
          200: { description: "Process is alive", content: healthProbeContent },
        },
      }),
      (c) => c.json({ status: "ok" as const }, 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/health/ready",
        tags: ["Health"],
        responses: {
          200: {
            description: "Database is available",
            content: healthProbeContent,
          },
          503: {
            description: "Database unavailable",
            content: healthProbeContent,
          },
        },
      }),
      async (c) => {
        try {
          await db.execute(sql`select 1`);
          return c.json({ status: "ready" as const }, 200);
        } catch {
          return c.json({ status: "unavailable" as const }, 503);
        }
      },
    );
}

const orgParams = z.object({ id: z.string().min(1).max(200) });
const stepParams = orgParams.extend({ stepKey: activationStepKeySchema });

const authErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("You're not a member of this organisation"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

/**
 * Activation checklist, in-app pulse NPS, and Admin → Health routes (PRD 170).
 */
export function customerHealthRoutes(
  db: Database,
  auth: Auth,
  health: HealthService,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });

  app.use("/organizations/:id/activation", authenticated(auth));
  app.use("/organizations/:id/activation/*", authenticated(auth));
  app.use("/nps/*", authenticated(auth));
  app.use("/admin/health", requireAdmin(auth));
  app.use("/admin/health/*", requireAdmin(auth));

  async function requireOrgMember(
    c: Context<AppEnv>,
    organizationId: string,
  ): Promise<{ userId: string }> {
    const userId = c.get("session").user.id;
    const [membership] = await db
      .select({ id: schema.member.id })
      .from(schema.member)
      .where(
        and(
          eq(schema.member.organizationId, organizationId),
          eq(schema.member.userId, userId),
        ),
      )
      .limit(1);
    if (!membership) {
      throw new HTTPException(403, {
        message: "You're not a member of this organisation",
      });
    }
    return { userId };
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{id}/activation",
        tags: ["Organisations"],
        security: signedIn,
        summary: "Get workspace activation checklist progress",
        request: { params: orgParams },
        responses: {
          200: {
            description:
              "Activation checklist steps merged with live auto-detected completion signals",
            content: json(activationStateSchema),
          },
          ...authErrors,
        },
      }),
      async (c) => {
        const { id } = c.req.valid("param");
        const { userId } = await requireOrgMember(c, id);
        return c.json(await health.getActivation(id, userId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{id}/activation/{stepKey}/complete",
        tags: ["Organisations"],
        security: signedIn,
        summary: "Mark an activation checklist step complete",
        request: { params: stepParams },
        responses: {
          200: {
            description: "Updated activation checklist state",
            content: json(activationStateSchema),
          },
          400: errorResponse("Invalid activation step key"),
          ...authErrors,
        },
      }),
      async (c) => {
        const { id, stepKey } = c.req.valid("param");
        const { userId } = await requireOrgMember(c, id);
        return c.json(
          await health.completeActivationStep(id, userId, stepKey),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/organizations/{id}/activation/dismiss",
        tags: ["Organisations"],
        security: signedIn,
        summary: "Dismiss or restore the workspace activation checklist",
        request: {
          params: orgParams,
          body: {
            required: false,
            content: json(activationDismissInputSchema),
          },
        },
        responses: {
          200: {
            description: "Updated activation checklist state",
            content: json(activationStateSchema),
          },
          ...authErrors,
        },
      }),
      async (c) => {
        const { id } = c.req.valid("param");
        const { userId } = await requireOrgMember(c, id);
        const body = c.req.valid("json");
        const dismissed = body?.dismissed ?? true;
        return c.json(
          await health.dismissActivation(id, userId, dismissed),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/nps/prompt",
        tags: ["Account"],
        security: signedIn,
        summary: "Check whether to display the in-app pulse NPS survey",
        responses: {
          200: {
            description: "Eligibility and cooldown window for in-app NPS",
            content: json(npsPromptSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        return c.json(
          await health.getNpsPrompt(session.user.id, session.user.role),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/nps/respond",
        tags: ["Account"],
        security: signedIn,
        summary: "Submit an in-app NPS score (0–10) and optional comment",
        request: {
          body: { required: true, content: json(npsRespondInputSchema) },
        },
        responses: {
          201: {
            description: "Stored NPS response",
            content: json(npsSubmitResultSchema),
          },
          400: errorResponse("Invalid NPS score or comment"),
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        const body = c.req.valid("json");
        const organizationId =
          body.organizationId !== undefined
            ? body.organizationId
            : (session.session.activeOrganizationId ?? null);
        return c.json(
          await health.submitNps({
            userId: session.user.id,
            organizationId,
            score: body.score,
            comment: body.comment,
          }),
          201,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/nps/dismiss",
        tags: ["Account"],
        security: signedIn,
        summary: "Dismiss the in-app NPS prompt for the cooldown window",
        request: {
          body: { required: false, content: json(npsDismissInputSchema) },
        },
        responses: {
          200: {
            description: "Dismissal recorded",
            content: json(npsSubmitResultSchema),
          },
          401: errorResponse("Sign in to continue"),
        },
      }),
      async (c) => {
        const session = c.get("session");
        const body = c.req.valid("json");
        const organizationId =
          body?.organizationId !== undefined
            ? body.organizationId
            : (session.session.activeOrganizationId ?? null);
        return c.json(
          await health.dismissNps({
            userId: session.user.id,
            organizationId,
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/health",
        tags: ["Admin"],
        security: signedIn,
        summary: "Customer health churn radar & NPS overview",
        responses: {
          200: {
            description:
              "Workspace health scores, churn risk breakdown, expansion signals, and recent NPS feedback",
            content: json(adminHealthOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await health.getAdminOverview(privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/health/refresh",
        tags: ["Admin"],
        security: signedIn,
        summary: "Recompute all workspace customer health snapshots now",
        responses: {
          200: {
            description: "Refresh summary",
            content: json(adminHealthRefreshResponseSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await health.refreshAllHealthSnapshots(), 200),
    );
}
