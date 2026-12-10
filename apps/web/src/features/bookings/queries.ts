/*
 * Paid one-to-one sessions (PRD 153, part A): /book's list of booking
 * types, a type's open slots and booking one, a booking by its signed link
 * (moving or cancelling it there), and Admin → Bookings' bookings, types,
 * hours and time off; part B: the host's calendar and reminders.
 */
import {
  type AdminBookingType,
  adminBookingListSchema,
  adminBookingTypeListSchema,
  adminBookingTypeSchema,
  type BookingAvailabilityInput,
  type BookingCalendarInput,
  type BookingCreateInput,
  type BookingTimeOffInput,
  type BookingTypeInput,
  bookingAvailabilitySchema,
  bookingCalendarSchema,
  bookingCreatedSchema,
  type bookingListWhen,
  bookingMoveSlotsSchema,
  bookingPageSchema,
  bookingTypeListSchema,
  publicBookingSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { adminKey } from "../admin/queries";

export const bookingsKey = ["bookings"] as const;

/* Public ------------------------------------------------------------------ */

export const bookingTypesOptions = queryOptions({
  queryKey: [...bookingsKey, "types"],
  queryFn: ({ signal }) => api("/api/book", bookingTypeListSchema, signal),
  staleTime: 30_000,
});

/** A type's page: its open slots now. Refetched as the page is looked at. */
export const bookingPageOptions = (slug: string) =>
  queryOptions({
    queryKey: [...bookingsKey, "page", slug],
    queryFn: ({ signal }) =>
      api(`/api/book/${encodeURIComponent(slug)}`, bookingPageSchema, signal),
    staleTime: 15_000,
    retry: false,
  });

export const createBooking = (slug: string, input: BookingCreateInput) =>
  post(`/api/book/${encodeURIComponent(slug)}`, bookingCreatedSchema, input);

const bookingApi = (token: string) =>
  `/api/bookings/${encodeURIComponent(token)}`;

/** A booking by its signed token (the link in its emails). */
export const bookingOptions = (token: string) =>
  queryOptions({
    queryKey: [...bookingsKey, "booking", token],
    queryFn: ({ signal }) =>
      api(bookingApi(token), publicBookingSchema, signal),
    retry: false,
  });

/** Where a booking can move to: its type's open slots. */
export const bookingMoveSlotsOptions = (token: string) =>
  queryOptions({
    queryKey: [...bookingsKey, "move", token],
    queryFn: ({ signal }) =>
      api(`${bookingApi(token)}/slots`, bookingMoveSlotsSchema, signal),
    staleTime: 15_000,
    retry: false,
  });

export const moveBooking = (token: string, startsAt: string) =>
  post(`${bookingApi(token)}/move`, publicBookingSchema, { startsAt });

export const cancelBooking = (token: string, reason: string) =>
  post(`${bookingApi(token)}/cancel`, publicBookingSchema, { reason });

/* Admin ------------------------------------------------------------------- */

export type BookingListWhen = (typeof bookingListWhen)[number];
const adminBookingsKey = [...adminKey, "bookings"] as const;

export const adminBookingsOptions = (when: BookingListWhen) =>
  queryOptions({
    queryKey: [...adminBookingsKey, "list", when],
    queryFn: ({ signal }) =>
      api(`/api/admin/bookings?when=${when}`, adminBookingListSchema, signal),
    placeholderData: (previous) => previous,
  });

export const adminBookingsListKey = [...adminBookingsKey, "list"] as const;

const okSchema = z.object({ ok: z.literal(true) });

export const hostCancelBooking = (bookingId: string, reason: string) =>
  post(
    `/api/admin/bookings/${encodeURIComponent(bookingId)}/cancel`,
    okSchema,
    { reason },
  );

export const adminBookingTypesKey = [...adminBookingsKey, "types"] as const;
export const adminBookingTypesOptions = queryOptions({
  queryKey: adminBookingTypesKey,
  queryFn: ({ signal }) =>
    api("/api/admin/bookings/types", adminBookingTypeListSchema, signal),
});

export const createBookingType = (input: BookingTypeInput) =>
  post("/api/admin/bookings/types", adminBookingTypeSchema, input);

export const saveBookingType = (id: string, input: BookingTypeInput) =>
  post(
    `/api/admin/bookings/types/${encodeURIComponent(id)}`,
    adminBookingTypeSchema,
    input,
    "PATCH",
  );

export const deleteBookingType = (type: AdminBookingType) =>
  remove(`/api/admin/bookings/types/${encodeURIComponent(type.id)}`, okSchema);

export const adminAvailabilityKey = [
  ...adminBookingsKey,
  "availability",
] as const;
export const adminAvailabilityOptions = queryOptions({
  queryKey: adminAvailabilityKey,
  queryFn: ({ signal }) =>
    api("/api/admin/bookings/availability", bookingAvailabilitySchema, signal),
});

export const saveAvailability = (input: BookingAvailabilityInput) =>
  post(
    "/api/admin/bookings/availability",
    bookingAvailabilitySchema,
    input,
    "PUT",
  );

export const addTimeOff = (input: BookingTimeOffInput) =>
  post("/api/admin/bookings/time-off", bookingAvailabilitySchema, input);

export const removeTimeOff = (id: string) =>
  remove(
    `/api/admin/bookings/time-off/${encodeURIComponent(id)}`,
    bookingAvailabilitySchema,
  );

/* The host's calendar (part B): its address is never sent back. */
export const adminCalendarKey = [...adminBookingsKey, "calendar"] as const;
export const adminCalendarOptions = queryOptions({
  queryKey: adminCalendarKey,
  queryFn: ({ signal }) =>
    api("/api/admin/bookings/calendar", bookingCalendarSchema, signal),
});

export const saveCalendar = (input: BookingCalendarInput) =>
  post("/api/admin/bookings/calendar", bookingCalendarSchema, input, "PUT");

export const syncCalendar = () =>
  post("/api/admin/bookings/calendar/sync", bookingCalendarSchema);

export const removeCalendar = () =>
  remove("/api/admin/bookings/calendar", bookingCalendarSchema);
