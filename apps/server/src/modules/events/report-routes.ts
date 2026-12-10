/*
 * Event reports (PRD 147, part C3): an event's report and its CSV, and the
 * report across events for Admin → Analytics → Events. Admins and viewers
 * read them alike: they hold counts and money, never a buyer.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  eventReportSchema,
  eventsReportSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import { type EventReports, eventReportCsv } from "./reports.js";

const tags = ["Events"];
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const missing = () =>
  new HTTPException(404, { message: "That event isn't here any more" });

export function eventReportRoutes(auth: Auth, reports: EventReports) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/community/events/:eventId/report", requireAdmin(auth));
  app.use("/admin/community/events/:eventId/report.csv", requireAdmin(auth));
  app.use("/admin/analytics/events", requireAdmin(auth));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/events/{eventId}/report",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "An event's sales (PRD 147, part C3): tickets sold by tier and by day (in the event's time zone), revenue (what buyers paid for tickets and booking fees, less refunds), discount codes and the group discount, door sales, where buyers came from by UTM source, referrer or first visit, UTM campaigns, and the check-in rate with no-shows once it has ended. Counts and money only.",
            content: json(eventReportSchema),
          },
          ...adminErrors,
          404: errorResponse("That event isn't here any more"),
        },
      }),
      async (c) => {
        const found = await reports.report(c.req.valid("param").eventId);
        if (!found) throw missing();
        return c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/community/events/{eventId}/report.csv",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "The event's report as CSV, a row per total, tier, day, discount, source, campaign and check-in figure, amounts as decimals in the store's currency. No buyer is in it.",
            content: { "text/csv": { schema: z.string() } },
          },
          ...adminErrors,
          404: errorResponse("That event isn't here any more"),
        },
      }),
      async (c) => {
        const found = await reports.report(c.req.valid("param").eventId);
        if (!found) throw missing();
        c.header("content-type", "text/csv; charset=utf-8");
        c.header(
          "content-disposition",
          'attachment; filename="event-report.csv"',
        );
        c.header("cache-control", "no-store");
        return c.body(eventReportCsv(found), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/events",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
          }),
        },
        responses: {
          200: {
            description:
              "Ticket sales across events over the last 7, 30 or 90 UTC days (PRD 147, part C3): the tickets sold in the window and their revenue by day, discounts, sources and campaigns; the check-in rate and no-shows of the events that ended in it; and a row per event that sold or took place in it, with its whole check-in. Counts and money only.",
            content: json(eventsReportSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(await reports.across(days), 200);
      },
    );
}
