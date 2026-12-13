import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminListQuerySchema,
  adminOrganisationListSchema,
  adminOverviewSchema,
  adminRoleInputSchema,
  adminSubscriptionListSchema,
  adminUserDetailSchema,
  adminUserListSchema,
  isReadOnly,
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
import { requireAdmin } from "../../middleware/admin.js";
import { sampleAdminSubscriptions } from "../analytics/sample-revenue.js";
import type { Auth } from "../auth/auth.js";
import type { Admin } from "./service.js";

const userParams = z.object({ userId: z.string().min(1).max(200) });
const sessionParams = userParams.extend({
  sessionId: z.string().min(1).max(200),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Admin"];

export function adminRoutes(
  auth: Auth,
  admin: Admin,
  options: { demoEmail?: string } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/overview", requireAdmin(auth));
  app.use("/admin/users", requireAdmin(auth));
  app.use("/admin/users/*", requireAdmin(auth));
  app.use("/admin/organisations", requireAdmin(auth));
  app.use("/admin/subscriptions", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/overview",
        tags,
        security: signedIn,
        responses: {
          200: {
            description: "Counts across the product",
            content: json(adminOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await admin.overview(), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/users",
        tags,
        security: signedIn,
        request: { query: adminListQuerySchema },
        responses: {
          200: {
            description:
              "Users, newest first, matching the search by name or email",
            content: json(adminUserListSchema),
          },
          400: errorResponse("The search is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await admin.users(c.req.valid("query"), privacyOf(c)), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/users/{userId}",
        tags,
        security: signedIn,
        request: { params: userParams },
        responses: {
          200: {
            description: "A user with their organisations and sessions",
            content: json(adminUserDetailSchema),
          },
          404: errorResponse("No such user"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await admin.user(c.req.valid("param").userId, {
            reveal: c.get("session").user.role === "admin",
            privacy: privacyOf(c),
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/users/{userId}",
        tags,
        security: signedIn,
        request: {
          params: userParams,
          body: { required: true, content: json(adminRoleInputSchema) },
        },
        responses: {
          200: {
            description:
              "The user with their new role, and a content editor's publish switch",
            content: json(adminUserDetailSchema),
          },
          400: errorResponse("Not a role"),
          404: errorResponse("No such user"),
          409: errorResponse("Admins cannot change their own role"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { role, canPublish } = c.req.valid("json");
        return c.json(
          await admin.setRole(
            c.get("session").user.id,
            c.req.valid("param").userId,
            role,
            canPublish,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/users/{userId}/sessions/{sessionId}",
        tags,
        security: signedIn,
        request: { params: sessionParams },
        responses: {
          200: {
            description:
              "Signs the user out of that session. Answers the user with the sessions left.",
            content: json(adminUserDetailSchema),
          },
          404: errorResponse("No such session for that user"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { userId, sessionId } = c.req.valid("param");
        const sessionToken = await admin.sessionToken(userId, sessionId);
        if (!sessionToken)
          throw new HTTPException(404, {
            message: "That session has already ended",
          });
        // Better Auth revokes it and checks the admin may.
        await auth.api.revokeUserSession({
          headers: c.req.raw.headers,
          body: { sessionToken },
        });
        return c.json(await admin.user(userId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/organisations",
        tags,
        security: signedIn,
        request: { query: adminListQuerySchema },
        responses: {
          200: {
            description:
              "Organisations, newest first, with member counts and their plan",
            content: json(adminOrganisationListSchema),
          },
          400: errorResponse("The search is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await admin.organisations(c.req.valid("query"), privacyOf(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/subscriptions",
        tags,
        security: signedIn,
        request: { query: adminListQuerySchema },
        responses: {
          200: {
            description:
              "Subscriptions as Stripe last reported them, newest first. Read only: Stripe's webhook is the only writer.",
            content: json(adminSubscriptionListSchema),
          },
          400: errorResponse("The search is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const result = await admin.subscriptions(query, privacyOf(c));
        const user = c.get("session")?.user;
        const isDemoViewer =
          !!options.demoEmail &&
          isReadOnly(user?.role) &&
          user?.email.toLowerCase() === options.demoEmail.toLowerCase();
        if (isDemoViewer && result.total === 0) {
          return c.json(sampleAdminSubscriptions(query), 200);
        }
        return c.json(result, 200);
      },
    );
}
