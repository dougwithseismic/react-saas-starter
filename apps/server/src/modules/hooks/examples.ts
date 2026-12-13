import { count, desc, gte, schema } from "@repo/db";
import { z } from "zod";
import {
  type AppRoutes,
  appRoute,
  defineTool,
  json,
  meterUsage,
  requireEntitlement,
} from "./index.js";

/**
 * Reference app route & tool examples used by Core tests so buyers can freely
 * replace or empty `apps/server/src/app/index.ts` without breaking Core tests.
 */
export const hello: AppRoutes = (routes) =>
  routes.openapi(
    appRoute({
      method: "get",
      path: "/hello",
      middleware: [
        requireEntitlement("apiAccess"),
        meterUsage("apiCalls"),
      ] as const,
      request: { query: z.object({ name: z.string().max(60).optional() }) },
      responses: {
        200: {
          description: "A greeting for the signed-in member",
          content: json(z.object({ message: z.string() })),
        },
      },
    }),
    (c) =>
      c.json(
        { message: `Hello ${c.req.valid("query").name ?? c.var.user.name}` },
        200,
      ),
  );

export const recentSignUps = defineTool({
  name: "app_recent_sign_ups",
  title: "List recent sign-ups",
  description:
    "The people who signed up in the last few days (7 unless `days` says), newest first, up to 50: name, email and when, with the total.",
  audience: "admin",
  input: z
    .object({
      days: z.number().int().min(1).max(31).default(7).describe("Days back"),
    })
    .strict(),
  annotations: { readOnlyHint: true, destructiveHint: false },
  async run({ days }, ctx) {
    const since = new Date(Date.now() - days * 24 * 60 * 60_000);
    const joined = gte(schema.user.createdAt, since);
    const [people, [total]] = await Promise.all([
      ctx.db
        .select({
          name: schema.user.name,
          email: schema.user.email,
          at: schema.user.createdAt,
        })
        .from(schema.user)
        .where(joined)
        .orderBy(desc(schema.user.createdAt))
        .limit(50),
      ctx.db.select({ count: count() }).from(schema.user).where(joined),
    ]);
    return { days, total: total?.count ?? 0, people };
  },
});
