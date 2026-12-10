/*
 * Events' routes (PRD 102, part B): the calendar and an event's page for
 * members, their answers, calendar files and a private feed; Admin →
 * Community → Events for admins (audit/actions.ts records each write).
 * A read-only account reads events masked and can't answer or subscribe
 * (middleware/read-only.ts refuses its writes).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  adminCommunityEventSchema,
  adminCommunityEventsSchema,
  attendeeFiltersSchema,
  communityCalendarFeedSchema,
  communityEventAttendeesSchema,
  communityEventEditSchema,
  communityEventInputSchema,
  communityEventSchema,
  communityEventsSchema,
  eventCancelInputSchema,
  eventReplayInputSchema,
  eventScopeInputSchema,
  rsvpInputSchema,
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
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { attendeesCsv } from "./attendees-csv.js";
import type { CommunityEventsService, TicketsCancelled } from "./events.js";
import { communityEventsView } from "./privacy.js";
import { requestScope } from "./routes.js";
import type { Community } from "./service.js";

const tags = ["Community"];
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const feedParams = z.object({ token: z.string().min(20).max(200) });
const ok = z.object({ ok: z.literal(true) });
const calendar = {
  "text/calendar": { schema: { type: "string" as const } },
};
const memberErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "This account can't do that here: a read-only account or a space it can't read",
  ),
  404: errorResponse("Not here, or in a space this account can't read"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

export function communityEventRoutes(
  auth: Auth,
  community: Pick<Community, "scopeFor">,
  events: CommunityEventsService,
  /** A cancelled date's tickets (PRD 147, part B2b): told, maybe refunded. */
  ticketsCancelled?: TicketsCancelled,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/community/events", requireAdmin(auth));
  app.use("/admin/community/events/*", requireAdmin(auth));
  // Answers and feed addresses, per member and server: plenty for
  // changing one's mind, not for a script.
  const answers = fixedWindow({ limit: 60, windowMs: 10 * 60_000 });

  const scopeOf = (c: Context<AppEnv>) => requestScope(c, auth, community);
  const view = (c: Context<AppEnv>) => communityEventsView(privacyOf(c));
  function spend(c: Context<AppEnv>, userId: string | undefined) {
    if (!userId) return;
    const taken = answers.take(userId);
    if (taken.ok) return;
    c.header("Retry-After", String(taken.retryAfter));
    throw new HTTPException(429, {
      message: "That's a lot at once. Wait a few minutes and try again.",
    });
  }
  const calendarHeaders = (filename: string) => ({
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;

  return (
    app
      /* Members ------------------------------------------------------- */
      .openapi(
        createRoute({
          method: "get",
          path: "/community/events",
          tags,
          responses: {
            200: {
              description:
                "The events in spaces this visitor can read: what's on and coming up (soonest first), then the last 50 past. Counts are real answers.",
              content: json(communityEventsSchema),
            },
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(view(c).list(await events.list(scope)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/events/{eventId}",
          tags,
          request: { params: eventParams },
          responses: {
            200: {
              description:
                "One event: when, where, the host, the answers so far and this member's own. The meeting's link is here for who's going, the host and moderators from 15 minutes before the start.",
              content: json(communityEventSchema),
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          const found = await events.event(scope, c.req.valid("param").eventId);
          return c.json(view(c).event(found), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/community/events/{eventId}/rsvp",
          tags,
          security: signedIn,
          request: {
            params: eventParams,
            body: { content: json(rsvpInputSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Answers going, maybe or can't go, for this date or (`forSeries`) every date of its series still to come and the ones it makes later. \"Going\" when it's full joins the waitlist, and a place that opens goes to the next in line.",
              content: json(communityEventSchema),
            },
            ...memberErrors,
            409: errorResponse(
              "It's cancelled, over, not published, or (for a series) doesn't repeat",
            ),
            429: errorResponse("Too many answers at once"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          spend(c, scope.person?.id);
          return c.json(
            await events.rsvp(
              scope,
              c.req.valid("param").eventId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/events/{eventId}/ics",
          tags,
          request: { params: eventParams },
          responses: {
            200: {
              description:
                "The event as a calendar file (.ics), without the meeting's link.",
              content: calendar,
            },
            ...memberErrors,
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          const file = await events.ics(scope, c.req.valid("param").eventId);
          return c.body(file, 200, calendarHeaders("event.ics")) as never;
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/community/calendar",
          tags,
          security: signedIn,
          request: {
            body: {
              content: json(
                z.strictObject({ reset: z.boolean().default(false) }),
              ),
              required: true,
            },
          },
          responses: {
            200: {
              description:
                "This member's private calendar feed address, made the first time. `reset` makes a new one and stops the old one working.",
              content: json(communityCalendarFeedSchema),
            },
            ...memberErrors,
            429: errorResponse("Too many at once"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          spend(c, scope.person?.id);
          const { reset } = c.req.valid("json");
          return c.json(await events.feed(scope, { reset }), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/community/calendar/{token}",
          tags,
          request: { params: feedParams },
          responses: {
            200: {
              description:
                "A member's calendar feed, by its private address: the events they answered, coming up and from the last 60 days, in spaces they can still read. For calendar apps to subscribe to.",
              content: calendar,
            },
            404: errorResponse("Not a feed address, or one that was reset"),
          },
        }),
        async (c) => {
          const file = await events.feedFile(c.req.valid("param").token);
          if (file === null)
            throw new HTTPException(404, {
              message: "There's no calendar at this address",
            });
          return c.body(file, 200, {
            ...calendarHeaders("events.ics"),
            "Content-Disposition": 'inline; filename="events.ics"',
          }) as never;
        },
      )

      /* Admin → Community → Events ------------------------------------ */
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/community/events",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every event, latest first, with who can host, the courses a replay can go to and the site's time zone.",
              content: json(adminCommunityEventsSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(view(c).adminList(await events.admin(scope)), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/events",
          tags,
          security: signedIn,
          request: {
            body: { content: json(communityEventInputSchema), required: true },
          },
          responses: {
            201: {
              description: "Adds an event, published or as a draft.",
              content: json(adminCommunityEventSchema),
            },
            ...adminErrors,
            400: errorResponse("A space or host that isn't here"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            await events.create(scope, actor(c), c.req.valid("json")),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/community/events/{eventId}",
          tags,
          security: signedIn,
          request: {
            params: eventParams,
            body: { content: json(communityEventEditSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Changes an event: this date, or (`applyTo: following`) this date and every later one in its series that hasn't started, which can also move the series' last day (`repeatUntil`). A new start tells everyone who answered; more places fill from the waitlist.",
              content: json(adminCommunityEventSchema),
            },
            ...adminErrors,
            400: errorResponse(
              "A change that leaves the event wrong, or a series change for an event that doesn't repeat",
            ),
            404: errorResponse("That event isn't here any more"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            await events.update(
              scope,
              c.req.valid("param").eventId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/events/{eventId}/cancel",
          tags,
          security: signedIn,
          request: { params: eventParams, query: eventCancelInputSchema },
          responses: {
            200: {
              description:
                "Cancels an event (or, `applyTo=following`, it and every later date in its series, which then makes no more): it stays listed as cancelled, and everyone who answered is told, and everyone holding a ticket. `refundTickets=true` refunds every paid ticket order in full through Stripe.",
              content: json(adminCommunityEventSchema),
            },
            ...adminErrors,
            404: errorResponse("That event isn't here any more"),
            409: errorResponse("Already cancelled"),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            await events.cancel(
              scope,
              c.req.valid("param").eventId,
              c.req.valid("query"),
              { ticketsCancelled },
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/community/events/{eventId}",
          tags,
          security: signedIn,
          request: { params: eventParams, query: eventScopeInputSchema },
          responses: {
            200: {
              description:
                "Deletes an event, its answers and its notices (or, `applyTo=following`, it and every later date in its series, which then makes no more).",
              content: json(ok),
            },
            ...adminErrors,
            404: errorResponse("That event isn't here any more"),
            409: errorResponse(
              "People answered it (or a later date) and it's still to come: cancel it first",
            ),
          },
        }),
        async (c) => {
          await events.remove(
            c.req.valid("param").eventId,
            c.req.valid("query"),
          );
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/community/events/{eventId}/attendees",
          tags,
          security: signedIn,
          request: { params: eventParams },
          responses: {
            200: {
              description:
                "Who answered what: going, then the waitlist in order, maybe and can't go.",
              content: json(communityEventAttendeesSchema),
            },
            ...adminErrors,
            404: errorResponse("That event isn't here any more"),
          },
        }),
        async (c) => {
          return c.json(
            view(c).attendees(
              await events.attendees(c.req.valid("param").eventId),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/community/events/{eventId}/attendees.csv",
          tags,
          security: signedIn,
          request: { params: eventParams, query: attendeeFiltersSchema },
          responses: {
            200: {
              description:
                "The attendee list as CSV, filtered like the People tab: name, email, answer, ticket tier and door code, when they came and who let them in, door sales, and each question's answer. Refused to a read-only account.",
              content: { "text/csv": { schema: z.string() } },
            },
            ...adminErrors,
            404: errorResponse("That event isn't here any more"),
          },
        }),
        async (c) => {
          const { eventId } = c.req.valid("param");
          const found = view(c).attendees(await events.attendees(eventId));
          c.header("content-type", "text/csv; charset=utf-8");
          c.header(
            "content-disposition",
            'attachment; filename="attendees.csv"',
          );
          c.header("cache-control", "no-store");
          return c.body(attendeesCsv(found, c.req.valid("query")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/community/events/{eventId}/replay",
          tags,
          security: signedIn,
          request: {
            params: eventParams,
            body: { content: json(eventReplayInputSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Turns an ended event's recording into a published lesson at the end of a course's module (the video, then the notes and the chat's summary). The event then links to it.",
              content: json(adminCommunityEventSchema),
            },
            ...adminErrors,
            404: errorResponse("That event or module isn't here"),
            409: errorResponse(
              "Not ended yet, no recording, or its replay is already a lesson",
            ),
          },
        }),
        async (c) => {
          const scope = await scopeOf(c);
          return c.json(
            await events.replay(
              scope,
              actor(c),
              c.req.valid("param").eventId,
              c.req.valid("json"),
            ),
            200,
          );
        },
      )
  );
}
