import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  errorResponseSchema,
  ssoProviderInputSchema,
  ssoRequireInputSchema,
  ssoSettingsSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { Sso } from "./service.js";

const params = z.object({ organizationId: z.string().min(1).max(200) });
const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const settings = {
  description: "The organisation's single sign-on, without the client secret",
  content: json(ssoSettingsSchema),
};
const errors = {
  401: {
    description: "Authentication required",
    content: json(errorResponseSchema),
  },
  403: {
    description: "Not an owner of the organisation",
    content: json(errorResponseSchema),
  },
};
const notSetUp = {
  description: "Single sign-on isn't set up",
  content: json(errorResponseSchema),
};
const security = [{ sessionCookie: [] }];
const path = "/organizations/{organizationId}/sso";

export function ssoRoutes(auth: Auth, sso: Sso) {
  const routes = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success)
        return c.json(
          {
            error: {
              code: "INVALID_REQUEST",
              message:
                result.error.issues[0]?.message ??
                "Check the single sign-on details",
              requestId: c.get("requestId"),
            },
          },
          400,
        );
    },
  });
  routes.use("/organizations/:organizationId/sso", authenticated(auth));
  routes.use("/organizations/:organizationId/sso/*", authenticated(auth));
  const user = (c: { get: (key: "session") => { user: { id: string } } }) =>
    c.get("session").user.id;
  return routes
    .openapi(
      createRoute({
        method: "get",
        path,
        tags: ["Single sign-on"],
        security,
        request: { params },
        responses: { 200: settings, ...errors },
      }),
      async (c) =>
        c.json(
          await sso.settings(c.req.valid("param").organizationId, user(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path,
        tags: ["Single sign-on"],
        security,
        request: {
          params,
          body: { content: json(ssoProviderInputSchema), required: true },
        },
        responses: {
          200: settings,
          400: {
            description: "Invalid details, or the provider couldn't be read",
            content: json(errorResponseSchema),
          },
          ...errors,
          409: {
            description: "Another organisation has proven this domain",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) =>
        c.json(
          await sso.save(
            c.req.valid("param").organizationId,
            user(c),
            c.req.raw.headers,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path,
        tags: ["Single sign-on"],
        security,
        request: { params },
        responses: { 200: settings, ...errors, 404: notSetUp },
      }),
      async (c) =>
        c.json(
          await sso.remove(
            c.req.valid("param").organizationId,
            user(c),
            c.req.raw.headers,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: `${path}/verify-domain`,
        tags: ["Single sign-on"],
        security,
        request: { params },
        responses: {
          200: settings,
          ...errors,
          404: notSetUp,
          409: {
            description: "The TXT record isn't there yet",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) =>
        c.json(
          await sso.verifyDomain(
            c.req.valid("param").organizationId,
            user(c),
            c.req.raw.headers,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "put",
        path: `${path}/require`,
        tags: ["Single sign-on"],
        security,
        request: {
          params,
          body: { content: json(ssoRequireInputSchema), required: true },
        },
        responses: {
          200: settings,
          ...errors,
          404: notSetUp,
          409: {
            description: "The domain isn't verified yet",
            content: json(errorResponseSchema),
          },
        },
      }),
      async (c) =>
        c.json(
          await sso.setRequired(
            c.req.valid("param").organizationId,
            user(c),
            c.req.valid("json").required,
          ),
          200,
        ),
    );
}
