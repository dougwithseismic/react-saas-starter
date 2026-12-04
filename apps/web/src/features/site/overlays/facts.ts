/*
 * The facts overlay rules read (PRD 88, part B), as this browser knows
 * them: its visit (lib/visit.ts), what it has seen of each overlay
 * (seen.ts), the screen, the address, and what the server knows when a
 * rule asked for it. Shared by the live runtime, the Preview on page bar
 * and the editor's "Would it show?" checker.
 */
import {
  breakpointMax,
  deviceClass,
  type OverlayDevice,
  type OverlayFacts,
  type OverlaySettings,
  overlayConditionsOf,
  overlayHasAutoTrigger,
  overlaySourceOf,
  overlayUpgradeSettings,
  productSlugFromPath,
  productSoldOut,
  type SiteOverlay,
  type SiteVisitor,
  siteVisitorSchema,
} from "@repo/contracts";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { visitFacts } from "../../../lib/visit";
import { orderedHere, readCartHint } from "../../store/cart/hints";
import { productOptions } from "../../store/queries";
import { due, readQuiet, readSeen, teaserDue } from "./seen";

/** Asked only when a rule needs one of its facts. Never cached by the CDN. */
export const visitorOptions = queryOptions({
  queryKey: ["site", "visitor"],
  queryFn: ({ signal }) => api("/api/site/visitor", siteVisitorSchema, signal),
  staleTime: 5 * 60_000,
  retry: false,
});

export const phoneQuery = `(max-width: ${breakpointMax.phone - 0.02}px)`;
/** Whether the screen is phone-sized: the site's phone breakpoint. */
export const isPhoneScreen = () => window.matchMedia(phoneQuery).matches;

/**
 * Whether anything but a link can still open one of the page's overlays
 * (PRD 106), so the overlay code loads for it: a click on its anchor
 * layer, an automatic trigger this page allows that how often it shows
 * still lets through, or its teaser. One closed for good, shown enough,
 * paused or not for this page needs none of it, and a link to one loads
 * the code by itself (context.ts). The runtime still weighs the rest of
 * the rule. In the browser only: it reads this browser's storage.
 */
export function overlaysMayOpen(overlays: SiteOverlay[]) {
  const phone = isPhoneScreen();
  return overlays.some(({ id, targeted, settings }) => {
    const { paused, pausedLinks } = settings;
    if (settings.triggers.click !== null && !(paused && pausedLinks === "off"))
      return true;
    if (!targeted || paused || (phone && settings.phone === "hidden"))
      return false;
    if (settings.teaser.on && teaserDue(id)) return true;
    return overlayHasAutoTrigger(settings) && due({ id, settings });
  });
}

/**
 * Phone by the site's breakpoint (as its layouts are), else by the browser.
 * An iPad's Safari says it's a Mac: a "Mac" with a touch screen is one.
 */
export function deviceFrom({
  phone,
  userAgent,
  touchPoints,
}: {
  phone: boolean;
  userAgent: string;
  touchPoints: number;
}): OverlayDevice {
  if (phone) return "phone";
  if (deviceClass(userAgent) === "tablet") return "tablet";
  return /Macintosh/i.test(userAgent) && touchPoints > 1 ? "tablet" : "desktop";
}

/** This browser's device, as overlay rules read it. */
export const browserDevice = (): OverlayDevice =>
  deviceFrom({
    phone: isPhoneScreen(),
    userAgent: navigator.userAgent,
    touchPoints: navigator.maxTouchPoints ?? 0,
  });

/** The device and where the visit came from, sent with an overlay's results. */
export function overlayReach() {
  const visit = visitFacts();
  return {
    device: browserDevice(),
    source: overlaySourceOf(visit.referrer, visit.utm),
  };
}

/**
 * Calls `fn` when a countdown set to stop its overlay (PRD 95) runs out, at
 * `end` (`overlayCountdownEnd`); returns the cleanup, for an effect. Further
 * off than a timer can wait (24 days), it never calls: nobody stays that long.
 */
export function whenCountdownEnds(end: number | null, fn: () => void) {
  if (end === null) return;
  const wait = end - Date.now();
  if (wait > 2_147_483_647) return;
  const timer = window.setTimeout(fn, Math.max(0, wait));
  return () => window.clearTimeout(timer);
}

/** The server's facts as rules read them; none until asked. */
export function serverFacts(
  visitor: SiteVisitor | null | undefined,
): Partial<OverlayFacts> {
  if (!visitor) return {};
  return {
    country: visitor.countryHeader ? visitor.country : null,
    countryHeader: visitor.countryHeader,
    signedIn: visitor.signedIn,
    plan: visitor.plan,
    trial: visitor.trial,
    ordered: visitor.ordered,
    freeDelivery: visitor.freeDelivery,
  };
}

/**
 * Whether the product on the page at `path` is sold out, for the "Product
 * sold out" rule (PRD 95, part C): null off a product page, or for one
 * that isn't on sale.
 */
export async function pageSoldOut(
  queryClient: QueryClient,
  path: string,
): Promise<boolean | null> {
  const slug = productSlugFromPath(path);
  if (!slug) return null;
  const found = await queryClient
    .fetchQuery(productOptions(slug))
    .catch(() => null);
  return found ? productSoldOut(found.product) : null;
}

/** Which overlays a rule asks about, by id. */
function overlaysAsked(settings: OverlaySettings) {
  return overlayConditionsOf(overlayUpgradeSettings(settings).audience).flatMap(
    (condition) => (condition.type === "overlay" ? [condition.overlayId] : []),
  );
}

/** This browser's facts, for one overlay's rule on a page. */
export function browserFacts({
  overlay,
  path,
  language,
  visitor,
  consent,
  soldOut,
}: {
  overlay: { id: string; settings: OverlaySettings };
  /** The page's address in the site's language: "/pricing". */
  path: string;
  language: string | null;
  visitor?: SiteVisitor | null;
  consent: boolean;
  /** Whether the page's product is sold out; left out until it's loaded. */
  soldOut?: boolean | null;
}): OverlayFacts {
  const visit = visitFacts();
  const overlays: OverlayFacts["overlays"] = {};
  for (const id of overlaysAsked(overlay.settings)) {
    const seen = readSeen(id);
    overlays[id] = {
      seen: seen.at !== null,
      closed: seen.closes > 0,
      acted: seen.acted,
    };
  }
  return {
    path,
    language,
    device: browserDevice(),
    referrer: visit.referrer,
    utm: visit.utm,
    query: Object.fromEntries(new URLSearchParams(window.location.search)),
    visit: visit.visit,
    pagesThisVisit: visit.pagesThisVisit,
    secondsOnSite: visit.secondsOnSite,
    formsSent: visit.formsSent,
    formsSentAt: visit.formsSentAt,
    overlays,
    variants: visit.variants,
    consent,
    now: Date.now(),
    seed: visit.seed,
    history: readSeen(overlay.id),
    quiet: readQuiet(),
    cartCount: readCartHint(),
    soldOut,
    ...serverFacts(visitor),
    // Checked out in this browser: ordered, signed in or not.
    ...(orderedHere() ? { ordered: true } : {}),
  };
}
