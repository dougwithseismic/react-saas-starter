import { createHash } from "node:crypto";
import type { Invoice, PaidPlanId } from "@repo/contracts";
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
    successUrl: string;
    cancelUrl: string;
    /** A Stripe Checkout locale (PRD 54); none lets Stripe choose. */
    locale?: string;
    /**
     * More metadata for the session and its subscription: a paywall's
     * checkout names the paywall, page, device and source (PRD 94).
     */
    metadata?: Record<string, string>;
  }): Promise<string>;
  createPortal(input: {
    customerId: string;
    returnUrl: string;
  }): Promise<string>;
  listInvoices(customerId: string): Promise<Invoice[]>;
  // The invoice a payment intent paid, or null for a payment that wasn't
  // for an invoice. Used to match refunds to invoices.
  findInvoiceForPayment(paymentIntentId: string): Promise<string | null>;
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
    idempotencyKey: string;
  }): Promise<void>;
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
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: input.customerId,
        client_reference_id: input.organizationId,
        line_items: [{ price: input.priceId, quantity: input.quantity }],
        allow_promotion_codes: true,
        metadata,
        subscription_data: {
          metadata,
          ...(input.trialDays > 0
            ? { trial_period_days: input.trialDays }
            : {}),
        },
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
        locale: (input.locale ??
          "auto") as Stripe.Checkout.SessionCreateParams.Locale,
      });
      if (!session.url) throw new Error("Checkout session has no URL");
      return session.url;
    },
    async createPortal({ customerId, returnUrl }) {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
      });
      return session.url;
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
          proration_behavior: "create_prorations",
        },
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
