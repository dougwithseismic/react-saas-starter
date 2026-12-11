/*
 * Paid one-to-one sessions (PRD 153, part A): /book's list of booking
 * types, a type's open slots and booking one, a booking by its signed link
 * (moving or cancelling it there), and Admin → Bookings' bookings, types,
 * hours and time off; part B: the host's calendar and reminders; part B2:
 * packages of sessions, bought on /book, read on Account and kept in
 * Admin → Bookings → Packages with their buyers.
 */
import {
  type AdminBookingPackage,
  type AdminBookingType,
  accountBookingCreditListSchema,
  adminBookingListSchema,
  adminBookingPackageBuyersSchema,
  adminBookingPackageListSchema,
  adminBookingPackageSchema,
  adminBookingTypeListSchema,
  adminBookingTypeSchema,
  type BookingAvailabilityInput,
  type BookingCalendarInput,
  type BookingCreateInput,
  type BookingPackageInput,
  type BookingTimeOffInput,
  type BookingTypeInput,
  bookingAvailabilitySchema,
  bookingCalendarSchema,
  bookingCreatedSchema,
  type bookingListWhen,
  bookingMoveSlotsSchema,
  bookingPackageCheckoutSchema,
  bookingPagePreviewSchema,
  bookingPageSchema,
  bookingTypeListSchema,
  publicBookingSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { adminKey } from "../admin/queries";
import { queryString } from "../store/queries";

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

/** Buying a package (signed in): Stripe's embedded checkout to mount. */
export const buyBookingPackage = (packageId: string) =>
  post(
    `/api/book/packages/${encodeURIComponent(packageId)}`,
    bookingPackageCheckoutSchema,
  );

/** The signed-in buyer's packages, on Account → Orders. */
export const accountBookingCreditsKey = [
  ...bookingsKey,
  "account-packages",
] as const;
export const accountBookingCreditsOptions = queryOptions({
  queryKey: accountBookingCreditsKey,
  queryFn: ({ signal }) =>
    api(
      "/api/account/booking-packages",
      accountBookingCreditListSchema,
      signal,
    ),
  // One being paid for turns up once Stripe's webhook says so.
  refetchInterval: (query) =>
    query.state.data?.credits.some((credit) => credit.state === "paying")
      ? 3_000
      : false,
});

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

/**
 * What the page editor previews the Booking type page with (PRD 156, part
 * D): every type, hidden ones too, and `type`'s (none: the first open one).
 */
export const bookingPagePreviewOptions = (type?: string) =>
  queryOptions({
    queryKey: [...adminBookingsKey, "page-preview", type ?? ""],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/bookings/page-preview${queryString({ type })}`,
        bookingPagePreviewSchema,
        signal,
      ),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });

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

/* Packages of sessions (part B2) */
export const adminBookingPackagesKey = [
  ...adminBookingsKey,
  "packages",
] as const;
export const adminBookingPackagesOptions = queryOptions({
  queryKey: adminBookingPackagesKey,
  queryFn: ({ signal }) =>
    api("/api/admin/bookings/packages", adminBookingPackageListSchema, signal),
});

/** A package and its buyers. */
export const adminBookingPackageOptions = (packageId: string) =>
  queryOptions({
    queryKey: [...adminBookingPackagesKey, packageId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/bookings/packages/${encodeURIComponent(packageId)}`,
        adminBookingPackageBuyersSchema,
        signal,
      ),
    retry: false,
  });

export const createBookingPackage = (input: BookingPackageInput) =>
  post("/api/admin/bookings/packages", adminBookingPackageSchema, input);

export const saveBookingPackage = (id: string, input: BookingPackageInput) =>
  post(
    `/api/admin/bookings/packages/${encodeURIComponent(id)}`,
    adminBookingPackageSchema,
    input,
    "PATCH",
  );

export const deleteBookingPackage = (pkg: AdminBookingPackage) =>
  remove(
    `/api/admin/bookings/packages/${encodeURIComponent(pkg.id)}`,
    okSchema,
  );

/** A session added to a buyer's package (1), or taken off (-1). */
export const adjustBookingCredit = (creditId: string, change: 1 | -1) =>
  post(
    `/api/admin/bookings/credits/${encodeURIComponent(creditId)}/adjust`,
    adminBookingPackageBuyersSchema,
    { change },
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
