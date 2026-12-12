import { z } from "zod";
import {
  billingIntervalSchema,
  paidPlanIdSchema,
  subscriptionStatuses,
} from "./billing.js";

/**
 * Pluggable Payment Providers & Merchant of Record (MoR) contracts
 * (PRD 154 + PRD 176–178).
 */
export const paymentProviderIds = [
  "stripe",
  "stripe_managed",
  "paddle",
  "lemonsqueezy",
  "whop",
] as const;
export const paymentProviderIdSchema = z.enum(paymentProviderIds);
export type PaymentProviderId = z.infer<typeof paymentProviderIdSchema>;

export const morWebhookProviderIds = [
  "paddle",
  "lemonsqueezy",
  "whop",
] as const;
export const morWebhookProviderIdSchema = z.enum(morWebhookProviderIds);
export type MorWebhookProviderId = z.infer<typeof morWebhookProviderIdSchema>;

export type PaymentProviderMeta = {
  id: PaymentProviderId;
  name: string;
  shortName: string;
  isMerchantOfRecord: boolean;
  handlesGlobalTax: boolean;
  handlesFraudAndDisputes: boolean;
  supportsLocalCurrency: boolean;
  supportsSubscriptions: boolean;
  supportsOneTimeProducts: boolean;
  webhookPath: string;
  requiredEnvVars: readonly string[];
  description: string;
};

export const paymentProviderMeta: Record<
  PaymentProviderId,
  PaymentProviderMeta
> = {
  stripe: {
    id: "stripe",
    name: "Stripe (Standard)",
    shortName: "Stripe",
    isMerchantOfRecord: false,
    handlesGlobalTax: false,
    handlesFraudAndDisputes: false,
    supportsLocalCurrency: false,
    supportsSubscriptions: true,
    supportsOneTimeProducts: true,
    webhookPath: "/api/billing/webhook",
    requiredEnvVars: [
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_PRICE_PRO",
    ],
    description:
      "Direct Stripe Billing & Checkout with optional Stripe Tax and B2B VAT/GST ID collection. You remain the seller of record.",
  },
  stripe_managed: {
    id: "stripe_managed",
    name: "Stripe Managed Payments (MoR)",
    shortName: "Stripe MoR",
    isMerchantOfRecord: true,
    handlesGlobalTax: true,
    handlesFraudAndDisputes: true,
    supportsLocalCurrency: true,
    supportsSubscriptions: true,
    supportsOneTimeProducts: true,
    webhookPath: "/api/billing/webhook",
    requiredEnvVars: [
      "STRIPE_SECRET_KEY",
      "STRIPE_WEBHOOK_SECRET",
      "STRIPE_PRICE_PRO",
      "STRIPE_MANAGED_PAYMENTS",
    ],
    description:
      "Stripe acts as Merchant of Record for eligible digital products, SaaS plans, courses, and software licenses — with automatic fallback to standard Stripe for physical goods or mixed carts.",
  },
  paddle: {
    id: "paddle",
    name: "Paddle Billing (MoR)",
    shortName: "Paddle",
    isMerchantOfRecord: true,
    handlesGlobalTax: true,
    handlesFraudAndDisputes: true,
    supportsLocalCurrency: true,
    supportsSubscriptions: true,
    supportsOneTimeProducts: true,
    webhookPath: "/api/billing/webhooks/paddle",
    requiredEnvVars: [
      "PADDLE_API_KEY",
      "PADDLE_WEBHOOK_SECRET",
      "PADDLE_PRICE_PRO",
    ],
    description:
      "Turnkey B2B/B2C SaaS Merchant of Record handling global VAT/sales tax remittance, localized pricing, invoicing, and chargeback protection.",
  },
  lemonsqueezy: {
    id: "lemonsqueezy",
    name: "Lemon Squeezy (MoR)",
    shortName: "Lemon Squeezy",
    isMerchantOfRecord: true,
    handlesGlobalTax: true,
    handlesFraudAndDisputes: true,
    supportsLocalCurrency: true,
    supportsSubscriptions: true,
    supportsOneTimeProducts: true,
    webhookPath: "/api/billing/webhooks/lemonsqueezy",
    requiredEnvVars: [
      "LEMONSQUEEZY_API_KEY",
      "LEMONSQUEEZY_STORE_ID",
      "LEMONSQUEEZY_WEBHOOK_SECRET",
      "LEMONSQUEEZY_VARIANT_PRO",
    ],
    description:
      "Indie-friendly Merchant of Record for SaaS subscriptions and digital downloads with hosted checkout and global tax compliance.",
  },
  whop: {
    id: "whop",
    name: "Whop Payments (MoR)",
    shortName: "Whop",
    isMerchantOfRecord: true,
    handlesGlobalTax: true,
    handlesFraudAndDisputes: true,
    supportsLocalCurrency: true,
    supportsSubscriptions: true,
    supportsOneTimeProducts: true,
    webhookPath: "/api/billing/webhooks/whop",
    requiredEnvVars: [
      "WHOP_API_KEY",
      "WHOP_COMPANY_ID",
      "WHOP_WEBHOOK_SECRET",
      "WHOP_PLAN_PRO",
    ],
    description:
      "Creator-native Merchant of Record built for digital memberships, courses, communities, and SaaS with instant global checkout.",
  },
};

// ---------------------------------------------------------------------------
// Stripe Managed Payments tax categories & eligibility (PRD 154)
// ---------------------------------------------------------------------------

export const productTaxCategories = [
  "saas",
  "course",
  "digital_download",
  "ebook",
  "software_license",
  "physical",
  "coaching",
  "event_ticket",
  "other",
] as const;
export const productTaxCategorySchema = z.enum(productTaxCategories);
export type ProductTaxCategory = z.infer<typeof productTaxCategorySchema>;

export const productTaxCategoryInfo: Record<
  ProductTaxCategory,
  {
    label: string;
    stripeTaxCode: string;
    managedPaymentsEligible: boolean;
    description: string;
  }
> = {
  saas: {
    label: "Software as a Service (SaaS)",
    stripeTaxCode: "txcd_10103001",
    managedPaymentsEligible: true,
    description: "Cloud software subscriptions and hosted apps.",
  },
  course: {
    label: "Online course (self-paced)",
    stripeTaxCode: "txcd_20060357",
    managedPaymentsEligible: true,
    description: "Pre-recorded courses and digital educational content.",
  },
  digital_download: {
    label: "Digital download / template",
    stripeTaxCode: "txcd_10000000",
    managedPaymentsEligible: true,
    description: "Downloadable files, templates, audio, or video.",
  },
  ebook: {
    label: "E-book / digital publication",
    stripeTaxCode: "txcd_10302000",
    managedPaymentsEligible: true,
    description: "Electronic books, guides, and PDF publications.",
  },
  software_license: {
    label: "Downloadable software / license key",
    stripeTaxCode: "txcd_10202000",
    managedPaymentsEligible: true,
    description: "Desktop apps, plugins, or licensed software kits.",
  },
  physical: {
    label: "Physical goods (shipped)",
    stripeTaxCode: "txcd_99999999",
    managedPaymentsEligible: false,
    description:
      "Tangible shipped products — automatically uses standard Stripe Checkout.",
  },
  coaching: {
    label: "Live coaching / 1:1 booking",
    stripeTaxCode: "txcd_20060045",
    managedPaymentsEligible: false,
    description:
      "Human-delivered services and live bookings — uses standard Stripe Checkout.",
  },
  event_ticket: {
    label: "In-person event ticket",
    stripeTaxCode: "txcd_20060000",
    managedPaymentsEligible: false,
    description:
      "In-person workshops or conferences — uses standard Stripe Checkout.",
  },
  other: {
    label: "Other / standard checkout",
    stripeTaxCode: "txcd_99999999",
    managedPaymentsEligible: false,
    description: "Falls back to standard Stripe Checkout.",
  },
};

export type ManagedPaymentsCartItem = {
  kind: string;
  taxCode?: string | null;
  isInstalment?: boolean;
};

export type ManagedPaymentsEligibility =
  | { eligible: true; reason: null }
  | { eligible: false; reason: string };

const eligibleTaxCodes = new Set(
  Object.values(productTaxCategoryInfo)
    .filter((item) => item.managedPaymentsEligible)
    .map((item) => item.stripeTaxCode),
);

const eligibleDigitalKinds = new Set([
  "digital",
  "course",
  "page",
  "saas",
  "digital_download",
  "ebook",
  "software_license",
  "plan",
  "bundle",
]);

/**
 * Pure mixed-cart eligibility check for Stripe Managed Payments (PRD 154).
 * Returns `{ eligible: true }` only when every item in the cart is an eligible
 * digital good without instalments. Physical goods, bookings/coaching,
 * in-person event tickets, unknown kinds, or mixed carts cleanly fall back to
 * standard Stripe.
 */
export function checkManagedPaymentsEligibility(
  items: readonly ManagedPaymentsCartItem[],
): ManagedPaymentsEligibility {
  if (items.length === 0) {
    return { eligible: false, reason: "Cart is empty" };
  }
  for (const item of items) {
    if (item.isInstalment) {
      return {
        eligible: false,
        reason:
          "Payment plans (instalments) fall back to standard Stripe Checkout.",
      };
    }
    if (item.kind === "physical") {
      return {
        eligible: false,
        reason:
          "Physical goods are excluded from Managed Payments; using standard Stripe Checkout.",
      };
    }
    if (item.kind === "ticket" || item.kind === "event_ticket") {
      return {
        eligible: false,
        reason: "Event tickets fall back to standard Stripe Checkout.",
      };
    }
    if (item.kind === "booking" || item.kind === "coaching") {
      return {
        eligible: false,
        reason:
          "Live bookings and coaching services fall back to standard Stripe Checkout.",
      };
    }
    if (!eligibleDigitalKinds.has(item.kind)) {
      return {
        eligible: false,
        reason: `Item kind "${item.kind}" is not eligible for Managed Payments; using standard Stripe Checkout.`,
      };
    }
    if (item.taxCode && !eligibleTaxCodes.has(item.taxCode)) {
      return {
        eligible: false,
        reason: `Tax code ${item.taxCode} is not eligible for Managed Payments; using standard Stripe Checkout.`,
      };
    }
  }
  return { eligible: true, reason: null };
}

// ---------------------------------------------------------------------------
// Normalized provider-agnostic billing events (PRD 176)
// ---------------------------------------------------------------------------

export const normalizedBillingEventTypes = [
  "subscription.upserted",
  "subscription.canceled",
  "payment.succeeded",
  "payment.failed",
  "payment.refunded",
  "checkout.completed",
] as const;
export const normalizedBillingEventTypeSchema = z.enum(
  normalizedBillingEventTypes,
);
export type NormalizedBillingEventType = z.infer<
  typeof normalizedBillingEventTypeSchema
>;

export const normalizedBillingEventSchema = z.object({
  provider: paymentProviderIdSchema,
  externalEventId: z.string().min(1),
  type: normalizedBillingEventTypeSchema,
  occurredAt: z.string(),
  organizationId: z.string().nullable(),
  userId: z.string().nullable().optional(),
  providerCustomerId: z.string().nullable().optional(),
  providerSubscriptionId: z.string().nullable().optional(),
  providerPriceId: z.string().nullable().optional(),
  plan: paidPlanIdSchema.nullable().optional(),
  status: z.enum(subscriptionStatuses).optional(),
  interval: billingIntervalSchema.nullable().optional(),
  quantity: z.number().int().positive().nullable().optional(),
  amountMinor: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().nullable().optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
  currentPeriodStart: z.string().nullable().optional(),
  currentPeriodEnd: z.string().nullable().optional(),
  trialStart: z.string().nullable().optional(),
  trialEnd: z.string().nullable().optional(),
  canceledAt: z.string().nullable().optional(),
  endedAt: z.string().nullable().optional(),
  invoiceId: z.string().nullable().optional(),
  creditPackId: z.string().nullable().optional(),
  fullyRefunded: z.boolean().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
  summary: z.string().default(""),
});
export type NormalizedBillingEvent = z.infer<
  typeof normalizedBillingEventSchema
>;

// ---------------------------------------------------------------------------
// Admin → Subscriptions → Providers overview DTO
// ---------------------------------------------------------------------------

export const paymentProviderStatusSchema = z.object({
  id: paymentProviderIdSchema,
  name: z.string(),
  shortName: z.string(),
  isMerchantOfRecord: z.boolean(),
  handlesGlobalTax: z.boolean(),
  handlesFraudAndDisputes: z.boolean(),
  supportsLocalCurrency: z.boolean(),
  active: z.boolean(),
  configured: z.boolean(),
  missingEnvVars: z.array(z.string()),
  webhookPath: z.string(),
  activeSubscriptions: z.number().int().nonnegative(),
  events24h: z.number().int().nonnegative(),
  description: z.string(),
});
export type PaymentProviderStatus = z.infer<typeof paymentProviderStatusSchema>;

export const paymentProviderEventItemSchema = z.object({
  id: z.string(),
  provider: paymentProviderIdSchema,
  externalEventId: z.string(),
  eventType: z.string(),
  organizationId: z.string().nullable(),
  status: z.enum(["applied", "ignored", "failed"]),
  summary: z.string(),
  receivedAt: z.string(),
});
export type PaymentProviderEventItem = z.infer<
  typeof paymentProviderEventItemSchema
>;

export const adminPaymentProvidersOverviewSchema = z.object({
  activeProvider: paymentProviderIdSchema,
  merchantOfRecordActive: z.boolean(),
  managedPaymentsEnabled: z.boolean(),
  providers: z.array(paymentProviderStatusSchema),
  recentEvents: z.array(paymentProviderEventItemSchema),
  totalEvents24h: z.number().int().nonnegative(),
});
export type AdminPaymentProvidersOverview = z.infer<
  typeof adminPaymentProvidersOverviewSchema
>;
