import type { PlanId } from "@repo/contracts";
import type { Database } from "@repo/db";
import type Stripe from "stripe";

export type BillingTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];

// A paid invoice, resolved to the organisation that owns it. Amounts are in
// the currency's smallest unit, as Stripe sends them.
export type InvoicePaid = {
  eventId: string;
  invoiceId: string;
  organizationId: string;
  stripeCustomerId: string;
  subscriptionId: string | null;
  plan: string | null;
  amountPaid: number;
  // The tax inside amountPaid, inclusive or exclusive, so amountPaid - tax
  // is the payment net of tax.
  tax: number;
  currency: string;
  billingReason: string | null;
  paidAt: Date;
  // Stripe promotion code ids on the invoice's discounts (PRD 45).
  promotionCodes?: string[];
};

// Money taken back from an invoice's payment: a refund, or a chargeback the
// business lost. For a refund Stripe reports the running total, so
// amountRefunded only grows; a listener that keeps the largest value it has
// seen is safe against redelivery and out-of-order events. For a chargeback
// it is the disputed amount. The organisation is null when it has been
// deleted since, as its Stripe customer link goes with it.
export type InvoiceRefunded = {
  eventId: string;
  invoiceId: string;
  organizationId: string | null;
  reason: "refund" | "chargeback";
  chargeId: string;
  // The payment, when known, and how much of it has been taken back.
  amount: number;
  amountRefunded: number;
  currency: string;
  fullyRefunded: boolean;
  refundedAt: Date;
};

// A payment Stripe couldn't take for an invoice; Stripe retries it (PRD 48).
export type InvoicePaymentFailed = {
  eventId: string;
  invoiceId: string;
  organizationId: string;
  organizationName: string | null;
  amountDue: number;
  currency: string;
};

// A subscription event that changed an organisation's plan or the seats
// Stripe confirms on a per-seat plan (null on a flat one), from what it had
// before the event (PRD 68).
export type PlanChanged = {
  eventId: string;
  organizationId: string;
  from: { plan: PlanId; seats: number | null };
  to: { plan: PlanId; seats: number | null };
};

// A store checkout session (PRD 93): a payment-mode session whose metadata
// names a store order. The store's order writer is the only listener that
// marks an order paid.
export type StoreSessionEvent = {
  eventId: string;
  kind:
    | "completed"
    | "async_payment_succeeded"
    | "async_payment_failed"
    | "expired";
  session: Stripe.Checkout.Session;
  at: Date;
};

// Money taken back from a store order's payment: a refund or a lost
// chargeback on a charge that paid no invoice, matched to its order by the
// payment intent. amountRefunded is Stripe's running total, as above.
export type StoreChargeRefunded = {
  eventId: string;
  paymentIntentId: string;
  reason: "refund" | "chargeback";
  amount: number;
  amountRefunded: number;
  currency: string;
  fullyRefunded: boolean;
  refundedAt: Date;
};

export type BillingHookContext = {
  // Runs the task after the webhook transaction commits, and only then; use
  // it for analytics and other side effects that must not happen twice.
  afterCommit(task: () => void): void;
};
type Listener<T> = (
  event: T,
  tx: BillingTransaction,
  context: BillingHookContext,
) => Promise<void>;

// Other modules subscribe here; the affiliate module, for example, writes a
// commission when an attributed organisation pays and reverses it on a
// refund. Listeners run inside the webhook's transaction with the event's
// processed-id insert, so their writes happen once per Stripe event. A
// listener that throws rolls the event back; the webhook answers 500 and
// Stripe delivers it again later.
export type BillingHooks = {
  invoicePaid?: Array<Listener<InvoicePaid>>;
  invoiceRefunded?: Array<Listener<InvoiceRefunded>>;
  invoicePaymentFailed?: Array<Listener<InvoicePaymentFailed>>;
  planChanged?: Array<Listener<PlanChanged>>;
  storeSession?: Array<Listener<StoreSessionEvent>>;
  storeRefunded?: Array<Listener<StoreChargeRefunded>>;
};

// Several modules' listeners as one set, run in the order given.
export function combineHooks(...sets: BillingHooks[]): BillingHooks {
  return {
    invoicePaid: sets.flatMap((set) => set.invoicePaid ?? []),
    invoiceRefunded: sets.flatMap((set) => set.invoiceRefunded ?? []),
    invoicePaymentFailed: sets.flatMap((set) => set.invoicePaymentFailed ?? []),
    planChanged: sets.flatMap((set) => set.planChanged ?? []),
    storeSession: sets.flatMap((set) => set.storeSession ?? []),
    storeRefunded: sets.flatMap((set) => set.storeRefunded ?? []),
  };
}
