/*
 * Events for agents (PRD 147, part C3): an event drafted and published,
 * its sales report (or every event's over a window) and its attendees.
 * They go through Admin → Events' own services, so an agent's event is
 * the same as one made by hand. Like every write tool, create_event and
 * publish_event are off until an admin turns them on in Admin → Agent
 * tools (on, or on with approval), and the read-only demo account can't
 * call them. The readers it can: the report holds counts and money, and
 * attendees come back with their names, emails, door codes and answers
 * masked, as on the event's People tab.
 */
import {
  attendeeFiltersSchema,
  attendeeMatches,
  eventChangeScopes,
  eventDraftInputSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import type { CommunityEventsService } from "../community/events.js";
import { communityEventsView } from "../community/privacy.js";
import type { Community } from "../community/service.js";
import type { EventReports } from "../events/reports.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;

/** The most attendees one call lists; the rest are counted. */
export const attendeesShown = 500;

const eventField = z
  .string()
  .min(1)
  .max(100)
  .describe("The event's id, from create_event or Admin → Events");

const publishInputSchema = z
  .object({
    event: eventField,
    applyTo: z
      .enum(eventChangeScopes)
      .default("this")
      .describe(
        "For a repeating event: this date, or this date and every later one",
      ),
  })
  .strict();

const reportInputSchema = z
  .object({
    event: eventField
      .optional()
      .describe(
        "One event's id for its whole report; leave it out for every event over `days`",
      ),
    days: z
      .union([z.literal(7), z.literal(30), z.literal(90)])
      .default(30)
      .describe("Without an event: the last 7, 30 or 90 days"),
  })
  .strict();

const attendeesInputSchema = attendeeFiltersSchema
  .extend({ event: eventField })
  .strict();

/** Turns the events service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404
          ? "NOT_FOUND"
          : error.status === 409
            ? "CONFLICT"
            : error.status === 403
              ? "FORBIDDEN"
              : "INVALID_INPUT",
        error.message,
        error.status === 404 || error.status === 409 || error.status === 403
          ? error.status
          : 400,
      );
    throw error;
  }
}

/** An event's own page once it's published; a space's event is in its space. */
function addressOf(event: { audience: string; slug: string | null }) {
  return event.audience !== "space" && event.slug
    ? `/events/${event.slug}`
    : null;
}

export function eventTools({
  community,
  events,
  reports,
}: {
  community?: Pick<Community, "scopeFor">;
  events?: Pick<CommunityEventsService, "create" | "update" | "attendees">;
  reports?: Pick<EventReports, "report" | "across">;
}): AgentTool[] {
  const services = () => {
    if (!community || !events)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Events aren't available here",
        503,
      );
    return { community, events };
  };
  const scopeOf = (user: {
    id: string;
    name: string;
    email: string;
    role?: string | null;
  }) =>
    services().community.scopeFor({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role ?? "user",
    });
  return [
    defineTool({
      name: "create_event",
      title: "Draft an event",
      description:
        "Drafts an event for an admin to check in Admin → Events; nobody sees it until it's published (by them, or with publish_event). It's for anyone by default (listed on /events), unlisted, or one space's members (give the space's address). Give a title, start and end (ISO 8601 with an offset), the IANA time zone it's in, and a place: online (a meeting link, shown to who's going 15 minutes before, or a stream's link), in person (an address) or hybrid. Optional: a summary, a Markdown description, hosts, an agenda, questions and answers, a capacity and a refund policy. Tickets and their prices are set on the event's Tickets tab.",
      audience: "admin",
      input: eventDraftInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      async handler(input, { session, auditAlso }) {
        const { audience, space: spaceSlug, slug, ...rest } = input;
        const scope = await scopeOf(session.user);
        const space = spaceSlug ? scope.bySlug.get(spaceSlug) : undefined;
        if (spaceSlug && !space)
          throw new AgentToolFailure(
            "NOT_FOUND",
            `There's no space at ${spaceSlug}`,
            404,
          );
        const made = await asTool(() =>
          services().events.create(scope, session.user.id, {
            ...rest,
            audience,
            spaceId: space?.row.id ?? null,
            slug: slug ?? null,
            published: false,
          }),
        );
        auditAlso({
          action: "community.event_created",
          targetType: "community_event",
          targetId: made.id,
          targetLabel: made.title,
        });
        return {
          id: made.id,
          title: made.title,
          audience: made.audience,
          startsAt: made.startsAt,
          endsAt: made.endsAt,
          address: addressOf(made),
          status: "draft",
          review: `/admin/events/${made.id}`,
        };
      },
    }),
    defineTool({
      name: "publish_event",
      title: "Publish an event",
      description:
        "Publishes a drafted event, as Publish in Admin → Events does: an event for anyone shows on /events (an unlisted one only to people with its link), and a space's event in its space. Publishing one that's already published changes nothing. Its tickets go on sale as their tiers say.",
      audience: "admin",
      input: publishInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      async handler(input, { session, auditAlso }) {
        const scope = await scopeOf(session.user);
        const saved = await asTool(() =>
          services().events.update(scope, input.event, {
            published: true,
            applyTo: input.applyTo,
          }),
        );
        auditAlso({
          action: "community.event_updated",
          targetType: "community_event",
          targetId: saved.id,
          targetLabel: saved.title,
          details: { published: true },
        });
        return {
          id: saved.id,
          title: saved.title,
          startsAt: saved.startsAt,
          status: saved.cancelledAt ? "cancelled" : "published",
          address: addressOf(saved),
          review: `/admin/events/${saved.id}`,
        };
      },
    }),
    defineTool({
      name: "get_event_report",
      title: "Read an event's sales report",
      description:
        "An event's report, as its Report tab shows it: tickets sold, orders and revenue (what buyers paid for tickets and fees, less refunds, in minor units of `currency`), by ticket tier and by day in the event's time zone; discount codes and the group discount with the money taken off; where buyers came from (UTM source, referring site, first visit, direct or at the door) and UTM campaigns; and the check-in rate, with no-shows once it has ended. Without an event, the same over the last 7, 30 or 90 days across every event, with a row per event. Counts and money only, never a buyer.",
      audience: "admin",
      input: reportInputSchema,
      annotations: readOnly,
      async handler(input) {
        if (!reports)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Event reports aren't available here",
            503,
          );
        if (!input.event) return reports.across(input.days);
        const report = await reports.report(input.event);
        if (!report)
          throw new AgentToolFailure(
            "NOT_FOUND",
            "That event isn't here any more",
            404,
          );
        return report;
      },
    }),
    defineTool({
      name: "list_event_attendees",
      title: "List an event's attendees",
      description: `Who's coming to an event, as its People tab lists them: a row per ticket (its tier, door code, answers to the event's questions, and when it was checked in and by whom), registration or member's answer (going, waitlist, maybe, not), with what each said after the event. Filter by a name, email or door code (q), a ticket tier, or whether they're in (in: yes or no). At most ${attendeesShown} rows; \`total\` counts every match.`,
      audience: "admin",
      input: attendeesInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const { event, ...filters } = input;
        const found = communityEventsView(privacyFor(session.user)).attendees(
          await asTool(() => services().events.attendees(event)),
        );
        const matching = found.attendees.filter((row) =>
          attendeeMatches(row, filters),
        );
        return {
          total: matching.length,
          attendees: matching.slice(0, attendeesShown),
        };
      },
    }),
  ];
}
