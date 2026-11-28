import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { demoAccountResponseSchema, isReadOnly } from "@repo/contracts";
import { type Database, schema, sql } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { AppEnv } from "../../lib/context.js";

// The sign-in page's demo login. Both variables must be set and the account
// must be a viewer, so a mistyped email or a promoted account shows nothing.
export function demoRoutes(db: Database, env: Environment) {
  return new OpenAPIHono<AppEnv>().openapi(
    createRoute({
      method: "get",
      path: "/demo-account",
      tags: ["Account"],
      responses: {
        200: {
          description:
            "The shared read-only demo login from DEMO_EMAIL and DEMO_PASSWORD, or null when there is none or the account isn't a viewer. Public.",
          content: {
            "application/json": { schema: demoAccountResponseSchema },
          },
        },
      },
    }),
    async (c) => {
      c.header("Cache-Control", "no-store");
      const email = env.DEMO_EMAIL;
      const password = env.DEMO_PASSWORD;
      if (!email || !password) return c.json({ account: null }, 200);
      const [row] = await db
        .select({ role: schema.user.role })
        .from(schema.user)
        .where(sql`lower(${schema.user.email}) = lower(${email})`)
        .limit(1);
      return c.json(
        { account: isReadOnly(row?.role) ? { email, password } : null },
        200,
      );
    },
  );
}
