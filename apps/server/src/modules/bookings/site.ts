/**
 * Bookings (PRD 153) as the server runs them. The server's own (index.ts,
 * which ticks it and gives the store's order writer its side), the app's
 * and the routes' are each made here, so none of them misses a part.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import { createEmailSender, emailConfigured } from "../auth/email.js";
import { activePaymentProvider } from "../billing/config.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { localWebhooksAllowed } from "../webhooks/address.js";
import { createCalendarReader } from "./calendar.js";
import {
  type BookingsDeps,
  type BookingsLogger,
  createBookings,
} from "./service.js";

export function createSiteBookings(
  db: Database,
  env: Environment,
  deps: {
    /** The store's Stripe calls, for paid sessions. */
    gateway: () => StoreCheckoutGateway | null | undefined;
    /** The site's name as saved, at the top of Stripe's form. */
    siteTitle?: () => Promise<string>;
    logger?: BookingsLogger;
    /** Member profiles, for the host on a type's page (PRD 156, part D). */
    profiles?: BookingsDeps["profiles"];
    analytics?: AnalyticsSink;
  },
) {
  const provider = activePaymentProvider(env);
  const hostedCheckout = provider !== "stripe" && provider !== "stripe_managed";
  return createBookings(db, {
    origin: env.APP_ORIGIN,
    secret: env.BETTER_AUTH_SECRET,
    siteName: deps.siteTitle ?? (async () => env.APP_NAME),
    sendEmail: createEmailSender(env),
    emailReady: emailConfigured(env),
    gateway: deps.gateway,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
    hostedCheckout,
    logger: deps.logger,
    profiles: deps.profiles,
    analytics: deps.analytics,
    // The host's calendar address, read through the webhooks' address
    // guard: a local one only with WEBHOOKS_ALLOW_LOCAL in development.
    readCalendar: createCalendarReader({
      allowLocal: localWebhooksAllowed(env),
    }),
  });
}
