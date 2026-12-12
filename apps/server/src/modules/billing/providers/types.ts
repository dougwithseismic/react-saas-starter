import type {
  BillingInterval,
  Invoice,
  NormalizedBillingEvent,
  PaidPlanId,
  PaymentProviderId,
} from "@repo/contracts";

export type ProviderCheckoutInput = {
  organizationId: string;
  userId: string;
  userEmail: string;
  plan: PaidPlanId;
  interval: BillingInterval;
  quantity: number;
  successUrl: string;
  cancelUrl: string;
  customerId?: string | null;
  locale?: string;
  metadata?: Record<string, string>;
};

export type ProviderOneTimeLine = {
  name: string;
  description?: string | null;
  unitAmount: number;
  quantity: number;
};

export type ProviderOneTimeCheckoutInput = {
  /** Human-readable order / pack / booking / gift title. */
  title: string;
  description?: string | null;
  amountMinor: number;
  currency: string;
  lines?: readonly ProviderOneTimeLine[];
  customerEmail?: string | null;
  customerId?: string | null;
  successUrl: string;
  cancelUrl: string;
  locale?: string;
  metadata: Record<string, string>;
};

export type ProviderRefundInput = {
  providerPaymentId: string;
  amountMinor?: number;
  currency?: string;
  reason?: string;
  idempotencyKey?: string;
};

export type ProviderRefundResult = {
  id: string;
  status: string | null;
  amount: number;
};

export type ProviderCheckoutResult = {
  url: string;
  providerSessionId?: string | null;
};

export type ProviderPortalInput = {
  organizationId: string;
  providerCustomerId: string;
  providerSubscriptionId?: string | null;
  returnUrl: string;
};

export type ProviderPortalResult = {
  url: string;
};

export type WebhookVerificationResult =
  | { ok: true; event: NormalizedBillingEvent | null; ignoredReason?: string }
  | { ok: false; status: 400 | 401 | 503; code: string; message: string };

/**
 * Pluggable payment provider contract (PRD 176–181).
 * Every Merchant of Record adapter (Paddle, Lemon Squeezy, Whop) implements
 * this interface so subscriptions, one-time payments, store orders, customer
 * portals, invoices, pauses, seat updates, refunds, and cryptographically
 * verified webhooks flow through one unified billing pipeline with zero Stripe keys.
 */
export interface PaymentProviderAdapter {
  readonly id: PaymentProviderId;
  isConfigured(): boolean;
  missingEnvVars(): string[];
  /** Returns which paid plans have a configured monthly/yearly price ID. */
  soldPlans(): {
    sold: PaidPlanId[];
    monthly?: PaidPlanId[];
    yearly: PaidPlanId[];
  };
  createPlanCheckout(
    input: ProviderCheckoutInput,
  ): Promise<ProviderCheckoutResult>;
  createCustomerPortal(
    input: ProviderPortalInput,
  ): Promise<ProviderPortalResult>;
  verifyAndNormalizeWebhook(
    rawBody: string,
    headers: Headers,
  ): Promise<WebhookVerificationResult>;
  /** Lists recent invoices/transactions for a customer or subscription (PRD 179). */
  listInvoices?(input: {
    providerCustomerId: string;
    providerSubscriptionId?: string | null;
  }): Promise<Invoice[]>;
  /** Pauses billing collection until `resumesAt` (PRD 179 cancel-save offer). */
  pauseSubscription?(input: {
    providerSubscriptionId: string;
    resumesAt: Date;
  }): Promise<void>;
  /** Updates seat quantity on a per-seat subscription (PRD 179). */
  updateSeats?(input: {
    providerSubscriptionId: string;
    quantity: number;
  }): Promise<void>;
  /** Moves an open subscription to another billing interval (PRD 179). */
  switchInterval?(input: {
    providerSubscriptionId: string;
    plan: PaidPlanId;
    interval: BillingInterval;
  }): Promise<void>;
  /** Creates a hosted one-time checkout (credit packs, gifts, bookings, store orders — PRD 180/181). */
  createOneTimeCheckout?(
    input: ProviderOneTimeCheckoutInput,
  ): Promise<ProviderCheckoutResult>;
  /** Issues a full or partial refund for a one-time payment/order (PRD 180/181). */
  refundPayment?(input: ProviderRefundInput): Promise<ProviderRefundResult>;
}
