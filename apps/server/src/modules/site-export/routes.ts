/*
 * Export what you own (PRD 134, part A): GET /api/admin/exports/{kind} for
 * the site's orders, customers, students and members, each a CSV download.
 * Admins only: they hold customers' names and addresses. `requireAdmin`
 * refuses anyone signed out (401) and a content editor (403: they reach
 * only the routes content-editor.ts lists), and the read-only demo is
 * refused by `readOnlyAccounts` before it gets here, since the four are in
 * `csvExports.people`. Reading changes nothing, so nothing is audited, as
 * with the other exports. See service.ts for what's in each file.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type SiteExportKind,
  siteExportFileName,
  siteExportKinds,
  siteExportPaths,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, signedIn } from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { SiteExport } from "./service.js";

const tags = ["Admin: Exports"];
const errors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can export the site's people and orders"),
};
const described: Record<SiteExportKind, string> = {
  orders:
    "A row per line of every paid order (refunded since or not), newest first: the order, its buyer, the line, the order's total and refunds in its own currency, discount codes and fulfilment",
  customers:
    "A row per buyer email and currency across paid orders: their latest name, orders, spent, refunded, first and last order, and whether the address has an account",
  students:
    "A row per enrolment across every course: the student, how they got in, lessons completed of the course's published lessons, when last active, completed and certified",
  members:
    "A row per person who has posted, replied, reacted or visited the community: their handle, level, points, live posts and replies, first and last visit, and whether they're banned",
};

/** The route's path under the /api mount. */
const routeOf = (kind: SiteExportKind) =>
  siteExportPaths[kind].replace(/^\/api/, "");

export function siteExportRoutes(auth: Auth, exports: SiteExport) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  for (const kind of siteExportKinds) {
    const path = routeOf(kind);
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });
    app.use(path, requireAdmin(auth));
    app.openapi(
      createRoute({
        method: "get",
        path,
        tags,
        security: signedIn,
        responses: {
          200: {
            description: described[kind],
            content: { "text/csv": { schema: z.string() } },
          },
          ...errors,
        },
      }),
      async (c) => {
        const body = await exports.csv(kind);
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          `attachment; filename="${siteExportFileName(kind, new Date())}"`,
        );
        return c.body(body, 200);
      },
    );
  }
  return app;
}
