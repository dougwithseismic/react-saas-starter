/*
 * Events for anyone (PRD 147, part A): /events and an event's page, free
 * registration, a registration's own page by its signed link, and Admin →
 * Events' system pages. Admin's event writes are the community's
 * (/api/admin/community/events, in ../community/queries). Tickets (part
 * B): an event's tiers, buying them, a ticket by its signed link, and the
 * Tickets tab's tiers in Admin → Events. Part B2b: the waitlist, a
 * waitlist link's kept place, and the host's yes or no. Part C1: the door
 * page's reads, scans and sales, and the door staff link. PRD 155, part
 * C: the event designs and each event's.
 */
import {
  adminEventTicketsSchema,
  type DoorSaleInput,
  type DoorScansInput,
  doorLinkSchema,
  doorPath,
  doorSaleSchema,
  doorScansSchema,
  doorStateSchema,
  type EventDesignChoice,
  type EventDesignCreate,
  type EventPreview,
  type EventRegistrationInput,
  type EventsQuery,
  type EventTicketsInput,
  eventDesignChosenSchema,
  eventDesignDeletedSchema,
  eventDesignListSchema,
  eventDesignMadeSchema,
  eventPagesStatusSchema,
  eventPreviewSchema,
  eventRegisteredSchema,
  eventRegisterResultSchema,
  eventRegistrationSchema,
  eventsListSchema,
  eventTicketsSchema,
  publicEventSchema,
  publicTicketSchema,
  type SiteEvents,
  type TicketCheckoutInput,
  type TicketEditInput,
  type TicketTransferInput,
  type TicketWaitlistInput,
  ticketCancelSchema,
  ticketCheckoutSchema,
  ticketDecisionSchema,
  ticketRefundAllSchema,
  ticketTransferSchema,
  ticketWaitlistSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { checkoutVisit } from "../../lib/visit";
import { adminKey } from "../admin/queries";
import { sampleEvent } from "./blocks/sample";

export const eventsKey = ["events"] as const;

/** The query string for /api/events: only the filters that are set. */
export function eventsQueryString(query: Partial<EventsQuery>) {
  const params = new URLSearchParams();
  for (const key of ["category", "format", "month"] as const) {
    const value = query[key];
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const eventsListOptions = (query: Partial<EventsQuery> = {}) =>
  queryOptions({
    queryKey: [...eventsKey, "list", eventsQueryString(query)],
    queryFn: ({ signal }) =>
      api(`/api/events${eventsQueryString(query)}`, eventsListSchema, signal),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

export const publicEventOptions = (slug: string) =>
  queryOptions({
    queryKey: [...eventsKey, "event", slug],
    queryFn: ({ signal }) =>
      api(`/api/events/${encodeURIComponent(slug)}`, publicEventSchema, signal),
    staleTime: 30_000,
  });

/** A registration by its signed token (the link in every email). */
export const registrationOptions = (token: string) =>
  queryOptions({
    queryKey: [...eventsKey, "registration", token],
    queryFn: ({ signal }) =>
      api(
        `/api/event-registrations/${encodeURIComponent(token)}`,
        eventRegistrationSchema,
        signal,
      ),
    retry: false,
  });

/** The signed-in member's own registration for an event, by their email. */
export const mineOptions = (slug: string) =>
  queryOptions({
    queryKey: [...eventsKey, "mine", slug],
    queryFn: ({ signal }) =>
      api(
        `/api/events/${encodeURIComponent(slug)}/mine`,
        eventRegisteredSchema,
        signal,
      ),
    retry: false,
  });

export const registerFor = (
  slug: string,
  input: Partial<EventRegistrationInput>,
) =>
  post(
    `/api/events/${encodeURIComponent(slug)}/register`,
    eventRegisterResultSchema,
    input,
  );

export const cancelRegistration = (token: string) =>
  remove(
    `/api/event-registrations/${encodeURIComponent(token)}`,
    eventRegistrationSchema,
  );

export const eventPagesOptions = queryOptions({
  queryKey: [...adminKey, "event-pages"],
  queryFn: ({ signal }) =>
    api("/api/admin/event-pages", eventPagesStatusSchema, signal),
});

/**
 * What the page editor previews the Event page with (PRD 155): every event
 * with a page, and `slug`'s (or the next upcoming one's) as visitors see it.
 * Switching keeps the last answer on the canvas until the next one comes.
 */
export const eventPreviewOptions = (slug?: string) =>
  queryOptions({
    queryKey: [...adminKey, "event-preview", slug ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/event-pages/preview${slug ? `?event=${encodeURIComponent(slug)}` : ""}`,
        eventPreviewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

export const addEventPages = () =>
  post("/api/admin/event-pages", eventPagesStatusSchema);

/** An event design's fields, filled in with the made-up event. */
export const sampleSiteEvents: SiteEvents = {
  kind: "event",
  event: sampleEvent,
  preview: false,
};

/** The event a preview shows, as an event design's fields read it. */
export function shownEvents(
  shown: EventPreview["shown"] | undefined,
): SiteEvents | undefined {
  return shown
    ? { kind: "event", event: shown.event, preview: shown.preview }
    : undefined;
}

/* Designs (PRD 155, part C) ------------------------------------------------ */

/** Every event design, the default first, with the events that chose each. */
export const eventDesignsOptions = queryOptions({
  queryKey: [...adminKey, "event-designs"],
  queryFn: ({ signal }) =>
    api("/api/admin/event-designs", eventDesignListSchema, signal),
});

const designPath = (id: string) =>
  `/api/admin/event-designs/${encodeURIComponent(id)}`;

export const eventDesigns = {
  create: (input: EventDesignCreate) =>
    post("/api/admin/event-designs", eventDesignMadeSchema, input),
  duplicate: (id: string) =>
    post(`${designPath(id)}/duplicate`, eventDesignMadeSchema),
  rename: (id: string, title: string) =>
    post(designPath(id), eventDesignListSchema, { title }, "PATCH"),
  setDefault: (id: string) =>
    post(`${designPath(id)}/default`, eventDesignListSchema, {}, "PUT"),
  remove: (id: string) => remove(designPath(id), eventDesignDeletedSchema),
  /** An event's design, or null for the default. */
  choose: (eventId: string, choice: EventDesignChoice) =>
    post(
      `/api/admin/events/${encodeURIComponent(eventId)}/design`,
      eventDesignChosenSchema,
      choice,
      "PUT",
    ),
};

/* Tickets (part B) --------------------------------------------------------- */

const eventTicketsAnswer = z.object({ tickets: eventTicketsSchema.nullable() });

/**
 * An event's tickets as this visitor sees them: with a code typed (its
 * hidden tiers too), a waitlist link's place (part B2b), and whether
 * they're a members' tier's member (the session's cookie says who).
 */
export const ticketsFor = (
  slug: string,
  { code, offer }: { code?: string; offer?: string },
  signal?: AbortSignal,
) => {
  const params = new URLSearchParams();
  if (code) params.set("code", code);
  if (offer) params.set("offer", offer);
  const query = params.toString();
  return api(
    `/api/events/${encodeURIComponent(slug)}/tickets${query ? `?${query}` : ""}`,
    eventTicketsAnswer,
    signal,
  );
};

/** The tickets for a signed-in visitor or a waitlist link (part B2b). */
export const visitorTicketsOptions = (slug: string, offer: string | null) =>
  queryOptions({
    queryKey: [...eventsKey, "tickets", slug, offer ?? ""],
    queryFn: ({ signal }) =>
      ticketsFor(slug, { offer: offer ?? undefined }, signal),
    retry: false,
  });

/** Joins a sold-out event's waitlist (part B2b). */
export const joinWaitlist = (slug: string, input: TicketWaitlistInput) =>
  post(
    `/api/events/${encodeURIComponent(slug)}/tickets/waitlist`,
    ticketWaitlistSchema,
    input,
  );

/** Leaves the waitlist from its link; a kept place goes to the next. */
export const leaveWaitlist = (token: string) =>
  post(
    `/api/tickets/waitlist/${encodeURIComponent(token)}/leave`,
    z.object({ left: z.boolean() }),
  );

export const buyTickets = (slug: string, input: TicketCheckoutInput) =>
  post(
    `/api/events/${encodeURIComponent(slug)}/checkout`,
    ticketCheckoutSchema,
    // Where the sale came from (part C3): the page without its query (a
    // waitlist offer's link carries a signed token) and this visit.
    {
      ...input,
      pageUrl: `${window.location.origin}${window.location.pathname}`,
      visit: checkoutVisit(),
    },
  );

/** A ticket by its signed token (the link in its email). */
export const ticketOptions = (token: string) =>
  queryOptions({
    queryKey: [...eventsKey, "ticket", token],
    queryFn: ({ signal }) =>
      api(
        `/api/tickets/${encodeURIComponent(token)}`,
        publicTicketSchema,
        signal,
      ),
    retry: false,
  });

const ticketApi = (token: string) =>
  `/api/tickets/${encodeURIComponent(token)}`;

/** Its holder fixes the name on a ticket and their answers (part B2a). */
export const editTicket = (token: string, input: TicketEditInput) =>
  post(ticketApi(token), publicTicketSchema, input, "PATCH");

/** Passes a ticket on: theirs by email, and this link stops working. */
export const transferTicket = (token: string, input: TicketTransferInput) =>
  post(`${ticketApi(token)}/transfer`, ticketTransferSchema, input);

/** Its holder cancels a ticket, refunded its price when it was paid for. */
export const cancelTicket = (token: string) =>
  post(`${ticketApi(token)}/cancel`, ticketCancelSchema);

export const adminTicketsOptions = (eventId: string) =>
  queryOptions({
    queryKey: [...adminKey, "event-tickets", eventId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/events/${encodeURIComponent(eventId)}/tickets`,
        adminEventTicketsSchema,
        signal,
      ),
  });

const adminTicketsApi = (eventId: string) =>
  `/api/admin/events/${encodeURIComponent(eventId)}/tickets`;

/** The host's yes or no to a request for tickets (part B2b). */
export const decideRequest = (
  eventId: string,
  requestId: string,
  answer: "approve" | "decline",
) =>
  post(
    `${adminTicketsApi(eventId)}/requests/${encodeURIComponent(requestId)}/${answer}`,
    ticketDecisionSchema,
  );

/** Refund everyone: every paid order of a cancelled event, in full. */
export const refundEveryone = (eventId: string) =>
  post(`${adminTicketsApi(eventId)}/refund`, ticketRefundAllSchema);

export const saveTickets = (eventId: string, input: EventTicketsInput) =>
  post(
    `/api/admin/events/${encodeURIComponent(eventId)}/tickets`,
    adminEventTicketsSchema,
    input,
    "PUT",
  );

/* The door (part C1) ------------------------------------------------------- */

const doorApi = (id: string) => `/api${doorPath(id)}`;

/** The door's tickets: every one, or those changed since the last read. */
export const readDoor = (id: string, since?: string, signal?: AbortSignal) =>
  api(
    `${doorApi(id)}${since ? `?since=${encodeURIComponent(since)}` : ""}`,
    doorStateSchema,
    signal,
  );

export const sendScans = (id: string, input: DoorScansInput) =>
  post(`${doorApi(id)}/scans`, doorScansSchema, input);

export const sellAtDoor = (id: string, input: DoorSaleInput) =>
  post(`${doorApi(id)}/sales`, doorSaleSchema, input);

const doorLinkApi = (eventId: string) =>
  `/api/admin/events/${encodeURIComponent(eventId)}/door-link`;

/** Admin → Events: the door page, and the door staff link if there is one. */
export const doorLinkOptions = (eventId: string) =>
  queryOptions({
    queryKey: [...adminKey, "door-link", eventId],
    queryFn: ({ signal }) => api(doorLinkApi(eventId), doorLinkSchema, signal),
    retry: false,
  });

/** A new door staff link: the last one stops working. */
export const newDoorLink = (eventId: string) =>
  post(doorLinkApi(eventId), doorLinkSchema);

export const closeDoorLink = (eventId: string) =>
  remove(doorLinkApi(eventId), doorLinkSchema);
