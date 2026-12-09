/*
 * Events for anyone (PRD 147, part A): /events and an event's page, free
 * registration, a registration's own page by its signed link, and Admin →
 * Events' system pages. Admin's event writes are the community's
 * (/api/admin/community/events, in ../community/queries). Tickets (part
 * B): an event's tiers, buying them, a ticket by its signed link, and the
 * Tickets tab's tiers in Admin → Events.
 */
import {
  adminEventTicketsSchema,
  type EventRegistrationInput,
  type EventsQuery,
  type EventTicketsInput,
  eventPagesStatusSchema,
  eventRegisteredSchema,
  eventRegisterResultSchema,
  eventRegistrationSchema,
  eventsListSchema,
  eventTicketsSchema,
  publicEventSchema,
  publicTicketSchema,
  type TicketCheckoutInput,
  type TicketEditInput,
  type TicketTransferInput,
  ticketCancelSchema,
  ticketCheckoutSchema,
  ticketTransferSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { adminKey } from "../admin/queries";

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

export const addEventPages = () =>
  post("/api/admin/event-pages", eventPagesStatusSchema);

/* Tickets (part B) --------------------------------------------------------- */

const eventTicketsAnswer = z.object({ tickets: eventTicketsSchema.nullable() });

/** An event's tickets with an access code typed: its hidden tiers too. */
export const ticketsWithCode = (slug: string, code: string) =>
  api(
    `/api/events/${encodeURIComponent(slug)}/tickets?code=${encodeURIComponent(code)}`,
    eventTicketsAnswer,
  );

export const buyTickets = (slug: string, input: TicketCheckoutInput) =>
  post(
    `/api/events/${encodeURIComponent(slug)}/checkout`,
    ticketCheckoutSchema,
    input,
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

export const saveTickets = (eventId: string, input: EventTicketsInput) =>
  post(
    `/api/admin/events/${encodeURIComponent(eventId)}/tickets`,
    adminEventTicketsSchema,
    input,
    "PUT",
  );
