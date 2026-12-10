/*
 * Events' public routes (PRD 147, part A): the list and an event, free
 * registration without an account, a registration's own page by its
 * signed link (and cancelling it there), and a calendar file. The pages
 * API's hook draws /events and /events/<slug> with the `events/…` system
 * pages. Admin → Events is the community's admin routes
 * (/api/admin/community/events). Tickets (part B): an event's tiers on
 * its page, buying them, each ticket's page and QR code by its signed
 * link, and the Tickets tab's tiers (/api/admin/events/{eventId}/tickets).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type AdminEventTickets,
  adminEventTicketsSchema,
  eventDesignChoiceSchema,
  eventDesignChosenSchema,
  eventDesignCreateSchema,
  eventDesignDeletedSchema,
  eventDesignListSchema,
  eventDesignMadeSchema,
  eventDesignRenameSchema,
  eventPageSlugList,
  eventPageSlugs,
  eventPagesStatusSchema,
  eventPreviewSchema,
  eventRegisteredSchema,
  eventRegisterResultSchema,
  eventRegistrationInputSchema,
  eventRegistrationSchema,
  eventsAddress,
  eventsListSchema,
  eventsQuerySchema,
  eventTicketsInputSchema,
  eventTicketsSchema,
  opensAdmin,
  publicEventSchema,
  publicTicketSchema,
  type SiteEvents,
  ticketCancelSchema,
  ticketCheckoutInputSchema,
  ticketCheckoutSchema,
  ticketDecisionSchema,
  ticketEditInputSchema,
  ticketRefundAllSchema,
  ticketTransferInputSchema,
  ticketTransferSchema,
  ticketWaitlistInputSchema,
  ticketWaitlistSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow, rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { communityEventsView } from "../community/privacy.js";
import type { Pages } from "../pages/service.js";
import {
  checkoutVisitorOf,
  pageWithoutQuery,
} from "../store/checkout-visitor.js";
import type { DesignPages } from "./designs.js";
import type { Events } from "./service.js";

const tags = ["Events"];
const slugParams = z.object({
  slug: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
});
const tokenParams = z.object({ token: z.string().min(20).max(200) });
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const designParams = z.object({ designId: z.string().min(1).max(100) });
const notFound = errorResponse("No such event, or it isn't published");
const noRegistration = errorResponse(
  "That link isn't a registration, or it's gone",
);

/**
 * The Tickets tab as its caller may see it: people waiting for a yes and
 * on the waitlist are masked for a read-only account.
 */
function masked(
  c: Context<AppEnv>,
  view: AdminEventTickets,
): AdminEventTickets {
  const privacy = privacyOf(c);
  if (!privacy.masks) return view;
  return {
    ...view,
    requests: view.requests.map((request) => ({
      ...privacy.person(request),
      tickets: request.tickets.map((ticket) => ({
        ...ticket,
        name: privacy.name(ticket.name),
      })),
    })),
    waitlist: view.waitlist.map((waiter) => privacy.person(waiter)),
  };
}

async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  return opensAdmin(session?.user.role);
}
async function viewerOf(c: Context<AppEnv>, auth: Auth) {
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  return session
    ? {
        id: session.user.id,
        email: session.user.email,
        emailVerified: session.user.emailVerified,
      }
    : null;
}

/**
 * The pages API's hook: what an events address shows, or null when the
 * address isn't one. A draft is an admin's preview, kept by no one. An
 * event's page is drawn with its design (PRD 155, part C): its own, else
 * the default, else the Event page.
 */
export function eventPages(
  events: Pick<Events, "list" | "page" | "designs">,
  auth: Auth,
) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    path: string;
    private: boolean;
    events: SiteEvents;
  } | null> => {
    const at = eventsAddress(path);
    if (!at) return null;
    // /events comes with its unfiltered list: the page is cached by its
    // path, and a filtered list is the block's own query.
    if (at.kind === "list")
      return {
        slug: eventPageSlugs.list,
        path: "/events",
        private: false,
        events: { kind: "list", list: await events.list() },
      };
    const [shown, design] = await Promise.all([
      events.page(at.slug, { admin: () => seesDrafts(c, auth) }),
      events.designs.pageFor(at.slug),
    ]);
    return {
      slug: design,
      path: `/events/${at.slug}`,
      private: shown.preview,
      events: shown,
    };
  };
}

/**
 * The server renderer's hook: an admin opening a draft event gets the
 * shell, which loads it with their cookies.
 */
export function eventOpens(events: Pick<Events, "hidden">, auth: Auth) {
  return async (path: string, c: Context<AppEnv>) => {
    const at = eventsAddress(path);
    if (at?.kind !== "event" || !c.req.header("cookie")) return false;
    if (!(await events.hidden(at.slug))) return false;
    return seesDrafts(c, auth);
  };
}

export function eventRoutes(
  auth: Auth,
  events: Events,
  pages: Pick<Pages, "installTemplate"> & DesignPages,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/event-pages", requireAdmin(auth));
  app.use("/admin/event-pages/*", requireAdmin(auth));
  app.use("/admin/event-designs", requireAdmin(auth));
  app.use("/admin/event-designs/*", requireAdmin(auth));
  app.use("/admin/events/*", requireAdmin(auth));
  const pagesStatus = async () => {
    const live = await events.livePages();
    return {
      event: live.has(eventPageSlugs.event),
      list: live.has(eventPageSlugs.list),
    };
  };
  // Registrations per address in ten minutes: plenty for a household, not
  // for a script.
  app.use(
    "/events/:slug/register",
    rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 }),
  );
  app.use(
    "/event-registrations/*",
    rateLimit({ limit: 60, windowMs: 10 * 60 * 1000 }),
  );
  // Ticket checkouts (part B) per address in ten minutes, and tickets read.
  app.use(
    "/events/:slug/checkout",
    rateLimit({ limit: 20, windowMs: 10 * 60 * 1000 }),
  );
  app.use("/tickets/*", rateLimit({ limit: 120, windowMs: 10 * 60 * 1000 }));
  // Waitlist sign-ups (part B2b) per address: a few, not a script filling
  // a line with made-up addresses that each get an email.
  app.use(
    "/events/:slug/tickets/waitlist",
    rateLimit({ limit: 5, windowMs: 60 * 60 * 1000 }),
  );
  // A holder's changes (part B2a), per address and per link: a name
  // fixed or a ticket passed on now and then, not a script sending "X
  // passed you a ticket" emails to any address. An address gets enough to
  // name a large group booking's tickets and pass a few on.
  const ticketBudgets = {
    writes: fixedWindow({ limit: 60, windowMs: 10 * 60_000 }),
    transfers: fixedWindow({ limit: 10, windowMs: 60 * 60_000 }),
    ticketWrites: fixedWindow({ limit: 10, windowMs: 60 * 60_000 }),
    ticketTransfers: fixedWindow({ limit: 3, windowMs: 24 * 60 * 60_000 }),
  };
  const ticketChange = (method: string, transfer = false) =>
    createMiddleware(async (c, next) => {
      if (c.req.method !== method) return next();
      const address = c.req.header(CLIENT_IP_HEADER) ?? "unknown";
      // The whole link, not the ticket's id: passing a ticket on gives the
      // new holder a new link, so whoever held the old one can't spend the
      // new holder's budget from it, and a made-up link only spends its own.
      const ticket = c.req.param("token") ?? "";
      const checks: [keyof typeof ticketBudgets, string][] = [
        ["writes", address],
        ["ticketWrites", ticket],
        ...(transfer
          ? ([
              ["transfers", address],
              ["ticketTransfers", ticket],
            ] as [keyof typeof ticketBudgets, string][])
          : []),
      ];
      for (const [budget, key] of checks) {
        const taken = ticketBudgets[budget].take(key);
        if (taken.ok) continue;
        c.header("Retry-After", String(taken.retryAfter));
        throw new HTTPException(429, {
          message: "Too many changes to tickets from here. Try again later.",
        });
      }
      await next();
    });
  app.use("/tickets/:token", ticketChange("PATCH"));
  app.use("/tickets/:token/transfer", ticketChange("POST", true));
  app.use("/tickets/:token/cancel", ticketChange("POST"));

  return (
    app
      .openapi(
        createRoute({
          method: "get",
          path: "/events",
          tags,
          request: { query: eventsQuerySchema },
          responses: {
            200: {
              description:
                "Events anyone can come to: what's coming up (soonest first) and the latest past ones, filtered by category, how it's attended and month. Public.",
              content: json(eventsListSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "public, max-age=60");
          return c.json(await events.list(c.req.valid("query")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/events/{slug}",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "One event for anyone or unlisted: when and where, its hosts, agenda and questions, places left and whether it takes registrations. Never its online link. Public; a draft for an admin.",
              content: json(publicEventSchema),
            },
            404: notFound,
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          const shown = await events.page(slug, {
            admin: () => seesDrafts(c, auth),
          });
          c.header(
            "Cache-Control",
            shown.preview ? "private, no-store" : "public, max-age=30",
          );
          return c.json(shown.event, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/events/{slug}/register",
          tags,
          request: {
            params: slugParams,
            body: {
              content: json(eventRegistrationInputSchema),
              required: true,
            },
          },
          responses: {
            200: {
              description:
                "Registered (with the registration's page), or that email had registered already and its link went to it again. No account needed; a signed-in member with the same email is linked.",
              content: json(eventRegisterResultSchema),
            },
            404: notFound,
            409: errorResponse("It's cancelled, over or not published"),
            429: errorResponse("Too many registrations from here"),
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          const result = await events.register(
            slug,
            c.req.valid("json"),
            await viewerOf(c, auth),
          );
          c.header("Cache-Control", "private, no-store");
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/events/{slug}/mine",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "The signed-in member's own registration for the event, matched by their account's email; null when there's none or nobody's signed in.",
              content: json(eventRegisteredSchema),
            },
            404: notFound,
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          c.header("Cache-Control", "private, no-store");
          return c.json(
            {
              registration: await events.mine(slug, await viewerOf(c, auth)),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/events/{slug}/ics",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "The event as a calendar file. Never its online link.",
              content: {
                "text/calendar": { schema: { type: "string" as const } },
              },
            },
            404: notFound,
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          const file = await events.ics(slug);
          return c.body(file, 200, {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": `attachment; filename="${slug}.ics"`,
            "Cache-Control": "public, max-age=60",
            "X-Robots-Tag": "noindex",
          });
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/event-registrations/{token}",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "A registration by its signed link: who, their place, the event, and the online link from 15 minutes before until the end.",
              content: json(eventRegistrationSchema),
            },
            404: noRegistration,
          },
        }),
        async (c) => {
          const found = await events.registration(c.req.valid("param").token);
          if (!found)
            throw new HTTPException(404, {
              message: "That link isn't a registration",
            });
          c.header("Cache-Control", "private, no-store");
          c.header("X-Robots-Tag", "noindex");
          return c.json(found, 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/event-registrations/{token}",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "Cancels the registration: its place goes to the next on the waitlist, who's emailed.",
              content: json(eventRegistrationSchema),
            },
            404: noRegistration,
            409: errorResponse("The event is over"),
          },
        }),
        async (c) => {
          const found = await events.cancel(c.req.valid("param").token);
          if (!found)
            throw new HTTPException(404, {
              message: "That link isn't a registration",
            });
          c.header("Cache-Control", "private, no-store");
          return c.json(found, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/events/{slug}/tickets",
          tags,
          request: {
            params: slugParams,
            query: z.object({
              code: z.string().max(40).optional(),
              offer: z.string().max(400).optional(),
            }),
          },
          responses: {
            200: {
              description:
                "The event's tickets on sale, with the tiers an access code reveals when `code` is one of them, whether the signed-in caller is a members' tier's member, and a waitlist link's place in line (`offer`); null for an event without tickets. Public.",
              content: json(
                z.object({ tickets: eventTicketsSchema.nullable() }),
              ),
            },
            404: notFound,
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          const { code, offer } = c.req.valid("query");
          const viewer = await viewerOf(c, auth);
          c.header("Cache-Control", "private, no-store");
          return c.json(
            {
              tickets: await events.ticketsFor(slug, {
                code,
                offer,
                viewer: viewer ? { id: viewer.id } : null,
              }),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/events/{slug}/tickets/waitlist",
          tags,
          request: {
            params: slugParams,
            body: { content: json(ticketWaitlistInputSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Joins a sold-out event's waitlist, one place per address (`already` when it's on it): a freed place is offered to the first in line by email and kept for them for 24 hours.",
              content: json(ticketWaitlistSchema),
            },
            404: notFound,
            409: errorResponse("Not sold out, cancelled or over"),
            429: errorResponse("Too many sign-ups from here"),
            503: errorResponse("This site can't send email yet"),
          },
        }),
        async (c) =>
          c.json(
            await events.tickets.joinWaitlist(
              c.req.valid("param").slug,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/tickets/waitlist/{token}/leave",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "Leaves the waitlist from its link; a place kept for it goes to the next in line.",
              content: json(z.object({ left: z.boolean() })),
            },
            404: errorResponse("That link isn't a waitlist place"),
          },
        }),
        async (c) => {
          const done = await events.tickets.leaveWaitlist(
            c.req.valid("param").token,
          );
          if (!done)
            throw new HTTPException(404, {
              message: "That link isn't a waitlist place",
            });
          return c.json(done, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/events/{slug}/checkout",
          tags,
          request: {
            params: slugParams,
            body: { content: json(ticketCheckoutInputSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Buys tickets. Free ones are made and emailed now (`free`, with their pages). Paid ones are held for 15 minutes in a store order, paid through Stripe's embedded checkout (`pay`); Stripe's webhook makes them valid and emails them. Tickets that need the host's yes are requested (`requested` when free; `pay` with `approval` authorises the card, charged on a yes). `offer` buys a waitlist link's kept place. A members' tier needs a signed-in member. No account needed otherwise; a signed-in buyer finds the order in Account → Orders.",
              content: json(ticketCheckoutSchema),
            },
            400: errorResponse("A choice the tickets' rules don't allow"),
            403: errorResponse("A members' tier, for someone who isn't one"),
            404: notFound,
            409: errorResponse("Sold out, not on sale, cancelled or over"),
            429: errorResponse("Too many checkouts from here"),
            503: errorResponse("Paid tickets can't be bought yet"),
          },
        }),
        async (c) => {
          const { slug } = c.req.valid("param");
          const input = c.req.valid("json");
          const viewer = await viewerOf(c, auth);
          const visitor = await checkoutVisitorOf(c, auth, {
            ...input,
            pageUrl: pageWithoutQuery(input.pageUrl),
          });
          const result = await events.tickets.checkout(
            slug,
            input,
            viewer ? { id: viewer.id } : null,
            visitor,
          );
          c.header("Cache-Control", "private, no-store");
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/tickets/{token}",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "A ticket by its signed link: who it's for, the event, its QR code, and the online link from 15 minutes before until the end.",
              content: json(publicTicketSchema),
            },
            404: errorResponse("That link isn't a ticket"),
            410: errorResponse("The ticket was passed on: this link is old"),
          },
        }),
        async (c) => {
          const found = await events.tickets.ticket(c.req.valid("param").token);
          if (!found)
            throw new HTTPException(404, {
              message: "That link isn't a ticket",
            });
          c.header("Cache-Control", "private, no-store");
          c.header("X-Robots-Tag", "noindex");
          return c.json(found, 200);
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/tickets/{token}",
          tags,
          request: {
            params: tokenParams,
            body: { required: true, content: json(ticketEditInputSchema) },
          },
          responses: {
            200: {
              description:
                "Its holder fixes the attendee's name and their answers to the questions asked of each attendee, until the event starts (part B2a). No account needed: the signed link is the key.",
              content: json(publicTicketSchema),
            },
            400: errorResponse("A required answer is missing"),
            404: errorResponse("That link isn't a ticket"),
            409: errorResponse("The ticket can't change now"),
            410: errorResponse("The ticket was passed on: this link is old"),
            429: errorResponse("Too many changes from here or to this ticket"),
          },
        }),
        async (c) => {
          const saved = await events.tickets.editTicket(
            c.req.valid("param").token,
            c.req.valid("json"),
          );
          if (!saved)
            throw new HTTPException(404, {
              message: "That link isn't a ticket",
            });
          c.header("Cache-Control", "private, no-store");
          return c.json(saved, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/tickets/{token}/transfer",
          tags,
          request: {
            params: tokenParams,
            body: { required: true, content: json(ticketTransferInputSchema) },
          },
          responses: {
            200: {
              description:
                "Passes a ticket on to someone else, when the event allows it and until it starts: it's theirs, they're emailed it, and this link stops working.",
              content: json(ticketTransferSchema),
            },
            400: errorResponse("It's already theirs"),
            404: errorResponse("That link isn't a ticket"),
            409: errorResponse("The ticket can't be passed on now"),
            410: errorResponse("The ticket was passed on: this link is old"),
            429: errorResponse(
              "Too many tickets passed on from here, or this one too often",
            ),
            503: errorResponse("The site can't send email"),
          },
        }),
        async (c) =>
          c.json(
            await events.tickets.transferTicket(
              c.req.valid("param").token,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/tickets/{token}/cancel",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "Its holder cancels a ticket, when the event's policy allows it and before its cut-off: its place goes back, and a paid one is refunded its price through Stripe (the booking fee isn't).",
              content: json(ticketCancelSchema),
            },
            404: errorResponse("That link isn't a ticket"),
            409: errorResponse("The ticket can't be cancelled now"),
            410: errorResponse("The ticket was passed on: this link is old"),
            429: errorResponse("Too many changes from here or to this ticket"),
          },
        }),
        async (c) =>
          c.json(
            await events.tickets.cancelTicket(c.req.valid("param").token),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/tickets/{token}/qr.gif",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description: "A ticket's QR code as an image, for its email.",
              content: { "image/gif": { schema: { type: "string" as const } } },
            },
            404: errorResponse("That link isn't a ticket"),
          },
        }),
        async (c) => {
          const image = await events.tickets.qrImage(
            c.req.valid("param").token,
          );
          if (!image)
            throw new HTTPException(404, {
              message: "That link isn't a ticket",
            });
          return c.body(new Uint8Array(image), 200, {
            "Content-Type": "image/gif",
            "Cache-Control": "private, max-age=86400",
            "X-Robots-Tag": "noindex",
          });
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/events/{eventId}/tickets",
          tags,
          security: signedIn,
          request: { params: eventParams },
          responses: {
            200: {
              description:
                "An event's ticket tiers with how many are sold and held, never who bought them; who's waiting for a yes, and the waitlist.",
              content: json(adminEventTicketsSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That event isn't here any more"),
          },
        }),
        async (c) =>
          c.json(
            masked(
              c,
              await events.tickets.adminView(c.req.valid("param").eventId),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/events/{eventId}/tickets",
          tags,
          security: signedIn,
          request: {
            params: eventParams,
            body: { content: json(eventTicketsInputSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Saves an event's ticket tiers in order: new ones are added, changed ones saved, and one without tickets removed. One with tickets stays (end its sales instead). An empty list stops selling tickets.",
              content: json(adminEventTicketsSchema),
            },
            400: errorResponse("Tiers the rules don't allow"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That event isn't here any more"),
            409: errorResponse(
              "Someone else changed them, or a removed tier has tickets",
            ),
          },
        }),
        async (c) => {
          const { eventId } = c.req.valid("param");
          const input = c.req.valid("json");
          const saved = await events.tickets.save(
            c.get("session").user.id,
            eventId,
            input,
          );
          c.set("auditDetails", { tiers: saved.tiers.length });
          return c.json(masked(c, saved), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/events/{eventId}/tickets/requests/{requestId}/{answer}",
          tags,
          security: signedIn,
          request: {
            params: eventParams.extend({
              requestId: z.string().min(1).max(100),
              answer: z.enum(["approve", "decline"]),
            }),
          },
          responses: {
            200: {
              description:
                "Answers a request for tickets that need the host's yes. Approving free ones makes them valid and emails them; approving paid ones asks Stripe to take the authorised payment (`capturing`), and Stripe's webhook then makes them valid. Declining voids them and releases the card's hold.",
              content: json(ticketDecisionSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That request isn't waiting any more"),
            409: errorResponse("Stripe hasn't confirmed the card yet"),
            503: errorResponse("Stripe didn't take the payment"),
          },
        }),
        async (c) => {
          const { eventId, requestId, answer } = c.req.valid("param");
          const done = await events.tickets.decide(
            eventId,
            requestId,
            answer === "approve",
          );
          c.set("auditDetails", { requestId, result: done.result });
          return c.json(done, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/events/{eventId}/tickets/refund",
          tags,
          security: signedIn,
          request: { params: eventParams },
          responses: {
            200: {
              description:
                "Refund everyone: asks Stripe to refund every paid order of a cancelled event in full, booking fees included. Stripe's webhook then voids their tickets and the store emails each buyer. One that can't be refunded is noted on its order.",
              content: json(ticketRefundAllSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That event isn't here any more"),
            409: errorResponse("The event isn't cancelled"),
          },
        }),
        async (c) => {
          const done = await events.tickets.refundEveryone(
            c.req.valid("param").eventId,
          );
          c.set("auditDetails", {
            refunded: done.refunded,
            failed: done.failed,
          });
          return c.json(done, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/event-pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Whether the site has the Event and Events pages (published) that show /events/<slug> and /events.",
              content: json(eventPagesStatusSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
          },
        }),
        async (c) => c.json(await pagesStatus(), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/event-pages/preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              event: z.string().max(200).optional().openapi({
                description:
                  "The event's address (its slug) to show; the soonest upcoming one when left out.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Event page with (PRD 155): every event with a page, drafts included, and the one shown as visitors would see it.",
              content: json(eventPreviewSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
          },
        }),
        async (c) => {
          const preview = await events.preview(c.req.valid("query").event);
          const privacy = privacyOf(c);
          if (!privacy.masks) return c.json(preview, 200);
          // A read-only account designs with the sample event: a real
          // one's words stay hidden, as Admin → Events hides them.
          return c.json(
            {
              events: preview.events.map((event) => ({
                ...event,
                title: privacy.text(event.title),
              })),
              shown:
                preview.shown && privacy.shows(preview.shown.event.id)
                  ? preview.shown
                  : null,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/event-pages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Adds the Event and Events pages the site doesn't have, published, from the site template. Ones already there are left alone.",
              content: json(eventPagesStatusSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
          },
        }),
        async (c) => {
          const { created: added } = await pages.installTemplate(
            c.get("session").user.id,
            { only: [...eventPageSlugList] },
          );
          c.set("auditDetails", { added });
          return c.json(await pagesStatus(), 200);
        },
      )
      // Designs (PRD 155, part C): Admin → Events → Designs, and each
      // event's. The demo viewer reads them; only an admin changes them.
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/event-designs",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every event design (a system page an event's page is drawn with), the default first, with the events that chose each; how many follow the default; and the starting designs New design offers.",
              content: json(eventDesignListSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
          },
        }),
        async (c) =>
          // The events' titles as Admin → Events shows them: a read-only
          // account's hidden.
          c.json(
            await events.designs.list({
              titleOf: communityEventsView(privacyOf(c)).title,
            }),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/event-designs",
          tags,
          security: signedIn,
          request: {
            body: { content: json(eventDesignCreateSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Adds a design, published: a copy of the default's draft, or a starting design. No event uses it until one chooses it.",
              content: json(eventDesignMadeSchema),
            },
            400: errorResponse("A starting design that isn't offered"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            409: errorResponse("The site has no Event page to start from"),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const made = await events.designs.create(
            pages,
            c.get("session").user.id,
            input,
          );
          c.set("auditDetails", {
            title: made.title,
            starter: input.starter ?? "default",
          });
          return c.json(made, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/event-designs/{designId}/duplicate",
          tags,
          security: signedIn,
          request: { params: designParams },
          responses: {
            200: {
              description:
                'Adds a copy of a design\'s draft as a design of its own, published, under the name with "(copy)".',
              content: json(eventDesignMadeSchema),
            },
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That design isn't here any more"),
          },
        }),
        async (c) => {
          const { designId } = c.req.valid("param");
          const made = await events.designs.duplicate(
            pages,
            c.get("session").user.id,
            designId,
          );
          c.set("auditDetails", { from: designId, title: made.title });
          return c.json(made, 200);
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/event-designs/{designId}",
          tags,
          security: signedIn,
          request: {
            params: designParams,
            body: { content: json(eventDesignRenameSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Renames a design. Only admins see a design's name, so it changes at once.",
              content: json(eventDesignListSchema),
            },
            400: errorResponse("No name"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That design isn't here any more"),
          },
        }),
        async (c) => {
          const { designId } = c.req.valid("param");
          const renamed = await events.designs.rename(
            designId,
            c.req.valid("json"),
            c.get("session").user.id,
          );
          c.set("auditDetails", { from: renamed.before, to: renamed.title });
          return c.json(await events.designs.list(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/event-designs/{designId}/default",
          tags,
          security: signedIn,
          request: { params: designParams },
          responses: {
            200: {
              description:
                "Makes a published design the default: every event without a design of its own is drawn with it from now on.",
              content: json(eventDesignListSchema),
            },
            400: errorResponse("A draft can't be the default"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That design isn't here any more"),
          },
        }),
        async (c) => {
          const { designId } = c.req.valid("param");
          const set = await events.designs.setDefault(designId);
          c.set("auditDetails", { title: set.title, before: set.before });
          return c.json(await events.designs.list(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/event-designs/{designId}",
          tags,
          security: signedIn,
          request: { params: designParams },
          responses: {
            200: {
              description:
                "Deletes a design that isn't the default or the Event page. The events that chose it, and the series adding dates with it, move to the default; the events with a page are listed.",
              content: json(eventDesignDeletedSchema),
            },
            400: errorResponse(
              "The default and the Event page can't be deleted",
            ),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That design isn't here any more"),
            409: errorResponse(
              "A series chose it while it was being deleted: try again",
            ),
          },
        }),
        async (c) => {
          const { designId } = c.req.valid("param");
          const { moved, title } = await events.designs.remove(pages, designId);
          c.set("auditDetails", {
            title,
            moved: moved.length,
            events: moved.slice(0, 50).map((event) => event.id),
          });
          return c.json({ moved }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/events/{eventId}/design",
          tags,
          security: signedIn,
          request: {
            params: eventParams,
            body: { content: json(eventDesignChoiceSchema), required: true },
          },
          responses: {
            200: {
              description:
                "Chooses the design an event's page is drawn with, or null for the default. With `following`, a series' date takes its later dates with it, and the dates the series adds.",
              content: json(eventDesignChosenSchema),
            },
            400: errorResponse("A design that isn't there"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Admins only"),
            404: errorResponse("That event isn't here any more"),
          },
        }),
        async (c) => {
          const { eventId } = c.req.valid("param");
          const chosen = await events.designs.choose(
            eventId,
            c.req.valid("json"),
          );
          c.set("auditDetails", {
            event: chosen.event,
            design: chosen.design ?? "Default",
            dates: chosen.dates,
          });
          return c.json(
            { designId: chosen.designId, dates: chosen.dates },
            200,
          );
        },
      )
  );
}
