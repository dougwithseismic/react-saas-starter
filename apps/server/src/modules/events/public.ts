/**
 * Events for anyone (PRD 147) as the server runs them. The server's own
 * (index.ts, which ticks it), the app's and the routes' are each made
 * here, so none of them misses a part: a members' tier for a space's
 * members needs the community, and one made without it refused every
 * member.
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import { createEmailSender, emailConfigured } from "../auth/email.js";
import { activePaymentProvider } from "../billing/config.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { type Community, readsSpaceNow } from "../community/service.js";
import type { Transport } from "../email/transport.js";
import { createEvents, type EventsLogger } from "./service.js";

export function createPublicEvents(
  db: Database,
  env: Environment,
  deps: {
    /** The newsletter's double opt-in, for a ticked box. */
    subscribe: (input: {
      email: string;
      consent: string;
      source: string;
    }) => Promise<unknown>;
    logger?: EventsLogger;
    /** The store's Stripe calls, for paid tickets (part B). */
    gateway: () => StoreCheckoutGateway | null | undefined;
    /** The site's name as saved, at the top of Stripe's form. */
    siteTitle: () => Promise<string>;
    /** Who reads a space, for a members' tier (part B2b). */
    community: Pick<Community, "hearingScope">;
    /**
     * The newsletter's provider and pause, for messages to attendees
     * (part C2); unset, none send.
     */
    newsletter?: {
      transport: () => Transport | null;
      block: () => Promise<string | null>;
    };
    analytics?: AnalyticsSink;
  },
) {
  const provider = activePaymentProvider(env);
  const hostedCheckout = provider !== "stripe" && provider !== "stripe_managed";
  return createEvents(db, {
    origin: env.APP_ORIGIN,
    siteName: env.APP_NAME,
    secret: env.BETTER_AUTH_SECRET,
    sendEmail: createEmailSender(env),
    emailReady: emailConfigured(env),
    subscribe: deps.subscribe,
    logger: deps.logger,
    gateway: deps.gateway,
    publishableKey: env.STRIPE_PUBLISHABLE_KEY,
    hostedCheckout,
    siteTitle: deps.siteTitle,
    opensSpace: readsSpaceNow(deps.community),
    newsletter: deps.newsletter,
    analytics: deps.analytics,
  });
}
