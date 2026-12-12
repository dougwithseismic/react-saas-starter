import {
  type BillingInterval,
  type BillingPlans,
  type BillingPortalInput,
  type BillingSubscription,
  type BillingSummary,
  type BillingTaxProfile,
  type BillingTaxProfileInput,
  type CreditTopUpPack,
  deferredBillingStart,
  entitlementsFor,
  isPaymentFailing,
  isPerSeat,
  isSampleData,
  type PaidPlanId,
  paidPlanIdSchema,
  paidPlanIds,
  paymentProviderMeta,
  paywallReturnParam,
  plans,
  prepaidCovers,
  prepaidMessage,
  prepaidRenewable,
  samplePlanNote,
  seatCheckoutMessage,
  stripeLocale,
  type TaxIdType,
  taxIdTypeSchema,
} from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type Stripe from "stripe";
import type { Environment } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";
import { type AnalyticsSink, noopAnalytics } from "../analytics/analytics.js";
import {
  createEmailSender,
  emailConfigured,
  type SendEmail,
} from "../auth/email.js";
import { createClaims } from "./claims.js";
import {
  activePlanPrices,
  billedInterval,
  checkoutPrice,
  missingBillingSettings,
  missingStoreCheckoutSettings,
  type PlanPrices,
  planIntervals,
  usagePrices,
} from "./config.js";
import { createDunning, type DunningEmailSender } from "./dunning.js";
import { createGifts } from "./gifts.js";
import { type BillingHooks, combineHooks } from "./hooks.js";
import { coveringGrant, type PlanGrant } from "./plan-grants.js";
import { createMorStoreCheckoutGateway } from "./providers/mor-store-gateway.js";
import {
  createPaymentProviderRegistry,
  type PaymentProviderRegistryOptions,
} from "./providers/registry.js";
import {
  hadSubscription,
  organizationEntitlements,
  organizationSubscriptions,
  type SubscriptionRow,
} from "./queries.js";
import { createRetention } from "./retention.js";
import { createSeats } from "./seats.js";
import {
  type BillingGateway,
  createStripeClient,
  createStripeGateway,
  createStripeStoreCheckout,
  PaymentDeclined,
  promotionCodesOf,
  type StoreCheckoutGateway,
} from "./stripe.js";
import { createUsage } from "./usage.js";
import { applyStripeEvent, planOrderOf } from "./webhook.js";
import { createYearly, switchable } from "./yearly.js";

export type BillingOptions = {
  analytics?: AnalyticsSink;
  logger?: Pick<Logger, "warn" | "error">;
  // Replaces the Stripe API calls, for tests.
  gateway?: BillingGateway;
  // Replaces the store checkout's Stripe calls (PRD 93), for tests.
  storeGateway?: StoreCheckoutGateway;
  hooks?: BillingHooks;
  // Replaces the email sender usage warnings and gifts (PRD 121) go out
  // on, for tests; null sends none. By default the server's email, when
  // it's set up.
  sendEmail?: SendEmail | null;
  // Replaces the dunning notice sender (PRD 165), for tests; null sends none.
  sendDunningNotice?: DunningEmailSender | null;
  // The clock a webhook's own rows are stamped with where Stripe's time
  // won't do: an abandoned checkout is kept when it's written (PRD 151),
  // so a late delivery isn't behind the automations' cursor. Tests share
  // the automations' clock.
  now?: () => Date;
  // Pluggable payment provider adapters (Paddle, Lemon Squeezy, Whop, PRD 176-178).
  providerAdapters?: PaymentProviderRegistryOptions["adapters"];
};
export type Billing = ReturnType<typeof createBilling>;

const quiet: Pick<Logger, "warn" | "error"> = { warn() {}, error() {} };
const iso = (value: Date | null) => value?.toISOString() ?? null;

function subscriptionDto(
  prices: PlanPrices,
  row: SubscriptionRow,
): BillingSubscription {
  return {
    plan: paidPlanIdSchema.safeParse(row.plan).data ?? null,
    interval: billedInterval(prices, row),
    status: row.status,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    cancelAt: iso(
      row.cancelAt ?? (row.cancelAtPeriodEnd ? row.currentPeriodEnd : null),
    ),
    currentPeriodEnd: iso(row.currentPeriodEnd),
    trialEnd: iso(row.trialEnd),
    endedAt: iso(row.endedAt),
    cancellationReason: row.cancellationReason,
    paymentFailedAt: iso(row.paymentFailedAt),
  };
}

export function createBilling(
  db: Database,
  env: Environment,
  options: BillingOptions = {},
) {
  const analytics = options.analytics ?? noopAnalytics;
  const logger = options.logger ?? quiet;
  const dunning = createDunning(db, env, {
    sendNotice: options.sendDunningNotice,
    emailReady:
      options.sendDunningNotice !== undefined
        ? options.sendDunningNotice !== null
        : undefined,
    logger,
    now: options.now,
  });
  // Dunning hooks run before caller/affiliate hooks so lock ordering (PRD 138) is preserved.
  const hooks = combineHooks(dunning.hooks, options.hooks ?? {});
  let sendDueGifts: (() => void) | undefined;
  const providers = createPaymentProviderRegistry(db, env, {
    adapters: options.providerAdapters,
    hooks,
    logger,
    now: options.now,
    giftPaid: () => sendDueGifts?.(),
  });
  const morAdapter = providers.activeMorAdapter();
  const prices = activePlanPrices(env);
  const stripeEnabled = !morAdapter && missingBillingSettings(env).length === 0;
  const enabled = morAdapter ? morAdapter.isConfigured() : stripeEnabled;
  // The starter's own demo, the site with the shared read-only login: its
  // plans are samples of how a buyer's product bills (starter-demo.ts).
  const samples = !!env.DEMO_EMAIL;
  const stripe =
    stripeEnabled && env.STRIPE_SECRET_KEY
      ? createStripeClient(env.STRIPE_SECRET_KEY)
      : null;
  const gateway = stripe
    ? (options.gateway ?? createStripeGateway(stripe))
    : null;
  // The store & bookings checkout (PRD 93, PRD 180/181): uses the active MoR
  // when Paddle/Lemon Squeezy/Whop is selected, or Stripe otherwise. Never
  // fall back to Stripe when an MoR is active (even if old Stripe keys remain).
  const morOneTimeReady = Boolean(
    morAdapter?.isConfigured() &&
      morAdapter.createOneTimeCheckout &&
      missingStoreCheckoutSettings(env).length === 0,
  );
  const storeGateway = morAdapter
    ? morOneTimeReady
      ? (options.storeGateway ?? createMorStoreCheckoutGateway(morAdapter))
      : null
    : stripe
      ? (options.storeGateway ?? createStripeStoreCheckout(stripe))
      : null;
  // Seats follow members on a per-seat plan (PRD 63, PRD 179). Without keys
  // changes are recorded locally; with Paddle or Lemon Squeezy they sync via adapter.
  const seatGateway = morAdapter
    ? morAdapter.updateSeats
      ? ({
          updateSeats: async (input: {
            subscriptionId: string;
            quantity: number;
          }) => {
            await morAdapter.updateSeats?.({
              providerSubscriptionId: input.subscriptionId,
              quantity: input.quantity,
            });
          },
        } as unknown as BillingGateway)
      : null
    : gateway;
  const seats = createSeats(db, {
    enabled,
    gateway: seatGateway,
    prices,
    logger,
  });
  // The organisation's Billing tab (PRD 90), which makes it the active
  // organisation first when it isn't.
  const billingUrl = (organizationId: string) =>
    `${env.APP_ORIGIN}/organisation/billing?organisationId=${encodeURIComponent(organizationId)}`;
  const sendEmail =
    options.sendEmail !== undefined
      ? options.sendEmail
      : emailConfigured(env)
        ? createEmailSender(env)
        : null;
  // Metered usage (PRD 70): counted here, reported to Stripe on a timer.
  const usage = createUsage(db, {
    enabled,
    gateway,
    logger,
    sendEmail,
    billingUrl,
  });
  const usagePriceIds = usagePrices(env);
  // Subscriptions that already bill in this Stripe account, moved from a
  // newsletter platform (PRD 100, part C3), linked to their person's
  // workspace through the webhook.
  const claims = createClaims(db, { gateway, prices, logger });
  // Gift memberships (PRD 121, PRD 180): a prepaid term bought for someone else.
  const gifts = createGifts(db, {
    env,
    enabled,
    gateway,
    morAdapter,
    prices,
    logger,
    sendEmail,
    billingUrl,
    stripeCall,
    analytics,
  });
  sendDueGifts = () => {
    gifts
      .sendDue()
      .catch((error) =>
        logger.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Sending a paid gift's email failed; the sweep tries again",
        ),
      );
  };
  // Monthly or yearly (PRD 125): yearly's price beside the monthly one,
  // and the offer before a monthly renewal.
  const yearly = createYearly(db, {
    enabled,
    gateway,
    morSwitchSupported: Boolean(morAdapter?.switchInterval),
    prices,
    logger,
    sendEmail,
    billingUrl,
  });
  const retention = createRetention(db, {
    now: options.now,
    assertManager: async (organizationId, userId) => {
      await manager(organizationId, userId);
    },
    pauseAtStripe: async (input) => {
      if (morAdapter) {
        if (!morAdapter.isConfigured()) throw switchedOff();
        if (!morAdapter.pauseSubscription) {
          throw new HTTPException(503, {
            message: `Pausing subscriptions isn't available on ${paymentProviderMeta[providers.activeProvider].shortName}. Use Manage billing instead.`,
          });
        }
        await morAdapter.pauseSubscription({
          providerSubscriptionId: input.subscriptionId,
          resumesAt: input.resumesAt,
        });
        return;
      }
      const stripeGateway = live();
      const pause = stripeGateway.pauseSubscription?.bind(stripeGateway);
      if (!pause) {
        throw new HTTPException(503, {
          message:
            "Pausing subscriptions isn't available on this billing gateway.",
        });
      }
      await stripeCall(() => pause(input));
    },
    openCancelPortal: (organizationId, userId, returnPath) =>
      openPortal(organizationId, userId, { flow: "cancel", returnPath }),
  });

  // A site page, back from a paywall's checkout (PRD 94).
  const backTo = (path: string, outcome: string) =>
    `${env.APP_ORIGIN}${path}${path.includes("?") ? "&" : "?"}${paywallReturnParam}=${outcome}`;

  const switchedOff = () =>
    new HTTPException(503, {
      message: `Billing is switched off. Set your ${paymentProviderMeta[providers.activeProvider].shortName} keys on the server to turn it on.`,
    });
  function live() {
    if (!gateway) throw switchedOff();
    return gateway;
  }
  async function stripeCall<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      logger.error(
        {
          provider: "stripe",
          errorName: error instanceof Error ? error.name : "Error",
          errorType:
            typeof error === "object" && error && "type" in error
              ? String(error.type)
              : undefined,
        },
        "Stripe request failed",
      );
      throw new HTTPException(502, {
        message: "Stripe could not complete the request. Try again shortly.",
      });
    }
  }
  async function membership(organizationId: string, userId: string) {
    const [row] = await db
      .select({ role: schema.member.role, name: schema.organization.name })
      .from(schema.member)
      .innerJoin(
        schema.organization,
        eq(schema.organization.id, schema.member.organizationId),
      )
      .where(
        and(
          eq(schema.member.organizationId, organizationId),
          eq(schema.member.userId, userId),
        ),
      )
      .limit(1);
    if (!row)
      throw new HTTPException(403, {
        message: "You are not a member of this organisation",
      });
    const roles = row.role.split(",");
    return {
      name: row.name,
      canManage: roles.includes("owner") || roles.includes("admin"),
    };
  }
  async function manager(organizationId: string, userId: string) {
    const member = await membership(organizationId, userId);
    if (!member.canManage)
      throw new HTTPException(403, {
        message: "Only owners and admins can manage billing",
      });
    return member;
  }
  // The invoice a payment paid, for refunds and chargebacks. Older API
  // versions name it on the charge; newer ones only through the invoice's
  // payments.
  async function paymentInvoice(
    stripeGateway: BillingGateway,
    payment: {
      charge?: unknown;
      payment_intent: string | { id: string } | null;
    },
  ) {
    const legacy = payment.charge as
      | { invoice?: string | { id: string } | null }
      | null
      | undefined;
    if (legacy && typeof legacy === "object" && legacy.invoice)
      return typeof legacy.invoice === "string"
        ? legacy.invoice
        : legacy.invoice.id;
    const paymentIntent =
      typeof payment.payment_intent === "string"
        ? payment.payment_intent
        : (payment.payment_intent?.id ?? null);
    if (!paymentIntent) return null;
    return stripeCall(() => stripeGateway.findInvoiceForPayment(paymentIntent));
  }
  function refundedInvoice(stripeGateway: BillingGateway, event: Stripe.Event) {
    if (event.type === "charge.refunded")
      return paymentInvoice(stripeGateway, {
        charge: event.data.object,
        payment_intent: event.data.object.payment_intent,
      });
    if (
      event.type === "charge.dispute.closed" &&
      event.data.object.status === "lost"
    )
      return paymentInvoice(stripeGateway, event.data.object);
    return null;
  }
  // A paid invoice's promotion codes, for coupon attribution (PRD 45). Only
  // an invoice with a discount Stripe sent as a bare id costs a call.
  async function paidPromotionCodes(
    stripeGateway: BillingGateway,
    event: Stripe.Event,
  ) {
    if (event.type !== "invoice.paid") return [];
    const invoice = event.data.object;
    const known = promotionCodesOf(invoice.discounts);
    if (known) return known;
    const id = invoice.id;
    if (!id) return [];
    return stripeCall(() => stripeGateway.invoicePromotionCodes(id));
  }
  // A store order that started a subscription (PRD 93, part D2) is paid by
  // the subscription's first invoice: the payment that paid it, so the
  // order's refunds can be matched to it.
  // A store payment plan's later payments (PRD 126) are invoices too, each
  // paid by its own payment, which its refund is matched to.
  /**
   * The Checkout Session of a store payment that was only authorised
   * (PRD 147, part B2b), now charged or released: null for any other.
   */
  async function authorisedSession(
    stripeGateway: BillingGateway,
    event: Stripe.Event,
  ) {
    if (
      event.type !== "payment_intent.succeeded" &&
      event.type !== "payment_intent.canceled"
    )
      return null;
    const intent = event.data.object;
    const find = stripeGateway.sessionForPayment?.bind(stripeGateway);
    if (
      intent.capture_method !== "manual" ||
      !intent.metadata?.storeOrderId ||
      !find
    )
      return null;
    return stripeCall(() => find(intent.id));
  }

  async function storeInvoicePayment(
    stripeGateway: BillingGateway,
    event: Stripe.Event,
  ) {
    if (event.type === "invoice.paid") {
      const invoice = event.data.object;
      const legacy = invoice as unknown as {
        payment_intent?: string | { id: string } | null;
      };
      const find = stripeGateway.findPaymentForInvoice?.bind(stripeGateway);
      const id = invoice.id;
      if (
        !planOrderOf(invoice.parent?.subscription_details?.metadata) ||
        legacy.payment_intent ||
        !id ||
        !find
      )
        return null;
      return stripeCall(() => find(id));
    }
    if (
      event.type !== "checkout.session.completed" &&
      event.type !== "checkout.session.async_payment_succeeded"
    )
      return null;
    const session = event.data.object;
    if (
      session.mode !== "subscription" ||
      !session.metadata?.storeOrderId ||
      session.payment_intent
    )
      return null;
    const invoice =
      typeof session.invoice === "string"
        ? session.invoice
        : (session.invoice?.id ?? null);
    const find = stripeGateway.findPaymentForInvoice?.bind(stripeGateway);
    if (!invoice || !find) return null;
    return stripeCall(() => find(invoice));
  }
  // A store payment plan (PRD 126) is a subscription that ends after its
  // payments: once its checkout is paid, a schedule cancels it after the
  // Nth. It runs after the event's transaction, so a Stripe error never
  // keeps the order from being paid: it's logged, and the store's order
  // writer cancels the subscription once the Nth payment is in anyway.
  // Redelivery finds the schedule and sets the same end.
  async function endStorePlan(
    stripeGateway: BillingGateway,
    event: Stripe.Event,
  ) {
    if (
      event.type !== "checkout.session.completed" &&
      event.type !== "checkout.session.async_payment_succeeded"
    )
      return;
    const session = event.data.object;
    const payments = Number(session.metadata?.storeInstalments);
    const subscriptionId =
      typeof session.subscription === "string"
        ? session.subscription
        : (session.subscription?.id ?? null);
    const end = stripeGateway.endSubscriptionAfter?.bind(stripeGateway);
    if (
      session.mode !== "subscription" ||
      session.payment_status !== "paid" ||
      !session.metadata?.storeOrderId ||
      !Number.isInteger(payments) ||
      payments < 2 ||
      !subscriptionId ||
      !end
    )
      return;
    try {
      await end({ subscriptionId, payments });
    } catch (error) {
      logger.warn(
        {
          eventId: event.id,
          orderId: session.metadata.storeOrderId,
          subscriptionId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Stripe didn't set a payment plan to end after its last payment; the order writer cancels it once the last is paid",
      );
    }
  }
  // The demo seed's organisation (PRD 85) has a sample customer that Stripe
  // has never heard of, so nothing sends it there.
  function refuseSample(customer: string | null) {
    if (isSampleData(customer))
      throw new HTTPException(409, {
        message:
          "This is the demo's sample organisation, so it has no billing account to change.",
      });
  }
  async function customerId(organizationId: string) {
    const [row] = await db
      .select({ id: schema.billingCustomers.stripeCustomerId })
      .from(schema.billingCustomers)
      .where(eq(schema.billingCustomers.organizationId, organizationId))
      .limit(1);
    return row?.id ?? null;
  }
  // The organisation's Stripe customer, made the first time it's needed.
  async function ensureCustomer(
    stripeGateway: BillingGateway,
    organizationId: string,
    name: string,
    email: string,
  ) {
    const customer = await customerId(organizationId);
    refuseSample(customer);
    if (customer) return customer;
    const created = await stripeCall(() =>
      stripeGateway.createCustomer({ organizationId, name, email }),
    );
    await db
      .insert(schema.billingCustomers)
      .values({ organizationId, stripeCustomerId: created })
      .onConflictDoNothing();
    return (await customerId(organizationId)) ?? created;
  }
  // A subscription to a plan a running prepaid term already gives (PRD 93,
  // part D2) would bill for what's paid for: refused until the term ends.
  // A higher plan is fine.
  function refusePrepaid(grant: PlanGrant | null, plan: PaidPlanId) {
    if (grant && prepaidCovers(grant.plan, plan))
      throw new HTTPException(409, {
        message: `${prepaidMessage(grant.plan, grant.endsAt)} Subscribe to ${plans[plan].name} once it ends, or choose a higher plan.`,
        cause: { code: "PREPAID" },
      });
  }

  // A subscription the person already pays for, moving to this workspace
  // (PRD 100, part C3): checkout waits for its webhook rather than bill a
  // second one.
  async function refuseMoving(organizationId: string, name: string) {
    if (await claims.moving(organizationId))
      throw new HTTPException(409, {
        message: `A subscription you already pay for is moving to ${name}. It shows here in a minute: reload then, rather than paying twice.`,
        cause: { code: "MOVING" },
      });
  }

  // A per-seat plan starts with a seat for each member, up to its cap.
  async function startingSeats(organizationId: string, plan: PaidPlanId) {
    const quantity = isPerSeat(plan)
      ? await seats.checkoutQuantity(organizationId)
      : 1;
    const cap = entitlementsFor(plan).seats;
    if (isPerSeat(plan) && cap !== null && quantity > cap)
      throw new HTTPException(409, {
        message: seatCheckoutMessage(plan, quantity),
      });
    return quantity;
  }

  async function openPortal(
    organizationId: string,
    userId: string,
    // Members' home (PRD 101) and dunning banner (PRD 165): the site page
    // to come back to, and optionally Stripe's cancel or payment-method step.
    portalOptions: BillingPortalInput = {},
  ) {
    if (morAdapter) {
      if (!morAdapter.isConfigured()) throw switchedOff();
      await manager(organizationId, userId);
      const [cust] = await db
        .select({
          providerCustomerId: schema.billingCustomers.providerCustomerId,
          stripeCustomerId: schema.billingCustomers.stripeCustomerId,
        })
        .from(schema.billingCustomers)
        .where(eq(schema.billingCustomers.organizationId, organizationId))
        .limit(1);
      const providerCustomerId =
        cust?.providerCustomerId ?? cust?.stripeCustomerId ?? null;
      if (!providerCustomerId)
        throw new HTTPException(409, {
          message: "There is no billing account yet. Choose a plan first.",
        });
      refuseSample(providerCustomerId);
      const { open } = await organizationSubscriptions(db, organizationId);
      const portal = await morAdapter.createCustomerPortal({
        organizationId,
        providerCustomerId,
        providerSubscriptionId: open?.id ?? null,
        returnUrl: portalOptions.returnPath
          ? `${env.APP_ORIGIN}${portalOptions.returnPath}`
          : billingUrl(organizationId),
      });
      return portal.url;
    }
    const stripeGateway = live();
    await manager(organizationId, userId);
    const customer = await customerId(organizationId);
    if (!customer)
      throw new HTTPException(409, {
        message: "There is no billing account yet. Choose a plan first.",
      });
    refuseSample(customer);
    let cancelSubscription: string | undefined;
    if (portalOptions.flow === "cancel") {
      const { open } = await organizationSubscriptions(db, organizationId);
      if (!open || open.cancelAtPeriodEnd || open.cancelAt)
        throw new HTTPException(409, {
          message: open
            ? "This membership is already set to end."
            : "There's no membership to cancel.",
        });
      cancelSubscription = open.id;
    }
    return stripeCall(() =>
      stripeGateway.createPortal({
        customerId: customer,
        returnUrl: portalOptions.returnPath
          ? `${env.APP_ORIGIN}${portalOptions.returnPath}`
          : billingUrl(organizationId),
        ...(cancelSubscription ? { cancelSubscription } : {}),
        ...(portalOptions.flow === "payment_method_update"
          ? { paymentMethodUpdate: true }
          : {}),
      }),
    );
  }
  return {
    enabled,
    providers,
    seats,
    usage,
    claims,
    gifts,
    yearly,
    dunning,
    retention,
    /**
     * Counts `quantity` units of a meter for an organisation, once per
     * idempotency key; 402 (USAGE_LIMIT_REACHED) on a hard-capped meter
     * that's used up. Stripe hears about it later, off the request path.
     */
    recordUsage: usage.record,
    // The store checkout's Stripe calls (PRD 93); null while billing is off.
    storeGateway,
    entitlements: (organizationId: string) =>
      organizationEntitlements(db, organizationId),
    /**
     * The plans checkout sells, and those it sells yearly; none while
     * billing is off. And whether they're the starter demo's samples.
     */
    plans: (): BillingPlans => {
      if (morAdapter) {
        const morPlans = enabled
          ? morAdapter.soldPlans()
          : { sold: [], yearly: [] };
        return { samples, sold: morPlans.sold, yearly: morPlans.yearly };
      }
      return {
        samples,
        sold: enabled
          ? paidPlanIds.filter((id) => planIntervals(prices, id).length > 0)
          : [],
        yearly: enabled
          ? paidPlanIds.filter(
              (id) => checkoutPrice(prices, id, "year") !== null,
            )
          : [],
      };
    },
    async summary(
      organizationId: string,
      userId: string,
    ): Promise<BillingSummary> {
      const member = await membership(organizationId, userId);
      const { rows, current, plan, grant } = await organizationSubscriptions(
        db,
        organizationId,
      );
      const [customer, seatSummary, usageSummary, yearlySummary] =
        await Promise.all([
          customerId(organizationId),
          seats.summary(organizationId, plan, current),
          usage.summary(organizationId, plan, current),
          enabled && member.canManage ? yearly.standing(current) : null,
        ]);
      const checkoutPrices = enabled
        ? morAdapter
          ? (() => {
              const morPlans = morAdapter.soldPlans();
              const monthlyPlans = morPlans.monthly ?? morPlans.sold;
              const out: Array<{
                plan: PaidPlanId;
                interval: BillingInterval;
              }> = [];
              for (const id of morPlans.sold) {
                if (monthlyPlans.includes(id)) {
                  out.push({ plan: id, interval: "month" });
                }
                if (morPlans.yearly.includes(id)) {
                  out.push({ plan: id, interval: "year" });
                }
              }
              return out;
            })()
          : paidPlanIds.flatMap((id) =>
              planIntervals(prices, id).map((interval) => ({
                plan: id,
                interval,
              })),
            )
        : [];
      return {
        enabled,
        provider: providers.activeProvider,
        providerName: paymentProviderMeta[providers.activeProvider].shortName,
        organization: { id: organizationId, name: member.name },
        canManage: member.canManage,
        plan,
        entitlements: entitlementsFor(plan),
        subscription: current ? subscriptionDto(prices, current) : null,
        paymentFailed: current
          ? isPaymentFailing({
              status: current.status,
              paymentFailedAt: current.paymentFailedAt,
            })
          : false,
        hasBillingAccount: customer !== null,
        // A subscription a store bundle started (PRD 93, part D2) had no
        // trial, so it leaves the trial for later.
        trialAvailable: rows.every((row) => row.storeOrderId !== null),
        purchasable: [...new Set(checkoutPrices.map((price) => price.plan))],
        checkoutPrices,
        yearly: yearlySummary,
        seats: seatSummary,
        usage: usageSummary,
        prepaid: grant
          ? {
              plan: grant.plan,
              endsAt: grant.endsAt.toISOString(),
              // In its last week a plan it covers can be subscribed to,
              // first paid when it ends (PRD 121). Deferred billing start is
              // Stripe-only; on MoR keep renewable false so nothing bills early.
              renewable: morAdapter ? false : prepaidRenewable(grant.endsAt),
            }
          : null,
      };
    },
    async startCheckout(
      organizationId: string,
      user: { id: string; email: string },
      plan: PaidPlanId,
      choice: {
        // The plan's monthly or yearly price (PRD 125): monthly by
        // default, or the only one it has.
        interval?: BillingInterval;
        // The visitor's site language (PRD 54), for Checkout's own
        // language.
        language?: string;
        // A paywall's checkout (PRD 94): the page to come back to, with
        // ?paywall=done or ?paywall=cancelled, and what it carries for the
        // webhook's attribution.
        from?: { path: string; metadata: Record<string, string> };
      } = {},
    ) {
      const { language, from } = choice;
      if (morAdapter) {
        if (!morAdapter.isConfigured()) throw switchedOff();
        const member = await manager(organizationId, user.id);
        const morPlans = morAdapter.soldPlans();
        const monthlyPlans = morPlans.monthly ?? morPlans.sold;
        const availableIntervals: BillingInterval[] = [
          ...(monthlyPlans.includes(plan) ? (["month"] as const) : []),
          ...(morPlans.yearly.includes(plan) ? (["year"] as const) : []),
        ];
        const interval = choice.interval ?? availableIntervals[0];
        if (!interval || !availableIntervals.includes(interval)) {
          throw new HTTPException(400, {
            message:
              choice.interval && availableIntervals.length > 0
                ? `${plans[plan].name} isn't sold ${choice.interval === "year" ? "yearly" : "monthly"}`
                : "That plan is not available",
          });
        }
        const { open } = await organizationSubscriptions(db, organizationId);
        if (open)
          throw new HTTPException(409, {
            message:
              "This organisation already has a subscription. Change plans in the billing portal.",
          });
        const covering = await coveringGrant(db, organizationId, plan);
        refusePrepaid(covering, plan);
        await refuseMoving(organizationId, member.name);
        const quantity = await startingSeats(organizationId, plan);
        const checkout = await morAdapter.createPlanCheckout({
          organizationId,
          userId: user.id,
          userEmail: user.email,
          plan,
          interval,
          quantity,
          successUrl: from
            ? backTo(from.path, "done")
            : `${billingUrl(organizationId)}&checkout=success`,
          cancelUrl: from
            ? backTo(from.path, "cancelled")
            : `${billingUrl(organizationId)}&checkout=cancelled`,
          locale: language,
          metadata: { ...from?.metadata, organizationName: member.name },
        });
        analytics.capture("billing.checkout_started", user.id, {
          organizationId,
          plan,
        });
        return checkout.url;
      }
      const stripeGateway = live();
      const member = await manager(organizationId, user.id);
      const sold = planIntervals(prices, plan);
      const interval = choice.interval ?? sold[0];
      const priceId = interval ? checkoutPrice(prices, plan, interval) : null;
      if (!interval || !priceId)
        throw new HTTPException(400, {
          message:
            choice.interval && sold.length > 0
              ? `${plans[plan].name} isn't sold ${choice.interval === "year" ? "yearly" : "monthly"}`
              : "That plan is not available",
        });
      const { open } = await organizationSubscriptions(db, organizationId);
      if (open)
        throw new HTTPException(409, {
          message:
            "This organisation already has a subscription. Change plans in the billing portal.",
        });
      // In the last week of the prepaid terms that cover the plan (a
      // gift's, PRD 121, or a bundle's), it can be subscribed to: the
      // first payment is taken when the last of them ends, so nothing is
      // paid twice.
      const covering = await coveringGrant(db, organizationId, plan);
      const billingStartsAt =
        covering && prepaidRenewable(covering.endsAt)
          ? deferredBillingStart(covering.endsAt)
          : undefined;
      if (!billingStartsAt) refusePrepaid(covering, plan);
      await refuseMoving(organizationId, member.name);
      const quantity = await startingSeats(organizationId, plan);
      // A trial once: not for an organisation that has had a subscription,
      // nor for a buyer whose other workspace has, nor for one that's
      // coming to the end of a prepaid term.
      const trialDays =
        billingStartsAt || (await hadSubscription(db, organizationId, user.id))
          ? 0
          : plans[plan].trialDays;
      const customer = await ensureCustomer(
        stripeGateway,
        organizationId,
        member.name,
        user.email,
      );
      const url = await stripeCall(() =>
        stripeGateway.createCheckout({
          customerId: customer,
          priceId,
          organizationId,
          userId: user.id,
          plan,
          quantity,
          trialDays,
          ...(billingStartsAt ? { billingStartsAt } : {}),
          // The plan's metered price, when Stripe has one (PRD 70). Not on
          // a yearly price: Checkout can't mix a monthly price in, so the
          // webhook asks Stripe to add it once the subscription starts.
          ...(interval === "month" && usagePriceIds[plan].length > 0
            ? { usagePriceIds: usagePriceIds[plan] }
            : {}),
          successUrl: from
            ? backTo(from.path, "done")
            : `${billingUrl(organizationId)}&checkout=success`,
          cancelUrl: from
            ? backTo(from.path, "cancelled")
            : `${billingUrl(organizationId)}&checkout=cancelled`,
          locale: stripeLocale(language),
          ...(from ? { metadata: from.metadata } : {}),
          // The starter's demo sells sample plans: Checkout says so.
          ...(samples ? { note: samplePlanNote } : {}),
          // B2B Stripe Tax & VAT/GST ID collection (PRD 168, Part B), or Stripe Managed Payments (MoR, PRD 154).
          automaticTax: env.STRIPE_AUTOMATIC_TAX,
          taxIdCollection: env.STRIPE_TAX_ID_COLLECTION,
          managedPayments: providers.managedPaymentsEnabled,
        }),
      );
      analytics.capture("billing.checkout_started", user.id, {
        organizationId,
        plan,
      });
      return url;
    },
    /**
     * One-off Checkout session for a prepaid credit top-up pack (PRD 169, PRD 180).
     * Works with Stripe, Paddle, Lemon Squeezy, and Whop — fulfilled exclusively via webhook.
     */
    topUpCheckoutEnabled: () =>
      morAdapter
        ? morOneTimeReady
        : Boolean(gateway?.createCreditTopUpCheckout),
    async startCreditTopUpCheckout(input: {
      organizationId: string;
      user: { id: string; email: string };
      pack: CreditTopUpPack;
      returnPath?: string;
    }) {
      const baseReturn = input.returnPath
        ? `${env.APP_ORIGIN}${input.returnPath}`
        : billingUrl(input.organizationId);
      const sep = baseReturn.includes("?") ? "&" : "?";
      const successUrl = `${baseReturn}${sep}topup=success`;
      const cancelUrl = `${baseReturn}${sep}topup=cancelled`;

      if (morAdapter) {
        if (!morOneTimeReady || !morAdapter.createOneTimeCheckout) {
          throw switchedOff();
        }
        await manager(input.organizationId, input.user.id);
        const result = await morAdapter.createOneTimeCheckout({
          title: `${input.pack.name} top-up`,
          description: `${input.pack.credits.toLocaleString()} prepaid credits`,
          amountMinor: input.pack.pricePence,
          currency: input.pack.currency,
          customerEmail: input.user.email,
          successUrl,
          cancelUrl,
          metadata: {
            kind: "credit_topup",
            organizationId: input.organizationId,
            packId: input.pack.id,
            credits: String(input.pack.credits),
            userId: input.user.id,
            email: input.user.email,
          },
        });
        return {
          id: result.providerSessionId
            ? `${morAdapter.id}:${result.providerSessionId}`
            : `${morAdapter.id}:topup_${input.pack.id}`,
          url: result.url,
        };
      }

      const stripeGateway = live();
      const createTopUp =
        stripeGateway.createCreditTopUpCheckout?.bind(stripeGateway);
      if (!createTopUp) {
        throw new HTTPException(503, {
          message:
            "Credit top-up checkout isn't available on this billing gateway.",
        });
      }
      const member = await manager(input.organizationId, input.user.id);
      const customer = await ensureCustomer(
        stripeGateway,
        input.organizationId,
        member.name,
        input.user.email,
      );
      const session = await stripeCall(() =>
        createTopUp({
          organizationId: input.organizationId,
          customerId: customer,
          userId: input.user.id,
          packId: input.pack.id,
          packName: `${input.pack.name} top-up`,
          credits: input.pack.credits,
          amount: input.pack.pricePence,
          currency: input.pack.currency,
          successUrl,
          cancelUrl,
        }),
      );
      return session;
    },
    /**
     * What a store bundle that starts a plan's subscription (PRD 93, part
     * D2) checks out with: the plan's price, the workspace's Stripe
     * customer (made now if it has none) and its seats. The buyer must
     * manage the workspace, and it must have no open subscription. The
     * store's checkout session starts it, with no trial; Stripe's webhook
     * records it, as for any subscription.
     */
    async storeSubscription(
      organizationId: string,
      user: { id: string; email: string },
      plan: PaidPlanId,
    ) {
      if (morAdapter) {
        throw new HTTPException(409, {
          message: `Bundles that start a recurring subscription aren't supported on hosted ${paymentProviderMeta[providers.activeProvider].shortName} store checkouts. Subscribe from Billing or use a prepaid plan bundle instead.`,
        });
      }
      const stripeGateway = live();
      const member = await manager(organizationId, user.id);
      // The monthly price, or the yearly one for a plan sold only yearly.
      const priceId =
        checkoutPrice(prices, plan, "month") ??
        checkoutPrice(prices, plan, "year");
      if (!priceId)
        throw new HTTPException(409, {
          message: `${plans[plan].name} can't be bought right now: its price isn't set up.`,
        });
      const { open, grant } = await organizationSubscriptions(
        db,
        organizationId,
      );
      if (open)
        throw new HTTPException(409, {
          message: `${member.name} already has a subscription.`,
          cause: { code: "ALREADY_SUBSCRIBED" },
        });
      refusePrepaid(grant, plan);
      await refuseMoving(organizationId, member.name);
      const quantity = await startingSeats(organizationId, plan);
      const customer = await ensureCustomer(
        stripeGateway,
        organizationId,
        member.name,
        user.email,
      );
      return { customerId: customer, priceId, quantity };
    },
    /**
     * Switch to yearly (PRD 125): asks Stripe to move the open monthly
     * subscription to its plan's yearly price. A paying one starts its year
     * now, charged at once less Stripe's credit for the unused month; a
     * trialing one keeps its trial. Nothing is written here: Stripe's
     * webhook writes the change, and Billing shows it then.
     */
    async switchToYearly(organizationId: string, userId: string) {
      if (morAdapter) {
        if (!morAdapter.isConfigured()) throw switchedOff();
        await manager(organizationId, userId);
        const { open } = await organizationSubscriptions(db, organizationId);
        refuseSample(open?.stripeCustomerId ?? null);
        const openPlan = open?.plan
          ? (paidPlanIdSchema.safeParse(open.plan).data ?? null)
          : null;
        const canSwitchMor = Boolean(
          open &&
            openPlan &&
            morAdapter.switchInterval &&
            morAdapter.soldPlans().yearly.includes(openPlan) &&
            billedInterval(prices, open) === "month" &&
            !open.cancelAtPeriodEnd &&
            !open.cancelAt &&
            !isPaymentFailing(open),
        );
        if (!open || !openPlan || !canSwitchMor || !morAdapter.switchInterval) {
          throw new HTTPException(409, {
            message: !open
              ? "There's no subscription to switch. Choose a plan first."
              : billedInterval(prices, open) === "year"
                ? "This subscription is already paid yearly."
                : open.cancelAtPeriodEnd || open.cancelAt
                  ? "This subscription is set to end. Resume it in Manage billing first."
                  : isPaymentFailing(open)
                    ? "A payment is failing. Update the card in Manage billing first."
                    : "This subscription can't be switched to yearly here. Use Manage billing.",
          });
        }
        await morAdapter.switchInterval({
          providerSubscriptionId: open.id,
          plan: openPlan,
          interval: "year",
        });
        analytics.capture("billing.yearly_switch_requested", userId, {
          organizationId,
          plan: openPlan,
        });
        return { requested: true as const };
      }
      const stripeGateway = live();
      await manager(organizationId, userId);
      const switchPrice = stripeGateway.switchPrice?.bind(stripeGateway);
      const { open } = await organizationSubscriptions(db, organizationId);
      refuseSample(open?.stripeCustomerId ?? null);
      const can = switchable(prices, open ?? null);
      if (!open || !can || !switchPrice)
        throw new HTTPException(409, {
          message: !open
            ? "There's no subscription to switch. Choose a plan first."
            : billedInterval(prices, open) === "year"
              ? "This subscription is already paid yearly."
              : open.cancelAtPeriodEnd || open.cancelAt
                ? "This subscription is set to end. Resume it in Manage billing first."
                : isPaymentFailing(open)
                  ? "A payment is failing. Update the card in Manage billing first."
                  : "This subscription can't be switched to yearly here. Use Manage billing.",
        });
      try {
        await switchPrice({
          subscriptionId: open.id,
          fromPriceId: can.monthlyPriceId,
          priceId: can.yearlyPriceId,
          trialing: open.status === "trialing",
          // One switch for a double request, but a new try once the card
          // is updated after a decline: Stripe replays a key's first answer.
          idempotencyKey: `yearly-${open.id}-${can.monthlyPriceId}-${Math.floor(Date.now() / 10_000)}`,
        });
      } catch (error) {
        if (error instanceof PaymentDeclined)
          throw new HTTPException(402, {
            message: `The card was declined, so nothing changed: ${error.message} Update it in Manage billing and try again.`,
          });
        return stripeCall(() => Promise.reject(error));
      }
      analytics.capture("billing.yearly_switch_requested", userId, {
        organizationId,
        plan: can.plan,
      });
      return { requested: true as const };
    },
    /** "Not now" on the yearly offer in Billing (PRD 125). */
    async dismissYearlyOffer(
      organizationId: string,
      offerId: string,
      userId: string,
    ) {
      await manager(organizationId, userId);
      await yearly.dismiss(organizationId, offerId, userId);
    },
    openPortal,
    async getTaxProfile(
      organizationId: string,
      userId: string,
    ): Promise<BillingTaxProfile> {
      await manager(organizationId, userId);
      const [row] = await db
        .select()
        .from(schema.billingTaxProfiles)
        .where(eq(schema.billingTaxProfiles.organizationId, organizationId))
        .limit(1);
      const parsedType = row?.taxIdType
        ? (taxIdTypeSchema.safeParse(row.taxIdType).data ?? null)
        : null;
      return {
        legalName: row?.legalName ?? null,
        taxId: row?.taxId ?? null,
        taxIdType: parsedType,
        billingCountry: row?.billingCountry ?? null,
        billingAddress: row?.billingAddress ?? null,
        automaticTaxEnabled: env.STRIPE_AUTOMATIC_TAX,
        taxIdCollectionEnabled: env.STRIPE_TAX_ID_COLLECTION,
        updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
      };
    },
    async updateTaxProfile(
      organizationId: string,
      userId: string,
      input: BillingTaxProfileInput,
    ): Promise<BillingTaxProfile> {
      await manager(organizationId, userId);
      const clean = (value: string | null | undefined) => {
        if (value === undefined || value === null) return null;
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : null;
      };
      const legalName = clean(input.legalName);
      const taxId = clean(input.taxId);
      const taxIdType: TaxIdType | null = taxId
        ? (input.taxIdType ?? "other")
        : (input.taxIdType ?? null);
      const billingCountry = clean(input.billingCountry)?.toUpperCase() ?? null;
      const billingAddress = clean(input.billingAddress);
      const now = new Date();
      const [saved] = await db
        .insert(schema.billingTaxProfiles)
        .values({
          organizationId,
          legalName,
          taxId,
          taxIdType,
          billingCountry,
          billingAddress,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: schema.billingTaxProfiles.organizationId,
          set: {
            legalName,
            taxId,
            taxIdType,
            billingCountry,
            billingAddress,
            updatedAt: now,
          },
        })
        .returning();

      // Best-effort sync to Stripe when on Stripe and a non-sample customer already exists.
      if (!morAdapter) {
        const customer = await customerId(organizationId);
        if (customer && !isSampleData(customer) && gateway?.syncCustomerTax) {
          try {
            await gateway.syncCustomerTax({
              customerId: customer,
              legalName,
              taxId,
              taxIdType,
              billingCountry,
              billingAddress,
            });
          } catch (error) {
            logger.warn(
              {
                organizationId,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "Syncing B2B tax profile to Stripe failed; local profile saved",
            );
          }
        }
      }

      return {
        legalName: saved?.legalName ?? legalName,
        taxId: saved?.taxId ?? taxId,
        taxIdType: saved?.taxIdType
          ? (taxIdTypeSchema.safeParse(saved.taxIdType).data ?? null)
          : taxIdType,
        billingCountry: saved?.billingCountry ?? billingCountry,
        billingAddress: saved?.billingAddress ?? billingAddress,
        automaticTaxEnabled: env.STRIPE_AUTOMATIC_TAX,
        taxIdCollectionEnabled: env.STRIPE_TAX_ID_COLLECTION,
        updatedAt: (saved?.updatedAt ?? now).toISOString(),
      };
    },
    async invoices(organizationId: string, userId: string) {
      if (morAdapter) {
        if (!morAdapter.isConfigured()) throw switchedOff();
        await manager(organizationId, userId);
        const [cust] = await db
          .select({
            providerCustomerId: schema.billingCustomers.providerCustomerId,
            stripeCustomerId: schema.billingCustomers.stripeCustomerId,
          })
          .from(schema.billingCustomers)
          .where(eq(schema.billingCustomers.organizationId, organizationId))
          .limit(1);
        const providerCustomerId =
          cust?.providerCustomerId ?? cust?.stripeCustomerId ?? null;
        if (!providerCustomerId || isSampleData(providerCustomerId)) return [];
        if (!morAdapter.listInvoices) return [];
        const { current } = await organizationSubscriptions(db, organizationId);
        return morAdapter.listInvoices({
          providerCustomerId,
          providerSubscriptionId: current?.id ?? null,
        });
      }
      const stripeGateway = live();
      await manager(organizationId, userId);
      const customer = await customerId(organizationId);
      // The demo seed's sample customer has no invoices at Stripe (PRD 85).
      if (!customer || isSampleData(customer)) return [];
      return stripeCall(() => stripeGateway.listInvoices(customer));
    },
    async receiveWebhook(payload: string, signature: string) {
      const secret = env.STRIPE_WEBHOOK_SECRET;
      if (!stripe || !secret || !gateway) throw switchedOff();
      let event: Stripe.Event;
      try {
        event = await stripe.webhooks.constructEventAsync(
          payload,
          signature,
          secret,
        );
      } catch {
        throw new HTTPException(400, { message: "Invalid Stripe signature" });
      }
      try {
        const refundedInvoiceId = await refundedInvoice(gateway, event);
        const promotionCodes = await paidPromotionCodes(gateway, event);
        const storePaymentIntentId = await storeInvoicePayment(gateway, event);
        const storeAuthorisedSession = await authorisedSession(gateway, event);
        const result = await applyStripeEvent(db, event, {
          prices,
          hooks,
          logger,
          now: options.now,
          refundedInvoiceId,
          promotionCodes,
          storePaymentIntentId,
          storeAuthorisedSession,
          // A yearly subscription's metered prices (PRD 125), asked of
          // Stripe after the commit; its webhook writes them.
          usagePrices: usagePriceIds,
          addUsagePrices: (subscriptionId, priceIds) => {
            const add = gateway.addPrices?.bind(gateway);
            if (!add) return;
            add({
              subscriptionId,
              priceIds,
              // A new key each hour, so a failed add isn't replayed for a
              // day; Stripe refuses a price the subscription already has.
              idempotencyKey: `usage-prices-${subscriptionId}-${priceIds.join(",")}-${Math.floor(Date.now() / 3_600_000)}`,
            }).catch((error) =>
              logger.warn(
                {
                  subscriptionId,
                  errorName: error instanceof Error ? error.name : "Error",
                },
                "Adding a yearly subscription's metered prices failed; its next event asks again",
              ),
            );
          },
          // A gift paid for today is emailed now, not on the next sweep.
          giftPaid: () => {
            gifts
              .sendDue()
              .catch((error) =>
                logger.warn(
                  { errorName: error instanceof Error ? error.name : "Error" },
                  "Sending a paid gift's email failed; the sweep tries again",
                ),
              );
          },
        });
        for (const capture of result.captures)
          analytics.capture(capture.event, capture.userId, capture.properties);
        for (const task of result.afterCommit) {
          try {
            task();
          } catch (error) {
            logger.warn(
              {
                eventId: event.id,
                errorName: error instanceof Error ? error.name : "Error",
              },
              "A billing listener's after-commit task failed",
            );
          }
        }
        // Sent again from Stripe's dashboard, it tries again.
        await endStorePlan(gateway, event);
        return { duplicate: !result.applied };
      } catch (error) {
        logger.error(
          {
            eventId: event.id,
            eventType: event.type,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Stripe event failed; Stripe will deliver it again",
        );
        throw error;
      }
    },
  };
}
