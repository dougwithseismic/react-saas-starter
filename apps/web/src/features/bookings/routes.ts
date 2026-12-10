/*
 * The booking pages' loaders (PRD 153, part A): /book, /book/<slug> and a
 * booking's page at /bookings/<token>. The server sends them the plain
 * shell (appPaths: a type's slots change by the minute, and a booking's
 * link is a secret), so each loader fetches the site's frame and its own
 * data for one draw. Each page says so itself when its data didn't come.
 */
import { queryClient } from "../../lib/query-client";
import { loadCartChrome } from "../store/cart/routes";

// The router imports this file for every page: the queries load with these.
const bookingQueries = () => import("./queries");

export async function loadBookingTypes() {
  await Promise.all([
    loadCartChrome(),
    bookingQueries().then(({ bookingTypesOptions }) =>
      queryClient.ensureQueryData(bookingTypesOptions).catch(() => null),
    ),
  ]);
}

export async function loadBookingType(slug: string) {
  await Promise.all([
    loadCartChrome(),
    bookingQueries().then(({ bookingPageOptions }) =>
      queryClient.ensureQueryData(bookingPageOptions(slug)).catch(() => null),
    ),
  ]);
}

export async function loadBooking(token: string) {
  await Promise.all([
    loadCartChrome(),
    bookingQueries().then(({ bookingOptions }) =>
      queryClient.ensureQueryData(bookingOptions(token)).catch(() => null),
    ),
  ]);
}
