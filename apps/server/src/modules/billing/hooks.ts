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
  // A store bundle that started this subscription (PRD 93, part D2): the
  // part of the first invoice's payment, net of tax, that was the bundle's
  // one-time price rather than the plan. The store's own rules decide what
  // that part earns, so affiliates leave it out of the plan's commission.
  storeOneTime?: number;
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
  // The first this site hears of a subscription moved from elsewhere (PRD
  // 100, part C3): the person paid for it already, so nothing welcomes
  // them as a new subscriber.
  moved?: boolean;
};

// A store checkout session (PRD 93): a session whose metadata names a store
// order, in payment mode, or in subscription mode for a bundle that starts
// its plan's subscription (part D2). The store's order writer is the only
// listener that marks an order paid.
export type StoreSessionEvent = {
  eventId: string;
  kind:
    | "completed"
    | "async_payment_succeeded"
    | "async_payment_failed"
    | "expired";
  session: Stripe.Checkout.Session;
  at: Date;
  // The payment that paid it: the session's, or for subscription mode the
  // first invoice's, looked up before the transaction.
  paymentIntentId: string | null;
};

// Money taken back from a store order's payment: a refund or a lost
// chargeback on a charge that paid no invoice, matched to its order by the
// payment intent. amountRefunded is Stripe's running total, as above. One
// on an invoice's payment comes too, with the invoice (PRD 93, part D2: a
// bundle that started a subscription was paid by its first invoice); the
// store skips it when no order of its own was paid by it.
export type StoreChargeRefunded = {
  eventId: string;
  paymentIntentId: string;
  invoiceId: string | null;
  reason: "refund" | "chargeback";
  amount: number;
  amountRefunded: number;
  currency: string;
  fullyRefunded: boolean;
  refundedAt: Date;
};

// A store payment plan's invoice (PRD 126), paid or failed: one of its
// monthly payments, the first being the checkout's. Told apart from a
// workspace's by `storeInstalments` in its subscription's metadata, so it
// never reaches billing's organisation listeners. The payment intent of a
// paid one is looked up before the transaction.
export type StorePlanInvoice = {
  eventId: string;
  kind: "paid" | "failed";
  invoiceId: string;
  orderId: string;
  subscriptionId: string | null;
  paymentIntentId: string | null;
  // Paid: what it charged; failed: what's due. Any tax in it, and its
  // subtotal and tax, as an order keeps them.
  amount: number;
  subtotal: number;
  tax: number;
  currency: string;
  billingReason: string | null;
  // A failed one's next try, or null when Stripe has given up retrying.
  nextAttemptAt: Date | null;
  hostedInvoiceUrl: string | null;
  at: Date;
};

// A store payment plan's subscription changed or ended (PRD 126).
export type StorePlanSubscription = {
  eventId: string;
  kind: "created" | "updated" | "deleted";
  subscriptionId: string;
  orderId: string;
  status: Stripe.Subscription.Status;
  at: Date;
};

// A prepaid credit top-up pack paid via Stripe Checkout (PRD 169).
export type CreditTopUpSessionEvent = {
  eventId: string;
  session: Stripe.Checkout.Session;
  at: Date;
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
  storePlanInvoice?: Array<Listener<StorePlanInvoice>>;
  storePlanSubscription?: Array<Listener<StorePlanSubscription>>;
  creditTopUpSession?: Array<Listener<CreditTopUpSessionEvent>>;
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
    storePlanInvoice: sets.flatMap((set) => set.storePlanInvoice ?? []),
    storePlanSubscription: sets.flatMap(
      (set) => set.storePlanSubscription ?? [],
    ),
    creditTopUpSession: sets.flatMap((set) => set.creditTopUpSession ?? []),
  };
}
