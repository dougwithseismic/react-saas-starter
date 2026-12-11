/*
 * The booking pages' loaders (PRD 153, part A): /book, /book/<slug> and a
 * booking's page at /bookings/<token>. The server sends them the plain
 * shell (appPaths: a type's slots change by the minute, and a booking's
 * link is a secret), so each loader fetches the site's frame and its own
 * data for one draw. Each page says so itself when its data didn't come.
 *
 * A type's page is drawn from the site's Booking type page once that's
 * published (PRD 156, part D), which the server renders: its times still
 * load in the browser alone.
 */
import { queryClient } from "../../lib/query-client";
import { ssrContext } from "../../lib/ssr";
import { ensureSiteOrNull, loadSite, type SiteResult } from "../site/queries";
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

/**
 * A type's page: the site's page for it (returned, for the head) when the
 * Booking type page is published and the type is open, else the app's own
 * page's frame. The open times, in the browser only.
 */
export async function loadBookingType(
  slug: string,
  location: { pathname: string; searchStr: string },
  preload: boolean,
): Promise<SiteResult> {
  // In the browser, the open times and the app's page's frame load
  // alongside the site's answer. The app's page waits on that answer too,
  // one request: a 404 where no designed page applies (given before any
  // work on the type while the Booking type page is unpublished), with no
  // not-found page fetched after it. A server render is only ever the
  // site's page: the server sends the shell for the app's.
  const browser = !ssrContext();
  const times = browser
    ? bookingQueries().then(({ bookingPageOptions }) =>
        queryClient.ensureQueryData(bookingPageOptions(slug)).catch(() => null),
      )
    : undefined;
  const chrome = browser ? loadCartChrome() : undefined;
  // The page itself first, as loadSite would look up a missing one's old
  // address; a preload asks uncounted, as loadSite does.
  const site = await ensureSiteOrNull(location.pathname, preload).catch(
    () => null,
  );
  if (site?.booking) {
    const [drawn] = await Promise.all([
      preload ? site : loadSite(location.pathname, location.searchStr),
      times,
    ]);
    return drawn;
  }
  await Promise.all([chrome, times]);
  return null;
}

export async function loadBooking(token: string) {
  await Promise.all([
    loadCartChrome(),
    bookingQueries().then(({ bookingOptions }) =>
      queryClient.ensureQueryData(bookingOptions(token)).catch(() => null),
    ),
  ]);
}
