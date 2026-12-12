/*
 * Single source of truth for assembling billing and its webhook listeners.
 *
 * Both the production entry (`apps/server/src/index.ts`) and the HTTP app
 * factory (`apps/server/src/app.ts`) wire billing through `createWiredBilling`
 * so tests and production always run the exact same listeners in the exact
 * same lock-safe order (affiliates last, PRD 138; paid welcome hooks included).
 */
import type { Database } from "@repo/db";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import type { Affiliates } from "../affiliates/service.js";
import type { Alerts } from "../alerts/service.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { Attribution } from "../analytics/attribution.js";
import type { EventStore } from "../analytics/store.js";
import { auditBillingHooks } from "../audit/billing.js";
import type { Audit } from "../audit/service.js";
import { createEmailSender, emailConfigured } from "../auth/email.js";
import type { Automations } from "../automations/service.js";
import type { Bookings } from "../bookings/service.js";
import { courseOrderGrants } from "../courses/service.js";
import type { Credits } from "../credits/service.js";
import { createTickets } from "../events/tickets.js";
import type { Experiments } from "../experiments/service.js";
import type { MetaEventsService } from "../feeds/events.js";
import type { AppEvents } from "../hooks/service.js";
import type { Licenses } from "../licenses/service.js";
import { paidWelcomeHooks, type Welcome } from "../newsletter/welcome.js";
import type { OrgWebhooks } from "../org-api/webhooks.js";
import { storeOrderHooks } from "../store/orders.js";
import { type BillingHooks, combineHooks } from "./hooks.js";
import { type Billing, createBilling } from "./service.js";
import type { StoreCheckoutGateway } from "./stripe.js";

export type BillingWiringDeps = {
  logger: Logger;
  analytics?: AnalyticsSink;
  experiments: Experiments;
  attribution: Attribution;
  alerts: Alerts;
  automations: Automations;
  audit: Audit;
  events: EventStore;
  appEvents: AppEvents;
  licenses: Licenses;
  bookings: Pick<Bookings, "orderSide">;
  meta: MetaEventsService;
  affiliates: Affiliates;
  /** Lazy getter because newsletter may be constructed after billing. */
  welcome: () => Pick<Welcome, "hooks"> | undefined;
  /** Organisation-level self-serve webhooks (PRD 164). */
  orgWebhooks?: Pick<OrgWebhooks, "hooks">;
  /** Credit / token wallet & prepaid top-up packs (PRD 169). */
  credits?: Pick<Credits, "hooks">;
  /** Optional extra listeners appended before the affiliate lock boundary. */
  extraHooks?: readonly BillingHooks[];
};

/**
 * Builds the canonical `BillingHooks` set in the server's required order.
 *
 * Order invariants:
 * - `storeOrderHooks` runs before `meta.hooks` and `affiliates.orderHooks`,
 *   which read the order state it writes.
 * - `affiliates.hooks` and `affiliates.orderHooks` run LAST (PRD 138):
 *   a commission under a cap takes a per-affiliate lock, and taking it after
 *   every other listener's locks prevents deadlocks when two webhooks arrive
 *   together for one buyer (e.g. a course sale and a subscription invoice).
 */
export function buildBillingHooks(
  db: Database,
  env: Environment,
  deps: BillingWiringDeps,
  storeGateway: () => StoreCheckoutGateway | null | undefined,
): BillingHooks {
  const {
    logger,
    experiments,
    attribution,
    alerts,
    automations,
    audit,
    events,
    appEvents,
    licenses,
    bookings,
    meta,
    affiliates,
    welcome,
    orgWebhooks,
    credits,
    extraHooks = [],
  } = deps;
  const sendEmail = createEmailSender(env);
  const emailReady = emailConfigured(env);

  return combineHooks(
    experiments.hooks,
    attribution.hooks,
    alerts.hooks,
    automations.hooks,
    auditBillingHooks(audit),
    // The store's order writer (PRD 93): paid, expired and refunded orders.
    storeOrderHooks({
      appOrigin: env.APP_ORIGIN,
      events,
      sendEmail,
      emailReady,
      experiments,
      logger,
      onPaid: appEvents.orderPaid,
      onRefunded: appEvents.orderRefunded,
      onFulfilled: appEvents.orderFulfilled,
      downloadSecret: env.BETTER_AUTH_SECRET,
      // Courses in a bundle (PRD 93, part D1) or sold alone (PRD 99, part C1).
      enrolCourses: courseOrderGrants({
        events,
        onMoment: (moment, userId, properties) =>
          appEvents.courseMoment(moment, userId, properties),
      }),
      // An event's tickets (PRD 147, part B): valid once paid.
      tickets: createTickets(db, {
        origin: env.APP_ORIGIN,
        secret: env.BETTER_AUTH_SECRET,
        sendEmail,
        emailReady,
        gateway: storeGateway,
        logger,
      }).orderSide,
      // License keys (PRD 150): made when it's paid, revoked by a full refund.
      licenses: licenses.orderSide,
      // Bookings (PRD 153): a paid session confirmed, or refunded when its slot went first.
      bookings: bookings.orderSide,
      db,
      // A refund or lost chargeback of a bundle that started a subscription
      // (part D2) ends it at Stripe, after the webhook's transaction.
      cancelSubscription: (input): Promise<void> =>
        storeGateway()?.cancelSubscription?.(input) ??
        Promise.reject(new Error("Stripe isn't set up")),
      // A payment plan stopped short (PRD 126) has its open invoices voided.
      voidInvoice: (input): Promise<void> =>
        storeGateway()?.voidInvoice?.(input) ??
        Promise.reject(new Error("Stripe isn't set up")),
    }),
    // A plan's license key (PRD 150, part B): made when the workspace gets a
    // plan that gives one, and said to stop when it ends.
    licenses.hooks,
    appEvents.hooks,
    // Meta's Purchase (PRD 103), once the order writer has marked it paid.
    meta.hooks,
    // The paid welcome emails (PRD 100, part B).
    paidWelcomeHooks(welcome),
    // Organisation-level self-serve webhooks (PRD 164).
    ...(orgWebhooks ? [orgWebhooks.hooks] : []),
    // Credit wallet monthly allowances & top-up pack fulfilment (PRD 169).
    ...(credits ? [credits.hooks] : []),
    ...extraHooks,
    // Affiliates stay last (PRD 138 lock-ordering invariant).
    affiliates.hooks,
    affiliates.orderHooks,
  );
}

/** Creates the billing service wired with every starter webhook listener. */
export function createWiredBilling(
  db: Database,
  env: Environment,
  deps: BillingWiringDeps,
): Billing {
  const billing: Billing = createBilling(db, env, {
    analytics: deps.analytics,
    logger: deps.logger,
    hooks: buildBillingHooks(db, env, deps, () => billing.storeGateway),
  });
  return billing;
}
