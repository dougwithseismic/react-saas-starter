/*
 * Where a sign-in lands (PRD 101, part A). A `redirect` it came with (a
 * paywall's page, a course's lesson, an app page that asked for a session)
 * always wins. Staff (admins and the read-only demo) open the app. Anyone
 * else signing in from the site goes where the owner chose in Site
 * settings → Members' home: members' home (once its page is ready), the
 * app, or back to the page. Anything else opens the app, as before.
 */
import {
  appPathSegments,
  membersLandingPath,
  opensAdmin,
  paywallResumeParam,
  slugFromPath,
} from "@repo/contracts";
import { queryClient } from "../../lib/query-client";
import { safeRedirect, sessionOptions } from "../auth/queries";
import { membersLandingOptions } from "./queries";

const authPaths = new Set(["sign-in", "sign-up", "two-factor"]);

// The page this tab was on before it opened the sign-in form.
let cameFrom: string | null = null;

const firstSegment = (path: string) =>
  slugFromPath(path.split(/[?#]/)[0] ?? "/").split("/")[0] ?? "";

/** The page that opened the form by a full load (a link from the site). */
function referrerPath() {
  if (typeof document === "undefined" || !document.referrer) return null;
  try {
    const url = new URL(document.referrer);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/**
 * Called on each navigation: on the way into the sign-in form, notes the
 * page it came from (the referrer on a full load). Moving between the
 * form's own pages keeps it.
 */
export function noteNavigation(
  from: { pathname: string; searchStr?: string } | undefined,
  to: { pathname: string },
) {
  if (!authPaths.has(firstSegment(to.pathname))) return;
  if (from && authPaths.has(firstSegment(from.pathname))) return;
  cameFrom = from ? `${from.pathname}${from.searchStr ?? ""}` : referrerPath();
}

/** The site page the form was opened from, if it was. */
export function signInOrigin(path = cameFrom) {
  if (!path?.startsWith("/") || path.startsWith("//")) return null;
  return appPathSegments.includes(firstSegment(path)) ? null : path;
}

/** Where a sign-in that leaves the browser comes back to, then lands. */
export const signInDonePath = "/sign-in/done";

/**
 * The address a social, magic-link or SSO sign-in comes back to. Who signed
 * in isn't known until then, so one from the site comes back to
 * `/sign-in/done`, which decides (`landingAfterSignIn`).
 */
export function signInCallback(
  origin: string,
  redirect: string | null | undefined,
) {
  if (redirect) return `${origin}${safeRedirect(redirect)}`;
  const from = signInOrigin();
  return from
    ? `${origin}${signInDonePath}?from=${encodeURIComponent(from)}`
    : `${origin}/dashboard`;
}

/**
 * Where to go once signed in: call it after the cache is reset, so it reads
 * the new session. `from` is the site page the form was opened from. Never
 * throws: the app is the fallback.
 */
export async function landingAfterSignIn(
  redirect: string | null | undefined,
  from: string | null = cameFrom,
) {
  if (redirect) return safeRedirect(redirect);
  const origin = signInOrigin(from);
  if (!origin) return "/dashboard";
  const [session, settings] = await Promise.all([
    queryClient.fetchQuery(sessionOptions).catch(() => null),
    queryClient.ensureQueryData(membersLandingOptions).catch(() => null),
  ]);
  // Staff run the site: they open the app whatever the landing choice.
  if (!session || !settings || opensAdmin(session.user.role))
    return "/dashboard";
  return safeRedirect(membersLandingPath(settings, origin));
}

/**
 * Whether a sign-up's safe `redirect` joins the community: a page under
 * /community that isn't on its way to a paywall's checkout (which needs a
 * workspace to bill). Those go straight in; the app's onboarding waits
 * until they open the app, which asks for it then.
 */
export function joinsCommunity(redirect: string) {
  const url = new URL(redirect, "http://site.invalid");
  return (
    firstSegment(url.pathname) === "community" &&
    !url.searchParams.has(paywallResumeParam)
  );
}
