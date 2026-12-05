/*
 * Segments of people (PRD 123, part B): Admin → Automations → Segments.
 * Admins write; read-only accounts read (a segment is rules, not people,
 * and its count is numbers); every write is recorded in the audit log
 * (audit/actions.ts).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  peopleSegmentCountSchema,
  peopleSegmentInputSchema,
  peopleSegmentListSchema,
  peopleSegmentRulesSchema,
  peopleSegmentSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { addressBlock } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { PeopleSegments } from "./segments.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const missing = { 404: errorResponse("That segment doesn't exist") };
const tags = ["Admin"];
const segmentParam = z.object({ segmentId: z.string().min(1).max(100) });

export function peopleSegmentRoutes(auth: Auth, segments: PeopleSegments) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/automations/segments", requireAdmin(auth));
  app.use("/admin/automations/segments/*", requireAdmin(auth));
  // A count reads every subscriber and account, and read-only accounts
  // (the demo login) can ask for one.
  app.use(
    "/admin/automations/segments/count",
    rateLimit({ limit: 30, windowMs: 60_000, key: addressBlock }),
  );
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/segments",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every segment of people with its rules and what uses it (automations, and posts not sent yet), and the editor's choices (plans, products, tags)",
            content: json(peopleSegmentListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await segments.list(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/automations/segments",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(peopleSegmentInputSchema) },
        },
        responses: {
          201: {
            description: "Makes a segment of people",
            content: json(peopleSegmentSchema),
          },
          400: errorResponse("The segment isn't valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await segments.create(c.get("session").user.id, c.req.valid("json")),
          201,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/segments/count",
        tags,
        security: signedIn,
        request: { query: z.object({ rules: z.string().min(2).max(10_000) }) },
        responses: {
          200: {
            description:
              "How many confirmed subscribers, and how many accounts with a confirmed address, the rules (JSON) match now",
            content: json(peopleSegmentCountSchema),
          },
          400: errorResponse("The rules aren't valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        let rules: z.infer<typeof peopleSegmentRulesSchema>;
        try {
          rules = peopleSegmentRulesSchema.parse(
            JSON.parse(c.req.valid("query").rules),
          );
        } catch {
          throw new HTTPException(400, { message: "The rules aren't valid" });
        }
        return c.json(await segments.count(rules), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/automations/segments/{segmentId}",
        tags,
        security: signedIn,
        request: { params: segmentParam },
        responses: {
          200: {
            description: "A segment with its rules and what uses it",
            content: json(peopleSegmentSchema),
          },
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(await segments.segment(c.req.valid("param").segmentId), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/automations/segments/{segmentId}",
        tags,
        security: signedIn,
        request: {
          params: segmentParam,
          body: { required: true, content: json(peopleSegmentInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves a segment. Sends and automations read its rules when they check it, so the change counts from their next check.",
            content: json(peopleSegmentSchema),
          },
          400: errorResponse("The segment isn't valid"),
          409: errorResponse("Someone saved it since `baseUpdatedAt`"),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) =>
        c.json(
          await segments.update(
            c.get("session").user.id,
            c.req.valid("param").segmentId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/automations/segments/{segmentId}",
        tags,
        security: signedIn,
        request: { params: segmentParam },
        responses: {
          204: {
            description:
              "Deletes a segment that no automation and no unsent post uses",
          },
          409: errorResponse("Something uses it"),
          ...adminErrors,
          ...missing,
        },
      }),
      async (c) => {
        await segments.remove(c.req.valid("param").segmentId);
        return c.body(null, 204);
      },
    );
}
