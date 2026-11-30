import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { organizationLogoSchema } from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { authenticated } from "../../middleware/authenticated.js";
import type { Auth } from "../auth/auth.js";
import type { OrganizationLogos } from "./logo.js";

const tags = ["Organisations"];
const params = z.object({ organizationId: z.string().min(1).max(200) });
const path = "/organizations/{organizationId}/logo";
const saved = {
  description: "The organisation's logo address, or null for initials",
  content: json(organizationLogoSchema),
};
const errors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Not an owner or admin of the organisation"),
};

/** Organisation logos (PRD 90): set by owners and admins, shown to anyone. */
export function organizationRoutes(auth: Auth, logos: OrganizationLogos) {
  const routes = new OpenAPIHono<AppEnv>({ defaultHook: invalidRequest() });
  routes.use("/organizations/:organizationId/logo", authenticated(auth));
  const user = (c: { get: (key: "session") => { user: { id: string } } }) =>
    c.get("session").user.id;
  return routes
    .openapi(
      createRoute({
        method: "put",
        path,
        tags,
        security: signedIn,
        request: {
          params,
          body: {
            required: true,
            content: {
              "application/octet-stream": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
        },
        responses: {
          200: saved,
          ...errors,
          413: errorResponse("Larger than 900 KB"),
          415: errorResponse("Not a PNG, JPEG, WebP, GIF or AVIF image"),
          422: errorResponse("An image that couldn't be read"),
          503: errorResponse("Media storage isn't set up"),
        },
      }),
      async (c) => {
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        return c.json(
          await logos.save(
            c.req.valid("param").organizationId,
            user(c),
            c.req.raw.headers,
            bytes,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path,
        tags,
        security: signedIn,
        request: { params },
        responses: { 200: saved, ...errors },
      }),
      async (c) =>
        c.json(
          await logos.remove(
            c.req.valid("param").organizationId,
            user(c),
            c.req.raw.headers,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/organization-logos/{asset}/{file}",
        tags,
        request: {
          params: z.object({
            asset: z.string().regex(/^[0-9a-f]{32}$/),
            file: z.string().regex(/^[0-9a-f]{8}\.webp$/),
          }),
        },
        responses: {
          200: {
            description:
              "An organisation's logo, a 256 px square WebP, cached for a year (each upload has a new address)",
            content: {
              "image/webp": {
                schema: { type: "string" as const, format: "binary" },
              },
            },
          },
          404: errorResponse("No such logo"),
        },
      }),
      async (c) => {
        const { asset, file } = c.req.valid("param");
        const body = await logos.read(asset, file.replace(/\.webp$/, ""));
        if (!body)
          return c.json(
            {
              error: {
                code: "NOT_FOUND",
                message: "No such logo",
                requestId: c.get("requestId"),
              },
            },
            404,
          );
        return c.body(body, 200, {
          "Content-Type": "image/webp",
          "Cache-Control": "public, max-age=31536000, immutable",
        });
      },
    );
}
