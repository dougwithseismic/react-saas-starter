import type {
  BillingInterval,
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
 * Pluggable payment provider contract (PRD 176–178).
 * Every Merchant of Record adapter (Paddle, Lemon Squeezy, Whop) implements
 * this interface so checkout, customer portal, and cryptographically verified
 * webhooks flow through one unified billing & entitlement pipeline.
 */
export interface PaymentProviderAdapter {
  readonly id: PaymentProviderId;
  isConfigured(): boolean;
  missingEnvVars(): string[];
  /** Returns which paid plans have a configured monthly/yearly price ID. */
  soldPlans(): { sold: PaidPlanId[]; yearly: PaidPlanId[] };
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
}
