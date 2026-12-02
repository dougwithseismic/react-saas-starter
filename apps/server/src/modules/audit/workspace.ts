import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  hasFeature,
  upgradeRequiredCode,
  workspaceAuditListSchema,
  workspaceAuditQuerySchema,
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
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { Billing } from "../billing/service.js";
import type { Audit } from "./service.js";

const params = z.object({ organizationId: z.string().min(1).max(200) });
const tags = ["Organisations"];
const errors = {
  400: errorResponse("The filters are not valid"),
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Not an owner or admin of the organisation, or its plan has no audit log (UPGRADE_REQUIRED)",
  ),
};
const exportQuery = workspaceAuditQuerySchema.omit({ page: true });
const managerRoles = ["owner", "admin"];

/**
 * An organisation's own audit log (PRD 68): its owners and admins read it,
 * on a plan with the `auditLog` feature.
 */
export function workspaceAuditRoutes(
  auth: Auth,
  audit: Audit,
  billing: Billing,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/organizations/:organizationId/audit", authenticated(auth));
  app.use("/organizations/:organizationId/audit.csv", authenticated(auth));

  async function allow(c: Context<AppEnv>, organizationId: string) {
    const role = await audit.memberRole(
      organizationId,
      c.get("session").user.id,
    );
    if (!role)
      throw new HTTPException(403, {
        message: "You're not a member of this organisation",
      });
    if (!role.split(",").some((value) => managerRoles.includes(value.trim())))
      throw new HTTPException(403, {
        message:
          "Only the organisation's owners and admins can read its audit log",
      });
    if (!hasFeature(await billing.entitlements(organizationId), "auditLog"))
      throw new HTTPException(403, {
        message: "The audit log isn't part of this organisation's plan",
        cause: { code: upgradeRequiredCode },
      });
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/audit",
        tags,
        security: signedIn,
        request: { params, query: workspaceAuditQuerySchema },
        responses: {
          200: {
            description:
              "The organisation's changes in the last year, newest first",
            content: json(workspaceAuditListSchema),
          },
          ...errors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        await allow(c, organizationId);
        return c.json(
          await audit.workspace(
            organizationId,
            c.req.valid("query"),
            privacyOf(c),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organizations/{organizationId}/audit.csv",
        tags,
        security: signedIn,
        request: { params, query: exportQuery },
        responses: {
          200: {
            description: "The same changes, every page, as CSV",
            content: { "text/csv": { schema: z.string() } },
          },
          ...errors,
        },
      }),
      async (c) => {
        const { organizationId } = c.req.valid("param");
        await allow(c, organizationId);
        const day = new Date().toISOString().slice(0, 10);
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          `attachment; filename="audit-log-${day}.csv"`,
        );
        c.header("cache-control", "no-store");
        return c.body(
          await audit.workspaceCsv(organizationId, c.req.valid("query")),
          200,
        );
      },
    );
}
