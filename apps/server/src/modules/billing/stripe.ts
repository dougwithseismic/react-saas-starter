import { createHash } from "node:crypto";
import type {
  CreditTopUpPackId,
  Invoice,
  PaidPlanId,
  TaxIdType,
} from "@repo/contracts";
import Stripe from "stripe";

// The Stripe calls billing makes, behind one interface so tests can replace
// them. Webhook signatures are checked with the Stripe SDK directly.
export interface BillingGateway {
  createCustomer(input: {
    organizationId: string;
    name: string;
    email: string;
  }): Promise<string>;
  createCheckout(input: {
    customerId: string;
    priceId: string;
    organizationId: string;
    userId: string;
    plan: PaidPlanId;
    // Seats on a per-seat plan (the member count), 1 on a flat plan.
    quantity: number;
    trialDays: number;
    /**
     * When the first payment is taken, for a subscription bought in a
     * prepaid term's last days (PRD 121): it runs as a trial until then.
     * At least 48 hours away; trialDays is 0 with it.
     */
    billingStartsAt?: Date;
    // The plan's metered prices (PRD 70), added with no quantity: Stripe
    // bills them from meter events.
    usagePriceIds?: readonly string[];
    successUrl: string;
    cancelUrl: string;
    /** A Stripe Checkout locale (PRD 54); none lets Stripe choose. */
    locale?: string;
    /**
     * More metadata for the session and its subscription: a paywall's
     * checkout names the paywall, page, device and source (PRD 94).
     */
    metadata?: Record<string, string>;
    /**
     * A line Checkout shows above its pay button: the starter demo's
     * "Sample plan" note (starter-demo.ts).
     */
    note?: string;
    /** Enable Stripe automatic tax calculation on Checkout (PRD 168, Part B). */
    automaticTax?: boolean;
    /** Collect B2B VAT/GST/Tax IDs on Checkout (PRD 168, Part B). */
    taxIdCollection?: boolean;
    /** Enable Stripe Managed Payments (Merchant of Record, PRD 154). */
    managedPayments?: boolean;
  }): Promise<string>;
  /**
   * Syncs a workspace's B2B legal name, address and VAT/GST ID onto its
   * existing Stripe customer (PRD 168, Part B). Optional so fakes/tests never
   * call Stripe.
   */
  syncCustomerTax?(input: {
    customerId: string;
    legalName: string | null;
    taxId: string | null;
    taxIdType: TaxIdType | null;
    billingCountry: string | null;
    billingAddress: string | null;
  }): Promise<void>;
  createPortal(input: {
    customerId: string;
    returnUrl: string;
    /**
     * A subscription's id: the portal opens on Stripe's own step to cancel
     * it (PRD 101), and comes back to returnUrl after.
     */
    cancelSubscription?: string;
    /** Opens directly on Stripe's payment method update step (PRD 165). */
    paymentMethodUpdate?: boolean;
  }): Promise<string>;
  /** Pauses billing collection until `resumesAt` (PRD 165 cancel-save offer). */
  pauseSubscription?(input: {
    subscriptionId: string;
    resumesAt: Date;
    idempotencyKey: string;
  }): Promise<void>;
  listInvoices(customerId: string): Promise<Invoice[]>;
  // The invoice a payment intent paid, or null for a payment that wasn't
  // for an invoice. Used to match refunds to invoices.
  findInvoiceForPayment(paymentIntentId: string): Promise<string | null>;
  // The payment intent that paid an invoice, or null: a store order that
  // started a subscription (PRD 93, part D2) is paid by its first invoice,
  // and its refunds are matched by that payment. Optional so a fake
  // without it leaves such an order without one.
  findPaymentForInvoice?(invoiceId: string): Promise<string | null>;
  // The Checkout Session a store payment was made in (PRD 147, part B2b):
  // a payment that was only authorised is charged or released later, and
  // that event names only the payment. Optional so a fake can leave it out.
  sessionForPayment?(
    paymentIntentId: string,
  ): Promise<Stripe.Checkout.Session | null>;
  // Ends a store payment plan's subscription after this many monthly
  // payments (PRD 126): a schedule made from it, with one phase lasting
  // that many months from its start, then cancelled. Running it again
  // changes nothing; one already ended is left alone. Optional so a fake
  // can leave it out.
  endSubscriptionAfter?(input: {
    subscriptionId: string;
    payments: number;
  }): Promise<void>;
  // The promotion codes behind an invoice's discounts (PRD 45). Webhook
  // payloads carry only the discounts' ids.
  invoicePromotionCodes(invoiceId: string): Promise<string[]>;
  // Asks Stripe to bill a subscription's plan item for this many seats,
  // prorated (PRD 63). Stripe confirms the new quantity through the webhook.
  // Optional so a fake without it records seat changes and sends nothing.
  updateSeats?(input: {
    subscriptionId: string;
    // The plan's subscription item; null looks up the item on priceId.
    itemId: string | null;
    // The plan's price. No other item on the subscription is changed.
    priceId: string;
    quantity: number;
    // Invoice the proration at once (seats added to a yearly price, PRD
    // 125); otherwise it goes on the next invoice.
    invoiceNow: boolean;
    idempotencyKey: string;
  }): Promise<void>;
  // Reports usage to a Stripe meter (PRD 70): `value` units for the
  // customer, under the meter's event name. `identifier` is the usage
  // event's id, so Stripe counts a retry once. Optional so a fake without
  // it keeps usage local.
  reportUsage?(input: {
    eventName: string;
    customerId: string;
    value: number;
    identifier: string;
    timestamp: Date;
  }): Promise<void>;
  // The subscriptions that haven't ended of these customers in this
  // Stripe account (PRD 100, part C3), to move subscribers who paid on
  // another platform. A customer with none, or that Stripe doesn't have,
  // is left out. Optional so a fake without it can't move anyone.
  liveSubscriptions?(
    customerIds: readonly string[],
  ): Promise<Map<string, StripeCustomerSubscriptions>>;
  // Names a workspace in a subscription's metadata (part C3), merged with
  // what's there. Nothing is charged; the webhook that follows writes the
  // subscription. Optional so a fake without it can't move anyone.
  claimSubscription?(input: {
    subscriptionId: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
  }): Promise<void>;
  // A plan price's amount, currency and interval (PRD 121), to price a
  // gift from, and to show what yearly costs (PRD 125). Optional so a fake
  // without it sells no gifts and offers no switch to yearly.
  planPrice?(priceId: string): Promise<PlanPrice>;
  // Moves a subscription's plan item to another price (PRD 125: monthly to
  // yearly). A paying subscription starts its new term now, charged at
  // once with Stripe's credit for the unused part of the old one; a
  // trialing one keeps its trial and first pays the new price when it
  // ends. Other items, such as a metered price, stay. Throws
  // PaymentDeclined when the card is refused, and nothing changes. Stripe
  // confirms it through the webhook. Optional so a fake without it can't.
  switchPrice?(input: {
    subscriptionId: string;
    fromPriceId: string;
    priceId: string;
    trialing: boolean;
    idempotencyKey: string;
  }): Promise<void>;
  // Adds prices to a subscription with no quantity (PRD 125): a yearly
  // subscription's monthly metered prices, which Checkout can't put on it.
  // Stripe confirms it through the webhook. Optional so a fake without it
  // adds none.
  addPrices?(input: {
    subscriptionId: string;
    priceIds: readonly string[];
    idempotencyKey: string;
  }): Promise<void>;
  // A Checkout Session in payment mode for a gift (PRD 121): one payment,
  // the gift named in its metadata and its payment's. Returns its id and
  // URL. Optional so a fake without it sells no gifts.
  createGiftCheckout?(input: {
    giftId: string;
    name: string;
    amount: number;
    currency: string;
    email: string;
    successUrl: string;
    cancelUrl: string;
    locale?: string;
  }): Promise<{ id: string; url: string }>;
  // A Checkout Session in payment mode for a prepaid credit top-up pack (PRD 169).
  createCreditTopUpCheckout?(input: {
    organizationId: string;
    customerId: string;
    userId: string;
    packId: CreditTopUpPackId;
    packName: string;
    credits: number;
    amount: number;
    currency: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ id: string; url: string }>;
}

/** The card was refused for a change charged at once (PRD 125). */
export class PaymentDeclined extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentDeclined";
  }
}

const priceIntervals = ["day", "week", "month", "year"] as const;
/** A recurring price as a gift is priced from it (PRD 121). */
export type PlanPrice = {
  unitAmount: number;
  currency: string;
  interval: (typeof priceIntervals)[number];
  count: number;
};

/** True for a price billed once every month, or once every year. */
export const billsEvery = (price: PlanPrice, interval: "month" | "year") =>
  price.interval === interval && price.count === 1;

/** A customer's subscriptions as a move reads them (PRD 100, part C3). */
export type StripeCustomerSubscriptions = {
  /** The address on the Stripe customer. */
  email: string | null;
  subscriptions: Array<{
    id: string;
    status: string;
    items: Array<{
      priceId: string;
      /** In the currency's smallest unit; null for a tiered price. */
      amount: number | null;
      currency: string;
      interval: string | null;
    }>;
  }>;
};

// Customers looked up one at a time up to this many; past it, one pass over
// the account's live subscriptions costs fewer calls.
const customerLookups = 50;

function customerSubscriptionsOf(
  found: Map<string, StripeCustomerSubscriptions>,
  subscription: Stripe.Subscription,
) {
  const customer = subscription.customer;
  const id = typeof customer === "string" ? customer : customer.id;
  const entry = found.get(id) ?? {
    email:
      typeof customer === "object" && !customer.deleted
        ? (customer.email ?? null)
        : null,
    subscriptions: [],
  };
  entry.subscriptions.push({
    id: subscription.id,
    status: subscription.status,
    items: subscription.items.data.map((item) => ({
      priceId: item.price.id,
      amount: item.price.unit_amount,
      currency: item.price.currency,
      interval: item.price.recurring?.interval ?? null,
    })),
  });
  found.set(id, entry);
}

// The Stripe calls coupon codes make (PRD 45), for the affiliate module.
export interface PromotionGateway {
  // A coupon for a group's discount; months null runs on every payment.
  createCoupon(input: {
    groupId: string;
    name: string;
    percentOff: number;
    months: number | null;
  }): Promise<string>;
  createPromotionCode(input: {
    couponId: string;
    code: string;
    affiliateId: string;
  }): Promise<string>;
  setPromotionCodeActive(id: string, active: boolean): Promise<void>;
}

type InvoiceDiscount = Stripe.Invoice["discounts"][number];
/**
 * Promotion code ids on discounts Stripe sent expanded; null when any
 * discount is only an id, so the invoice must be fetched to know.
 */
export function promotionCodesOf(
  discounts: InvoiceDiscount[] | null | undefined,
): string[] | null {
  const codes: string[] = [];
  for (const discount of discounts ?? []) {
    if (typeof discount === "string") return null;
    const code = discount.promotion_code;
    if (code) codes.push(typeof code === "string" ? code : code.id);
  }
  return codes;
}

export function createStripeClient(secretKey: string) {
  return new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function createStripeGateway(stripe: Stripe): BillingGateway {
  // A price never changes, so each is asked of Stripe once.
  const prices = new Map<string, Promise<PlanPrice>>();
  return {
    async createCustomer({ organizationId, name, email }) {
      // The key makes concurrent first checkouts share one customer.
      const customer = await stripe.customers.create(
        { name, email, metadata: { organizationId } },
        { idempotencyKey: `organization-customer-${organizationId}` },
      );
      return customer.id;
    },
    async createCheckout(input) {
      const metadata = {
        ...input.metadata,
        organizationId: input.organizationId,
        userId: input.userId,
        plan: input.plan,
      };
      const sessionParams = {
        mode: "subscription" as const,
        customer: input.customerId,
        client_reference_id: input.organizationId,
        line_items: [
          { price: input.priceId, quantity: input.quantity },
          ...(input.usagePriceIds ?? []).map((price) => ({ price })),
        ],
        allow_promotion_codes: true,
        metadata,
        subscription_data: {
          metadata,
          ...(input.billingStartsAt
            ? {
                trial_end: Math.floor(input.billingStartsAt.getTime() / 1000),
              }
            : input.trialDays > 0
              ? { trial_period_days: input.trialDays }
              : {}),
        },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        locale: (input.locale ??
          "auto") as Stripe.Checkout.SessionCreateParams.Locale,
        ...(input.note
          ? { custom_text: { submit: { message: input.note } } }
          : {}),
        ...(input.managedPayments
          ? { managed_payments: { enabled: true } }
          : input.automaticTax
            ? { automatic_tax: { enabled: true } }
            : {}),
        ...(input.taxIdCollection
          ? { tax_id_collection: { enabled: true } }
          : {}),
        ...(input.automaticTax || input.taxIdCollection || input.managedPayments
          ? {
              customer_update: {
                name: "auto" as const,
                address: "auto" as const,
              },
            }
          : {}),
      } as Stripe.Checkout.SessionCreateParams;
      const session = await stripe.checkout.sessions.create(sessionParams);
      if (!session.url) throw new Error("Checkout session has no URL");
      return session.url;
    },
    async syncCustomerTax({
      customerId,
      legalName,
      taxId,
      taxIdType,
      billingCountry,
      billingAddress,
    }) {
      const update: Stripe.CustomerUpdateParams = {};
      if (legalName) update.name = legalName;
      if (billingCountry || billingAddress) {
        update.address = {
          ...(billingCountry ? { country: billingCountry } : {}),
          ...(billingAddress ? { line1: billingAddress } : {}),
        };
      }
      if (Object.keys(update).length > 0) {
        await stripe.customers.update(customerId, update);
      }
      if (taxId && taxIdType && taxIdType !== "other") {
        try {
          await stripe.customers.createTaxId(customerId, {
            type: taxIdType,
            value: taxId,
          });
        } catch (error) {
          // Ignore already-attached tax IDs on the Stripe customer.
          if (
            !(
              error instanceof Stripe.errors.StripeInvalidRequestError &&
              error.code === "resource_already_exists"
            )
          ) {
            throw error;
          }
        }
      }
    },
    planPrice(priceId) {
      const cached = prices.get(priceId);
      if (cached) return cached;
      const price = stripe.prices.retrieve(priceId).then((found): PlanPrice => {
        const interval = priceIntervals.find(
          (each) => each === found.recurring?.interval,
        );
        if (found.unit_amount === null || !found.recurring || !interval)
          throw new Error("A plan price must be recurring with an amount");
        return {
          unitAmount: found.unit_amount,
          currency: found.currency,
          interval,
          count: found.recurring.interval_count,
        };
      });
      prices.set(priceId, price);
      price.catch(() => prices.delete(priceId));
      return price;
    },
    async createGiftCheckout(input) {
      const metadata = { giftId: input.giftId };
      const session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          client_reference_id: input.giftId,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: input.currency,
                unit_amount: input.amount,
                product_data: { name: input.name },
              },
            },
          ],
          customer_email: input.email,
          customer_creation: "if_required",
          metadata,
          payment_intent_data: { metadata, description: input.name },
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
          locale: (input.locale ??
            "auto") as Stripe.Checkout.SessionCreateParams.Locale,
        },
        // A retry of the same gift reuses the session it made.
        { idempotencyKey: `gift-checkout-${input.giftId}` },
      );
      if (!session.url) throw new Error("Checkout session has no URL");
      return { id: session.id, url: session.url };
    },
    async createCreditTopUpCheckout(input) {
      const metadata = {
        kind: "credit_topup",
        organizationId: input.organizationId,
        packId: input.packId,
        credits: String(input.credits),
        userId: input.userId,
      };
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: input.customerId,
        client_reference_id: input.organizationId,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: input.currency.toLowerCase(),
              unit_amount: input.amount,
              product_data: { name: input.packName },
            },
          },
        ],
        metadata,
        payment_intent_data: { metadata, description: input.packName },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      });
      if (!session.url) throw new Error("Checkout session has no URL");
      return { id: session.id, url: session.url };
    },
    async createPortal({
      customerId,
      returnUrl,
      cancelSubscription,
      paymentMethodUpdate,
    }) {
      const flowData = cancelSubscription
        ? ({
            type: "subscription_cancel",
            subscription_cancel: { subscription: cancelSubscription },
            after_completion: {
              type: "redirect",
              redirect: { return_url: returnUrl },
            },
          } as const)
        : paymentMethodUpdate
          ? ({
              type: "payment_method_update",
              after_completion: {
                type: "redirect",
                redirect: { return_url: returnUrl },
              },
            } as const)
          : undefined;
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        ...(flowData ? { flow_data: flowData } : {}),
      });
      return session.url;
    },
    async pauseSubscription({ subscriptionId, resumesAt, idempotencyKey }) {
      await stripe.subscriptions.update(
        subscriptionId,
        {
          pause_collection: {
            behavior: "void",
            resumes_at: Math.floor(resumesAt.getTime() / 1000),
          },
        },
        { idempotencyKey },
      );
    },
    async listInvoices(customerId) {
      const invoices = await stripe.invoices.list({
        customer: customerId,
        limit: 24,
      });
      return invoices.data.flatMap((invoice) =>
        invoice.id && invoice.status !== "draft"
          ? [
              {
                id: invoice.id,
                number: invoice.number,
                status: invoice.status,
                total: invoice.total,
                amountPaid: invoice.amount_paid,
                currency: invoice.currency,
                createdAt: iso(invoice.created),
                hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
                invoicePdf: invoice.invoice_pdf ?? null,
              },
            ]
          : [],
      );
    },
    async findPaymentForInvoice(invoiceId) {
      const payments = await stripe.invoicePayments.list({
        invoice: invoiceId,
        status: "paid",
        limit: 1,
      });
      const paymentIntent = payments.data[0]?.payment.payment_intent;
      if (!paymentIntent) return null;
      return typeof paymentIntent === "string"
        ? paymentIntent
        : paymentIntent.id;
    },
    async sessionForPayment(paymentIntentId) {
      const sessions = await stripe.checkout.sessions.list({
        payment_intent: paymentIntentId,
        limit: 1,
      });
      return sessions.data[0] ?? null;
    },
    async endSubscriptionAfter({ subscriptionId, payments }) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      if (
        subscription.status === "canceled" ||
        subscription.status === "incomplete_expired"
      )
        return;
      const scheduleId =
        (typeof subscription.schedule === "string"
          ? subscription.schedule
          : subscription.schedule?.id) ??
        (
          await stripe.subscriptionSchedules.create(
            { from_subscription: subscriptionId },
            { idempotencyKey: `store-plan-schedule-${subscriptionId}` },
          )
        ).id;
      const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId, {
        expand: ["phases.items.price"],
      });
      const [phase] = schedule.phases;
      if (!phase) throw new Error("A payment plan's schedule has no phase");
      // The phase's items again, each as a fresh monthly price at the same
      // amount: a price Checkout made inline can't be named twice.
      const items = phase.items.map((item) => {
        const price = item.price;
        if (typeof price === "string" || price.deleted || !price.recurring)
          throw new Error("A payment plan's price couldn't be read");
        return {
          quantity: item.quantity ?? 1,
          price_data: {
            currency: price.currency,
            product:
              typeof price.product === "string"
                ? price.product
                : price.product.id,
            unit_amount: price.unit_amount ?? 0,
            recurring: {
              interval: price.recurring.interval,
              interval_count: price.recurring.interval_count,
            },
            ...(price.tax_behavior ? { tax_behavior: price.tax_behavior } : {}),
          },
        };
      });
      await stripe.subscriptionSchedules.update(scheduleId, {
        end_behavior: "cancel",
        proration_behavior: "none",
        phases: [
          {
            start_date: phase.start_date,
            duration: { interval: "month", interval_count: payments },
            items,
            proration_behavior: "none",
            ...(phase.automatic_tax?.enabled
              ? { automatic_tax: { enabled: true } }
              : {}),
            ...(phase.metadata ? { metadata: phase.metadata } : {}),
          },
        ],
      });
    },
    async findInvoiceForPayment(paymentIntentId) {
      const payments = await stripe.invoicePayments.list({
        payment: { type: "payment_intent", payment_intent: paymentIntentId },
        limit: 1,
      });
      const invoice = payments.data[0]?.invoice;
      if (!invoice) return null;
      return typeof invoice === "string" ? invoice : invoice.id;
    },
    async invoicePromotionCodes(invoiceId) {
      const invoice = await stripe.invoices.retrieve(invoiceId, {
        expand: ["discounts"],
      });
      return promotionCodesOf(invoice.discounts) ?? [];
    },
    async updateSeats({
      subscriptionId,
      itemId,
      priceId,
      quantity,
      invoiceNow,
      idempotencyKey,
    }) {
      let item = itemId;
      if (!item) {
        const subscription =
          await stripe.subscriptions.retrieve(subscriptionId);
        item =
          subscription.items.data.find((entry) => entry.price.id === priceId)
            ?.id ?? null;
      }
      if (!item) throw new Error("Subscription has no item on the plan price");
      await stripe.subscriptions.update(
        subscriptionId,
        {
          items: [{ id: item, quantity }],
          proration_behavior: invoiceNow
            ? "always_invoice"
            : "create_prorations",
        },
        { idempotencyKey },
      );
    },
    async switchPrice({
      subscriptionId,
      fromPriceId,
      priceId,
      trialing,
      idempotencyKey,
    }) {
      // As Stripe has it now: already on the yearly price means asked
      // before, and only its webhook is still to come.
      const { items: current } =
        await stripe.subscriptions.retrieve(subscriptionId);
      if (current.data.some((entry) => entry.price.id === priceId)) return;
      const item = current.data.find((entry) => entry.price.id === fromPriceId);
      if (!item) throw new Error("Subscription has no item on the plan price");
      const items = [{ id: item.id, price: priceId }];
      // A trial moves to the yearly price at no charge, its trial kept; a
      // paid month starts the year now, its unused part credited on the
      // first yearly invoice, which is charged at once or not at all.
      const params: Stripe.SubscriptionUpdateParams = trialing
        ? { items, proration_behavior: "none" }
        : {
            items,
            billing_cycle_anchor: { type: "now" },
            proration_behavior: "always_invoice",
            payment_behavior: "error_if_incomplete",
          };
      try {
        await stripe.subscriptions.update(subscriptionId, params, {
          idempotencyKey,
        });
      } catch (error) {
        if (error instanceof Stripe.errors.StripeCardError)
          throw new PaymentDeclined(error.message);
        throw error;
      }
    },
    async addPrices({ subscriptionId, priceIds, idempotencyKey }) {
      await stripe.subscriptions.update(
        subscriptionId,
        {
          items: priceIds.map((price) => ({ price })),
          proration_behavior: "none",
        },
        { idempotencyKey },
      );
    },
    async reportUsage({ eventName, customerId, value, identifier, timestamp }) {
      await stripe.billing.meterEvents.create(
        {
          event_name: eventName,
          payload: { stripe_customer_id: customerId, value: String(value) },
          identifier,
          timestamp: Math.floor(timestamp.getTime() / 1000),
        },
        { idempotencyKey: `usage-${identifier}` },
      );
    },
    async liveSubscriptions(customerIds) {
      const wanted = new Set(customerIds);
      const found = new Map<string, StripeCustomerSubscriptions>();
      if (wanted.size > customerLookups) {
        // Subscriptions that haven't ended are Stripe's default list.
        for await (const subscription of stripe.subscriptions.list({
          limit: 100,
          expand: ["data.customer"],
        })) {
          const customer = subscription.customer;
          const id = typeof customer === "string" ? customer : customer.id;
          if (wanted.has(id)) customerSubscriptionsOf(found, subscription);
        }
        return found;
      }
      const ids = [...wanted];
      // A few at a time, inside Stripe's rate limit.
      for (let i = 0; i < ids.length; i += 8)
        await Promise.all(
          ids.slice(i, i + 8).map(async (customer) => {
            try {
              const page = await stripe.subscriptions.list({
                customer,
                limit: 10,
                expand: ["data.customer"],
              });
              for (const subscription of page.data)
                customerSubscriptionsOf(found, subscription);
            } catch (error) {
              // A customer this account doesn't have is one with none.
              if (
                error instanceof Stripe.errors.StripeInvalidRequestError &&
                error.code === "resource_missing"
              )
                return;
              throw error;
            }
          }),
        );
      return found;
    },
    async claimSubscription({ subscriptionId, metadata, idempotencyKey }) {
      await stripe.subscriptions.update(
        subscriptionId,
        { metadata },
        { idempotencyKey },
      );
    },
  };
}

const fingerprint = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

export function createStripePromotions(stripe: Stripe): PromotionGateway {
  return {
    async createCoupon({ groupId, name, percentOff, months }) {
      const params: Stripe.CouponCreateParams = {
        name,
        percent_off: percentOff,
        // One month is the first payment, on a monthly or a yearly plan.
        ...(months === null
          ? { duration: "forever" as const }
          : months === 1
            ? { duration: "once" as const }
            : { duration: "repeating" as const, duration_in_months: months }),
        metadata: { affiliateGroupId: groupId },
      };
      // Keyed on everything sent, so a retry reuses the coupon and a renamed
      // group or a changed discount never trips over an earlier key.
      const coupon = await stripe.coupons.create(params, {
        idempotencyKey: `affiliate-coupon-${groupId}-${fingerprint(params)}`,
      });
      return coupon.id;
    },
    async createPromotionCode({ couponId, code, affiliateId }) {
      const params: Stripe.PromotionCodeCreateParams = {
        promotion: { type: "coupon", coupon: couponId },
        code,
        // Codes bring new customers: one who has paid before can't use one,
        // so a code never credits an affiliate with an existing customer.
        restrictions: { first_time_transaction: true },
        metadata: { affiliateId },
      };
      const promotion = await stripe.promotionCodes.create(params, {
        idempotencyKey: `affiliate-code-${affiliateId}-${code}-${fingerprint(params)}`,
      });
      return promotion.id;
    },
    async setPromotionCodeActive(id, active) {
      await stripe.promotionCodes.update(id, { active });
    },
  };
}

/** One line of a store order, priced on the server (PRD 93). */
export type StoreSessionLine = {
  name: string;
  /** The options picked, "M / Blue". */
  description: string | null;
  /** An absolute https address, or null. */
  image: string | null;
  unitAmount: number;
  quantity: number;
};
export type StoreSessionInput = {
  orderId: string;
  orderNumber: number;
  currency: string;
  lines: StoreSessionLine[];
  /** The signed-in buyer's address, filled in for them. */
  email: string | null;
  returnUrl: string;
  expiresAt: Date;
  /** Where it may ship and the rates offered; null when nothing is posted. */
  shipping: {
    countries: string[];
    rates: { name: string; amount: number }[];
  } | null;
  /** Stripe Tax works the tax out; prices include it or have it added. */
  automaticTax: boolean;
  pricesIncludeTax: boolean;
  /** Enable Stripe Managed Payments (Merchant of Record) for eligible digital carts (PRD 154). */
  managedPayments?: boolean;
  /**
   * The coupon of the discount code in the cart, checked by the server.
   * Checkout takes no code typed into Stripe's form.
   */
  coupon: string | null;
  /** Discount code and minor-unit amount for hosted MoR metadata/receipts. */
  discountCode?: string | null;
  discountAmount?: number;
  phone: boolean;
  /**
   * Ask a business buyer for its name and tax ID (PRD 147, part C3): a
   * one-off payment only, which then always makes the buyer a customer, as
   * Stripe keeps tax IDs on one.
   */
  taxIds?: boolean;
  /**
   * A bundle that starts its plan's subscription (PRD 93, part D2): the
   * session runs in subscription mode for the workspace's customer, the
   * plan's price first and the lines on its first invoice. It posts
   * nothing and takes no coupon.
   */
  subscription?: {
    customerId: string;
    priceId: string;
    quantity: number;
    /** On the session and the subscription: the order, workspace and plan. */
    metadata: Record<string, string>;
  };
  /**
   * A payment plan (PRD 126): the session runs in subscription mode for a
   * new Stripe customer (never a workspace's), each line a monthly price,
   * the first month paid now. The webhook ends the subscription after
   * `payments` (a schedule). It posts nothing and takes no coupon.
   */
  instalments?: { payments: number };
  /**
   * Tickets that need the host's yes (PRD 147, part B2b): the card is only
   * authorised (manual capture), and charged by `capturePayment` once they
   * say yes. Payment mode only.
   */
  captureLater?: boolean;
  /**
   * Ask for consent to promotional email (PRD 151): Stripe's
   * `consent_collection.promotions: "auto"`, which shows its box only where
   * the law needs one, with `after_expiration.recovery` on, as Stripe's
   * abandoned-cart guide sets them for an embedded page (its recovery URL
   * is never sent: the resume link is ours). An account Stripe won't ask it
   * for (it's for US merchants) opens the session without either, and
   * isn't asked again.
   */
  promotionsConsent?: boolean;
  /** The site's name and look, so the form matches the page around it. */
  branding: {
    displayName: string;
    buttonColor: string;
    backgroundColor: string;
    borderStyle: "pill" | "rectangular" | "rounded";
    fontFamily: string;
  };
};

// The Stripe calls the store's checkout makes (PRD 93): an embedded
// Checkout Session per order, and Discounts' coupons. Behind one interface
// so tests can replace them.
//
// A store discount is a bare coupon, with no promotion code: nobody can type
// it into any Stripe form, plan checkout's included (that only takes
// promotion codes). The store's own cart takes the code, the server checks
// it, and the session gets the coupon. Store sessions take no typed code, so
// affiliate and plan codes never work in the store.
export interface StoreCheckoutGateway {
  createSession(
    input: StoreSessionInput,
  ): Promise<{ id: string; clientSecret: string; checkoutUrl?: string }>;
  /**
   * Ends a session so it can't be paid: "expired" once it can't be (it was
   * open, or had already expired), "complete" when it was paid first.
   * Throws when Stripe can't be asked.
   */
  expireSession(id: string): Promise<"expired" | "complete">;
  /** A coupon only: the server checks the code, its minimum and its end. */
  createDiscount(input: {
    discountId: string;
    code: string;
    percentOff: number | null;
    amountOff: number | null;
    currency: string;
    maxRedemptions: number | null;
  }): Promise<{ couponId: string }>;
  /**
   * Switches off a promotion code a store discount made before discounts
   * became bare coupons, so it can't be typed into plan checkout.
   */
  retirePromotionCode(promotionCodeId: string): Promise<void>;
  /**
   * Asks Stripe to refund part or all of a store payment (PRD 93, part C).
   * It changes nothing here: Stripe's `charge.refunded` webhook marks the
   * order. The same key returns the same refund, so a retry can't refund
   * twice.
   */
  refund(input: {
    paymentIntentId: string;
    amount: number;
    currency?: string;
    orderId: string;
    reason: "requested_by_customer" | "duplicate" | "fraudulent";
    idempotencyKey: string;
  }): Promise<{ id: string; status: string | null; amount: number }>;
  /**
   * Asks Stripe to end a subscription a store bundle started (PRD 93, part
   * D2), now: its order was refunded or cancelled. It changes nothing here:
   * Stripe's `customer.subscription.deleted` webhook records the end. One
   * already ended counts as done. Optional so a fake can leave it out.
   */
  cancelSubscription?(input: {
    subscriptionId: string;
    idempotencyKey: string;
  }): Promise<void>;
  /**
   * Voids an open invoice of a payment plan Stripe stopped short (PRD 126),
   * so its pay link can't take money. One that isn't open any more (paid,
   * voided, uncollectible) counts as done. Optional so a fake can leave it
   * out.
   */
  voidInvoice?(input: {
    invoiceId: string;
    idempotencyKey: string;
  }): Promise<void>;
  /** A plan price's currency (part D2), to check it's the store's. */
  priceCurrency?(priceId: string): Promise<string>;
  /**
   * Charges a payment that was only authorised (PRD 147, part B2b: the
   * host said yes). It changes nothing here: Stripe's
   * `payment_intent.succeeded` webhook pays the order. The same key
   * captures once. Optional so a fake can leave it out.
   */
  capturePayment?(input: {
    paymentIntentId: string;
    idempotencyKey: string;
  }): Promise<void>;
  /**
   * Releases a payment that was only authorised (the host said no, or
   * didn't answer in time). Stripe's `payment_intent.canceled` webhook
   * closes the order. One already released counts as done.
   */
  cancelPayment?(input: {
    paymentIntentId: string;
    idempotencyKey: string;
  }): Promise<void>;
}

/**
 * Stripe refused the consent box, or the recovery that goes with it (an
 * account outside the US, say).
 */
function consentRefused(error: unknown) {
  if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) return false;
  const said = `${error.param ?? ""} ${error.message}`;
  return (
    said.includes("consent_collection") || said.includes("after_expiration")
  );
}

export function createStripeStoreCheckout(
  stripe: Stripe,
): StoreCheckoutGateway {
  // A price's currency never changes, so each is asked of Stripe once.
  const currencies = new Map<string, Promise<string>>();
  // The modes Stripe refused the promotional-email consent box in, on this
  // account: never asked again.
  const consentRefusedIn = new Set<string>();
  return {
    async createSession(input) {
      const taxBehavior = input.pricesIncludeTax ? "inclusive" : "exclusive";
      const currency = input.currency.toLowerCase();
      const plan = input.instalments;
      const metadata = {
        storeOrderId: input.orderId,
        storeOrderNumber: String(input.orderNumber),
        // A payment plan's (PRD 126): billing routes its events by this.
        ...(plan ? { storeInstalments: String(plan.payments) } : {}),
      };
      // The bundle's lines, one-time prices: in subscription mode they go
      // on the first invoice only. A payment plan's are monthly.
      const lines = input.lines.map((line) => ({
        quantity: line.quantity,
        price_data: {
          currency,
          unit_amount: line.unitAmount,
          ...(plan ? { recurring: { interval: "month" as const } } : {}),
          ...(input.automaticTax ? { tax_behavior: taxBehavior } : {}),
          product_data: {
            name: line.name,
            ...(line.description ? { description: line.description } : {}),
            ...(line.image ? { images: [line.image] } : {}),
          },
        },
      }));
      const subscription = input.subscription;
      const subscriptionMetadata = { ...subscription?.metadata, ...metadata };
      const params: Stripe.Checkout.SessionCreateParams = {
        ui_mode: "embedded_page",
        return_url: input.returnUrl,
        client_reference_id: input.orderId,
        expires_at: Math.floor(input.expiresAt.getTime() / 1000),
        ...(subscription
          ? {
              mode: "subscription" as const,
              customer: subscription.customerId,
              // Stripe's tax needs the customer's address, and refuses an
              // existing customer without one unless Checkout may save
              // what the buyer types.
              ...(input.automaticTax
                ? { customer_update: { address: "auto" as const } }
                : {}),
              metadata: subscriptionMetadata,
              subscription_data: {
                metadata: subscriptionMetadata,
                description: `Order #${input.orderNumber}`,
              },
              line_items: [
                {
                  price: subscription.priceId,
                  quantity: subscription.quantity,
                },
                ...lines,
              ],
            }
          : plan
            ? {
                // Checkout makes the buyer a customer of their own.
                mode: "subscription" as const,
                metadata,
                subscription_data: {
                  metadata,
                  description: `Order #${input.orderNumber}`,
                },
                line_items: lines,
                ...(input.email ? { customer_email: input.email } : {}),
              }
            : {
                mode: "payment" as const,
                metadata,
                payment_intent_data: {
                  metadata: { storeOrderId: input.orderId },
                  description: `Order #${input.orderNumber}`,
                  ...(input.captureLater
                    ? { capture_method: "manual" as const }
                    : {}),
                },
                line_items: lines,
                ...(input.email ? { customer_email: input.email } : {}),
                ...(input.taxIds
                  ? {
                      customer_creation: "always" as const,
                      tax_id_collection: { enabled: true },
                    }
                  : { customer_creation: "if_required" as const }),
              }),
        ...(input.shipping && !subscription && !plan
          ? {
              shipping_address_collection: {
                allowed_countries: input.shipping
                  .countries as Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry[],
              },
              ...(input.shipping.rates.length
                ? {
                    shipping_options: input.shipping.rates.map((rate) => ({
                      shipping_rate_data: {
                        type: "fixed_amount" as const,
                        display_name: rate.name,
                        fixed_amount: { amount: rate.amount, currency },
                        ...(input.automaticTax
                          ? { tax_behavior: taxBehavior }
                          : {}),
                      },
                    })),
                  }
                : {}),
            }
          : {}),
        ...(input.managedPayments
          ? { managed_payments: { enabled: true } }
          : input.automaticTax
            ? { automatic_tax: { enabled: true } }
            : {}),
        // Only the code the server checked, as its coupon: no field in
        // Stripe's form, so affiliate and plan codes never work here.
        ...(input.coupon && !subscription && !plan
          ? { discounts: [{ coupon: input.coupon }] }
          : {}),
        ...(input.phone ? { phone_number_collection: { enabled: true } } : {}),
        branding_settings: {
          display_name: input.branding.displayName,
          button_color: input.branding.buttonColor,
          background_color: input.branding.backgroundColor,
          border_style: input.branding.borderStyle,
          font_family: input.branding
            .fontFamily as Stripe.Checkout.SessionCreateParams.BrandingSettings.FontFamily,
        },
      };
      // A retry of the same order reuses the session it made.
      const key = `store-order-${input.orderId}`;
      const mode = params.mode ?? "payment";
      const asking = !!input.promotionsConsent && !consentRefusedIn.has(mode);
      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create(
          asking
            ? {
                ...params,
                consent_collection: { promotions: "auto" },
                // Stripe's guide turns recovery on with the consent box, so
                // the expired session carries the consent and the address.
                after_expiration: { recovery: { enabled: true } },
              }
            : params,
          { idempotencyKey: key },
        );
      } catch (error) {
        if (!asking || !consentRefused(error)) throw error;
        // Not for this account (outside the US): the session goes without
        // the box, as do the ones after it.
        consentRefusedIn.add(mode);
        session = await stripe.checkout.sessions.create(params, {
          idempotencyKey: `${key}-no-consent`,
        });
      }
      if (!session.client_secret)
        throw new Error("Checkout session has no client secret");
      return { id: session.id, clientSecret: session.client_secret };
    },
    async expireSession(id) {
      try {
        await stripe.checkout.sessions.expire(id);
        return "expired";
      } catch (error) {
        // Only an open session can be expired: see what it is now.
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError))
          throw error;
        const session = await stripe.checkout.sessions.retrieve(id);
        if (session.status === "complete") return "complete";
        if (session.status === "expired") return "expired";
        throw error;
      }
    },
    async createDiscount(input) {
      const coupon = await stripe.coupons.create(
        {
          name: input.code,
          duration: "once",
          ...(input.percentOff !== null
            ? { percent_off: input.percentOff }
            : {
                amount_off: input.amountOff ?? 0,
                currency: input.currency.toLowerCase(),
              }),
          ...(input.maxRedemptions !== null
            ? { max_redemptions: input.maxRedemptions }
            : {}),
          metadata: { storeDiscountId: input.discountId },
        },
        { idempotencyKey: `store-coupon-${input.discountId}` },
      );
      return { couponId: coupon.id };
    },
    async retirePromotionCode(promotionCodeId) {
      await stripe.promotionCodes.update(promotionCodeId, { active: false });
    },
    async refund(input) {
      const refund = await stripe.refunds.create(
        {
          payment_intent: input.paymentIntentId,
          amount: input.amount,
          reason: input.reason,
          metadata: { storeOrderId: input.orderId },
        },
        { idempotencyKey: input.idempotencyKey },
      );
      return { id: refund.id, status: refund.status, amount: refund.amount };
    },
    async cancelSubscription({ subscriptionId, idempotencyKey }) {
      try {
        await stripe.subscriptions.cancel(
          subscriptionId,
          {},
          { idempotencyKey },
        );
      } catch (error) {
        // Only a live subscription can be cancelled: see what it is now.
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError))
          throw error;
        const subscription =
          await stripe.subscriptions.retrieve(subscriptionId);
        if (subscription.status !== "canceled") throw error;
      }
    },
    async voidInvoice({ invoiceId, idempotencyKey }) {
      try {
        await stripe.invoices.voidInvoice(invoiceId, {}, { idempotencyKey });
      } catch (error) {
        // Only an open invoice can be voided: see what it is now.
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError))
          throw error;
        const invoice = await stripe.invoices.retrieve(invoiceId);
        if (invoice.status === "open") throw error;
      }
    },
    async capturePayment({ paymentIntentId, idempotencyKey }) {
      await stripe.paymentIntents.capture(
        paymentIntentId,
        {},
        { idempotencyKey },
      );
    },
    async cancelPayment({ paymentIntentId, idempotencyKey }) {
      try {
        await stripe.paymentIntents.cancel(
          paymentIntentId,
          {},
          { idempotencyKey },
        );
      } catch (error) {
        // Only an uncaptured payment can be released: see what it is now.
        if (!(error instanceof Stripe.errors.StripeInvalidRequestError))
          throw error;
        const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
        if (intent.status !== "canceled") throw error;
      }
    },
    priceCurrency(priceId) {
      let currency = currencies.get(priceId);
      if (!currency) {
        currency = stripe.prices
          .retrieve(priceId)
          .then((price) => price.currency);
        currencies.set(priceId, currency);
        currency.catch(() => currencies.delete(priceId));
      }
      return currency;
    },
  };
}
