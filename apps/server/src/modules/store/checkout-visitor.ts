/*
 * The browser that opened a checkout, as the store's checkout and an
 * event's ticket checkout (PRD 147, part C3) both keep it with the order:
 * the platforms' consented cookies for a server-side Purchase (PRD 103),
 * the affiliate link it came through (PRD 99), and the visit it started in
 * for where sales came from.
 */
import {
  type CheckoutVisit,
  consentCookie,
  opensAdmin,
  type PaywallSale,
  referrerHostOf,
  utmKeys,
} from "@repo/contracts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import { readReferral } from "../affiliates/referrals.js";
import type { Auth } from "../auth/auth.js";
import { isBot, visitorId } from "../experiments/visitor.js";
import type { CheckoutVisitor } from "./checkout.js";

/**
 * The visit as an order keeps it: the referrer's host alone (an address
 * can carry a search or a token), and campaign tags without an email
 * address in them, which would be personal data.
 */
export function keptVisit(visit: CheckoutVisit | undefined) {
  if (!visit) return undefined;
  const utm: Record<string, string> = {};
  for (const key of utmKeys) {
    const value = visit.utm[key]?.trim();
    if (value && !value.includes("@")) utm[key] = value;
  }
  return { referrer: referrerHostOf(visit.referrer), utm };
}

/**
 * A page's address without its query or fragment, as a ticket checkout
 * keeps it: a waitlist offer's link carries a signed token, and the page
 * goes on to Meta and TikTok with the Purchase.
 */
export function pageWithoutQuery(url: string | undefined) {
  if (!url) return undefined;
  try {
    const page = new URL(url);
    return `${page.origin}${page.pathname}`;
  } catch {
    return undefined;
  }
}

/** The request's visitor and their attribution, for a checkout to keep. */
export async function checkoutVisitorOf(
  c: Context<AppEnv>,
  auth: Auth,
  input: { pageUrl?: string; paywall?: PaywallSale; visit?: CheckoutVisit },
) {
  const cookie = c.req.header("cookie");
  // The platforms' cookies and Purchase need a yes the opt-in banner
  // asked for (PRD 103); the banner off or on notice never gives one.
  const tracked = c.get("marketing") === true;
  const session = cookie ? await requestSession(c, auth) : null;
  const staff =
    opensAdmin(session?.user.role) || Boolean(session?.session.impersonatedBy);
  const visit = keptVisit(input.visit);
  const visitor = {
    visitorId: visitorId(cookie),
    attribution: {
      fbp: (tracked && getCookie(c, "_fbp")) || null,
      fbc: (tracked && getCookie(c, "_fbc")) || null,
      epik: (tracked && getCookie(c, "_epik")?.slice(0, 500)) || null,
      ttclid: (tracked && getCookie(c, "_ttclid")?.slice(0, 500)) || null,
      ip: c.req.header(CLIENT_IP_HEADER) ?? null,
      userAgent: c.req.header("user-agent")?.slice(0, 500) ?? null,
      pageUrl: input.pageUrl ?? null,
      consent: getCookie(c, consentCookie) ?? null,
      // Whether the platforms' Purchase may go (PRD 103): the banner's
      // yes, and not a bot or the site's own staff.
      tracked: tracked && !isBot(c.req.header("user-agent")) && !staff,
      // The paywall whose Buy sent them (PRD 94, part C): first-party,
      // like its subscriptions, whatever the banner said.
      ...(input.paywall ? { paywall: input.paywall } : {}),
      // The visit it started in (part C3): first-party, like the paywall.
      ...(visit ? { visit } : {}),
    },
    // The affiliate link it came through (PRD 99, part C1): a first-party
    // cookie the affiliate program set, kept whatever the banner said, as
    // sign-ups keep it.
    referral: readReferral(cookie),
  } satisfies Omit<CheckoutVisitor, "userId" | "email">;
  return { ...visitor, session };
}
