/*
 * Events for anyone (PRD 147, part A): /events and an event's page, free
 * registration, a registration's own page by its signed link, and Admin →
 * Events' system pages. Admin's event writes are the community's
 * (/api/admin/community/events, in ../community/queries).
 */
import {
  type EventRegistrationInput,
  type EventsQuery,
  eventPagesStatusSchema,
  eventRegisteredSchema,
  eventRegisterResultSchema,
  eventRegistrationSchema,
  eventsListSchema,
  publicEventSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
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
