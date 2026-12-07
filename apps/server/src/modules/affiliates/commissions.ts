import { randomUUID } from "node:crypto";
import {
  type AffiliateTerms,
  type CommissionCaps,
  type CommissionRate,
  capCommission,
  capsOrNull,
  commissionBasisPoints,
  commissionFor,
  isSampleData,
  type OrderStatus,
  orderPaid,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  isNotNull,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
  InvoiceRefunded,
  StoreChargeRefunded,
  StorePlanInvoice,
  StoreSessionEvent,
} from "../billing/hooks.js";
import { courseSaleOf, planSaleOf } from "../store/course-sales.js";
import { type Customer, capRooms, capsFor, lockAffiliate } from "./caps.js";

const day = 86_400_000;

// The same day of the month, `months` later, in UTC; the 31st becomes the
// last day of a shorter month.
export function addMonths(date: Date, months: number) {
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  target.setUTCHours(
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
  return target;
}

// Whether a payment falls inside the commission months, counted from the
// organisation's first payment. A renewal lands on the anniversary give or
// take a few seconds, so the window ends a day early: twelve months of a
// monthly plan earn twelve times, and a yearly plan's renewal doesn't earn.
export function withinCommissionMonths(
  firstPaidAt: Date,
  paidAt: Date,
  months: number | null,
) {
  if (months === null) return true;
  return paidAt.getTime() < addMonths(firstPaidAt, months).getTime() - day;
}

// What is left of a commission after `refunded` of the payment it came from
// has been refunded: the same share of the commission.
export function remainingCommission(
  earned: number,
  amountPaid: number,
  refunded: number,
) {
  if (amountPaid <= 0 || refunded >= amountPaid) return 0;
  return Math.round((earned * (amountPaid - refunded)) / amountPaid);
}

type Options = {
  terms: AffiliateTerms;
  analytics: AnalyticsSink;
  logger: Pick<Logger, "error">;
  // Emails the affiliate about a commission, after the webhook commits.
  onEarned?: (affiliateId: string, amount: number, currency: string) => void;
  // Flags an affiliate whose commissions are often refunded.
  checkRefundRate?: (
    tx: BillingTransaction,
    affiliateId: string,
  ) => Promise<void>;
  // Looks at a course sale's buyer for signs the affiliate is them, once the
  // webhook commits (courseSaleHooks only).
  checkSale?: (
    affiliateId: string,
    storeOrderId: string,
    buyerId: string,
  ) => void;
  // Credits the organisation to the affiliate whose coupon code the invoice
  // used, before the commission is worked out (PRD 45). May return a check
  // to run once the webhook commits.
  attributeCoupon?: (
    tx: BillingTransaction,
    organizationId: string,
    promotionCodes: string[],
  ) => Promise<(() => void) | undefined>;
};

// The rate an affiliate earned at, at a moment: the latest rate an admin set
// for them before it; or else the rate of the group they were in then, as it
// stood then; or else the program's terms. A change applies to invoices paid
// after it, as a change to the terms does. With it, the caps of the group
// they were in then, as they stood then (PRD 138): their own rate leaves
// the group's caps, and no group then means no caps. One query, inside the
// billing transaction.
export async function rateAt(
  reader: Pick<Database, "select">,
  affiliateId: string,
  at: Date,
  terms: Pick<AffiliateTerms, "commissionPercent" | "commissionMonths">,
) {
  const own = schema.affiliateRateChanges;
  const member = schema.affiliateGroupMemberships;
  const group = schema.affiliateGroupRateChanges;
  const ownRate = reader
    .select({ rate: own.rate })
    .from(own)
    .where(and(eq(own.affiliateId, affiliateId), lte(own.changedAt, at)))
    .orderBy(desc(own.changedAt))
    .limit(1);
  const groupThen = reader
    .select({ groupId: member.groupId })
    .from(member)
    .where(and(eq(member.affiliateId, affiliateId), lte(member.changedAt, at)))
    .orderBy(desc(member.changedAt))
    .limit(1);
  const groupChange = <T extends typeof group.rate | typeof group.caps>(
    column: T,
  ) =>
    reader
      .select({ value: column })
      .from(group)
      .where(
        and(eq(group.groupId, sql`(${groupThen})`), lte(group.changedAt, at)),
      )
      .orderBy(desc(group.changedAt))
      .limit(1);
  const [row] = await reader
    .select({
      own: sql<CommissionRate | null>`(${ownRate})`,
      group: sql<CommissionRate | null>`(${groupChange(group.rate)})`,
      caps: sql<CommissionCaps | null>`(${groupChange(group.caps)})`,
    })
    .from(schema.affiliates)
    .where(eq(schema.affiliates.id, affiliateId))
    .limit(1);
  const rate = row?.own ?? row?.group ?? terms;
  return {
    commissionPercent: rate.commissionPercent,
    commissionMonths: rate.commissionMonths,
    caps: capsOrNull(row?.caps),
  };
}
type Listener<T> = (
  event: T,
  tx: BillingTransaction,
  context: BillingHookContext,
) => Promise<void>;
type Taken = { refunded: number; disputed: number };

// What a refund or chargeback has taken from a payment so far. Stripe
// reports refunds as a running total, so the largest wins; a chargeback is
// the disputed amount. Neither can take more than was paid.
function taken(amountPaid: number, refunds: Taken) {
  return Math.min(amountPaid, refunds.refunded + refunds.disputed);
}
function afterRefund(previous: Taken, event: InvoiceRefunded, paid: number) {
  if (event.reason === "chargeback")
    return {
      refunded: previous.refunded,
      disputed: Math.max(previous.disputed, event.amountRefunded),
    };
  return {
    refunded: Math.max(
      previous.refunded,
      event.fullyRefunded ? paid : event.amountRefunded,
    ),
    disputed: previous.disputed,
  };
}

// The paid and refunded events for one invoice can arrive together. A lock
// per invoice, held to the end of the webhook's transaction, makes the
// second wait for the first, so a refund is never missed by both.
async function lockInvoice(tx: BillingTransaction, invoiceId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(19, hashtext(${invoiceId}))`,
  );
}

// Postgres's deadlock and serialization failure: the transaction lost a
// race with another, and would go through if run again.
const lostRace = new Set(["40P01", "40001"]);

// A listener run in a savepoint: if anything in it fails, its writes are
// undone and logged, and billing's own work in the transaction still
// commits. Billing being right matters more than one commission.
//
// Except a lost race (a deadlock with a webhook for the same buyer): that
// fails the whole event instead, so nothing of it is recorded, the webhook
// answers 500 and Stripe delivers it again once the other has committed.
// Skipped, its commission would be lost for good, as the event id would be
// recorded and Stripe would never send it again.
function isolate(logger: Pick<Logger, "error">) {
  return <T extends { eventId: string }>(
    step: string,
    work: Listener<T>,
    // The payment it's about, for the log: an invoice or payment intent.
    paymentOf: (event: T) => string,
  ): Listener<T> =>
    async (event, tx, context) => {
      const tasks: Array<() => void> = [];
      try {
        await tx.transaction((savepoint) =>
          work(event, savepoint, { afterCommit: (task) => tasks.push(task) }),
        );
      } catch (error) {
        const cause =
          error instanceof Error && error.cause instanceof Error
            ? error.cause
            : error;
        const errorCode =
          typeof cause === "object" && cause && "code" in cause
            ? String(cause.code)
            : undefined;
        const retried = errorCode !== undefined && lostRace.has(errorCode);
        logger.error(
          {
            step,
            eventId: event.eventId,
            invoiceId: paymentOf(event),
            errorName: error instanceof Error ? error.name : "Error",
            errorCode,
          },
          retried
            ? "Affiliate commission lost a race with another webhook; the billing event fails and Stripe will deliver it again"
            : "Affiliate commission was skipped; the billing event went ahead",
        );
        if (retried) throw error;
        return;
      }
      for (const task of tasks) context.afterCommit(task);
    };
}

// A commission's refunds and chargebacks as they now stand: a pending or
// approved one shrinks by the share of the payment taken back and is
// reversed when nothing is left; a paid one has already left the business,
// so it records them and stays paid for a person to settle.
async function applyTaken(
  tx: BillingTransaction,
  commission: typeof schema.affiliateCommissions.$inferSelect,
  next: Taken,
  at: Date,
  checkRefundRate: Options["checkRefundRate"],
) {
  if (
    next.refunded === commission.refunded &&
    next.disputed === commission.disputed
  )
    return;
  if (commission.status === "paid" || commission.status === "reversed") {
    await tx
      .update(schema.affiliateCommissions)
      .set(next)
      .where(eq(schema.affiliateCommissions.id, commission.id));
    await checkRefundRate?.(tx, commission.affiliateId);
    return;
  }
  const amount = remainingCommission(
    commission.earned,
    commission.amountPaid,
    taken(commission.amountPaid, next),
  );
  await tx
    .update(schema.affiliateCommissions)
    .set({
      ...next,
      amount,
      ...(amount === 0 ? { status: "reversed", reversedAt: at } : {}),
    })
    .where(eq(schema.affiliateCommissions.id, commission.id));
  await checkRefundRate?.(tx, commission.affiliateId);
}

// A commission under its group's caps (PRD 138): cut to the room left under
// them, which may be 0, keeping what it would have earned and which cap cut
// it. Worked out under the affiliate's lock, so a payment for them at the
// same moment waits and counts this one. The cap applies to the commission
// as earned; refunds then shrink what it was cut to, as for any other.
// With no cap on it (none set, or another currency) there is no room to
// work out, so no lock either.
async function underCaps(
  tx: BillingTransaction,
  input: {
    affiliateId: string;
    caps: CommissionCaps | null;
    currency: string;
    paidAt: Date;
    customer: Customer;
    uncapped: number;
  },
) {
  const caps = capsFor(input.caps, input.currency);
  if (!caps)
    return {
      earned: input.uncapped,
      columns: { uncapped: null, cap: null, capLimit: null },
    };
  await lockAffiliate(tx, input.affiliateId);
  const { earned, cap } = capCommission(
    input.uncapped,
    await capRooms(tx, { ...input, caps }),
  );
  return {
    earned,
    columns: {
      uncapped: cap?.uncapped ?? null,
      cap: cap?.kind ?? null,
      capLimit: cap?.limit ?? null,
    },
  };
}

// The billing listeners. They run inside the webhook's transaction, after
// the Stripe event id is recorded, so a redelivered event writes nothing.
// Each runs in a savepoint (isolate). They are registered after every other
// listener, so the affiliate's lock is the last a webhook takes.
export function commissionHooks({
  terms,
  analytics,
  logger,
  onEarned,
  checkRefundRate,
  attributeCoupon,
}: Options): BillingHooks {
  const isolated = isolate(logger);

  async function invoicePaid(
    event: InvoicePaid,
    tx: BillingTransaction,
    context: BillingHookContext,
  ) {
    // A code is credited even on an invoice with nothing to pay (a trial, or
    // a 100% discount), which may be the only one that carries it.
    if (attributeCoupon && event.promotionCodes?.length) {
      const check = await attributeCoupon(
        tx,
        event.organizationId,
        event.promotionCodes,
      );
      if (check) context.afterCommit(check);
    }
    if (event.amountPaid <= 0) return; // A trial or fully credited invoice.
    await lockInvoice(tx, event.invoiceId);
    const [referral] = await tx
      .select({
        affiliateId: schema.affiliateReferrals.affiliateId,
        firstPaidAt: schema.affiliateReferrals.firstPaidAt,
        referredUserId: schema.affiliateReferrals.referredUserId,
        affiliateUserId: schema.affiliates.userId,
        status: schema.affiliates.status,
        tag: schema.affiliateReferrals.tag,
        voidedAt: schema.affiliateReferrals.voidedAt,
      })
      .from(schema.affiliateReferrals)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateReferrals.affiliateId),
      )
      .where(eq(schema.affiliateReferrals.organizationId, event.organizationId))
      .for("update", { of: schema.affiliateReferrals })
      .limit(1);
    if (!referral) return;
    // A refund or chargeback Stripe delivered before this event.
    const [early] = await tx
      .delete(schema.affiliateEarlyRefunds)
      .where(eq(schema.affiliateEarlyRefunds.invoiceId, event.invoiceId))
      .returning();
    const firstPaidAt = referral.firstPaidAt ?? event.paidAt;
    if (!referral.firstPaidAt) {
      await tx
        .update(schema.affiliateReferrals)
        .set({ firstPaidAt })
        .where(
          eq(schema.affiliateReferrals.organizationId, event.organizationId),
        );
      const referredBy = referral.referredUserId ?? referral.affiliateUserId;
      if (referredBy)
        context.afterCommit(() =>
          analytics.capture("affiliate.referred_subscription", referredBy, {
            organizationId: event.organizationId,
            affiliateId: referral.affiliateId,
            ...(event.plan ? { plan: event.plan } : {}),
          }),
        );
    }
    // A store bundle that started this subscription (PRD 93, part D2) paid
    // its one-time part on this invoice: the store's own rules decide what
    // that earns (a course sold alone, through the course sale listeners),
    // so only the plan's share earns here.
    const base = Math.max(
      0,
      event.amountPaid - event.tax - (event.storeOneTime ?? 0),
    );
    // Every payment of a referred organisation counts as referred revenue,
    // whether or not it earns.
    await tx
      .insert(schema.affiliateReferredPayments)
      .values({
        invoiceId: event.invoiceId,
        affiliateId: referral.affiliateId,
        organizationId: event.organizationId,
        tag: referral.tag,
        currency: event.currency.toLowerCase(),
        amountPaid: event.amountPaid,
        base,
        paidAt: event.paidAt,
      })
      .onConflictDoNothing();
    // A suspended or closed affiliate earns nothing, nor does a referral an
    // admin reversed over a fraud flag.
    if (referral.status !== "approved" || referral.voidedAt) return;
    const rate = await rateAt(tx, referral.affiliateId, event.paidAt, terms);
    if (
      !withinCommissionMonths(firstPaidAt, event.paidAt, rate.commissionMonths)
    )
      return;
    const rateBasisPoints = commissionBasisPoints(rate);
    const uncapped = commissionFor(base, rateBasisPoints);
    if (uncapped <= 0) return;
    const { earned, columns } = await underCaps(tx, {
      affiliateId: referral.affiliateId,
      caps: rate.caps,
      currency: event.currency.toLowerCase(),
      paidAt: event.paidAt,
      customer: {
        personId: referral.referredUserId,
        organizationId: event.organizationId,
      },
      uncapped,
    });
    const refunds = {
      refunded: Math.min(early?.refunded ?? 0, event.amountPaid),
      disputed: early?.disputed ?? 0,
    };
    const amount = remainingCommission(
      earned,
      event.amountPaid,
      taken(event.amountPaid, refunds),
    );
    const [row] = await tx
      .insert(schema.affiliateCommissions)
      .values({
        id: randomUUID(),
        affiliateId: referral.affiliateId,
        organizationId: event.organizationId,
        invoiceId: event.invoiceId,
        stripeEventId: event.eventId,
        tag: referral.tag,
        currency: event.currency.toLowerCase(),
        amountPaid: event.amountPaid,
        tax: event.tax,
        base,
        rateBasisPoints,
        earned,
        amount,
        ...columns,
        ...refunds,
        // Nothing left: refunded before it was written, or a cap left no
        // room. It is kept, at 0, so the history adds up.
        status: amount === 0 ? "reversed" : "pending",
        reversedAt: amount === 0 ? (early?.refundedAt ?? event.paidAt) : null,
        earnedAt: event.paidAt,
        approvesAt: new Date(
          event.paidAt.getTime() + terms.refundWindowDays * day,
        ),
      })
      // One commission per invoice, whatever Stripe sends.
      .onConflictDoNothing({ target: schema.affiliateCommissions.invoiceId })
      .returning({ id: schema.affiliateCommissions.id });
    const affiliateUserId = referral.affiliateUserId;
    if (row && amount > 0 && affiliateUserId) {
      context.afterCommit(() =>
        analytics.capture("affiliate.commission_earned", affiliateUserId, {
          organizationId: event.organizationId,
          affiliateId: referral.affiliateId,
          currency: event.currency.toLowerCase(),
          amount,
        }),
      );
      if (onEarned)
        context.afterCommit(() =>
          onEarned(referral.affiliateId, amount, event.currency.toLowerCase()),
        );
    }
  }

  // A pending or approved commission shrinks by the share of the payment
  // taken back and is reversed when nothing is left. A paid one has already
  // left the business; it records the refund and stays paid for a person to
  // settle. A refund that arrives before the commission is kept until the
  // paid event writes it, unless the organisation is known and nobody
  // referred it.
  async function invoiceRefunded(
    event: InvoiceRefunded,
    tx: BillingTransaction,
  ) {
    await lockInvoice(tx, event.invoiceId);
    const [commission] = await tx
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, event.invoiceId))
      .for("update")
      .limit(1);
    if (!commission) {
      if (event.organizationId) {
        const [referral] = await tx
          .select({ id: schema.affiliateReferrals.organizationId })
          .from(schema.affiliateReferrals)
          .where(
            eq(schema.affiliateReferrals.organizationId, event.organizationId),
          )
          .limit(1);
        if (!referral) return;
      }
      const [previous] = await tx
        .select()
        .from(schema.affiliateEarlyRefunds)
        .where(eq(schema.affiliateEarlyRefunds.invoiceId, event.invoiceId))
        .limit(1);
      const next = afterRefund(
        previous ?? { refunded: 0, disputed: 0 },
        event,
        // The payment's amount, as the commission isn't there to say.
        event.amount,
      );
      await tx
        .insert(schema.affiliateEarlyRefunds)
        .values({
          invoiceId: event.invoiceId,
          ...next,
          refundedAt: event.refundedAt,
        })
        .onConflictDoUpdate({
          target: schema.affiliateEarlyRefunds.invoiceId,
          set: { ...next, refundedAt: event.refundedAt },
        });
      return;
    }
    // A chargeback in another currency than the invoice can't be compared,
    // so it counts as the whole payment.
    const foreign =
      event.reason === "chargeback" &&
      event.currency.toLowerCase() !== commission.currency.toLowerCase();
    const next = afterRefund(
      commission,
      foreign ? { ...event, amountRefunded: commission.amountPaid } : event,
      commission.amountPaid,
    );
    await applyTaken(tx, commission, next, event.refundedAt, checkRefundRate);
  }

  const invoiceOf = (event: { invoiceId: string }) => event.invoiceId;
  return {
    invoicePaid: [isolated("invoice_paid", invoicePaid, invoiceOf)],
    invoiceRefunded: [isolated("invoice_refunded", invoiceRefunded, invoiceOf)],
  };
}

/**
 * Commissions on courses sold alone in the store (PRD 99, part C1): billing
 * listeners on the store's payment events, run after the store's order
 * writer in the same webhook transaction (so the order they read is already
 * paid or refunded), each in a savepoint like the invoice listeners.
 *
 * The buyer's affiliate is the one they signed up through, earning within
 * its commission months of the sign-up; or else the one whose link the
 * checkout came through, which is this sale's own touch. Never the buyer
 * themselves, and the same fraud controls as a referral: an affiliate an
 * admin voided for this person (a reversed flag) earns nothing from them,
 * and each sale that earns, even one a cap cuts to nothing, is checked for
 * signs the buyer is the affiliate.
 * The order's payment intent stands in for the invoice: one commission per
 * order. Only its course lines earn, by their share of what was paid
 * (courseSaleOf); what comes back of them is taken back in the same way.
 * A payment plan (PRD 126) earns on each payment, as it's paid, keyed by
 * that payment's intent (planSaleOf), the first with the checkout.
 */
export function courseSaleHooks({
  terms,
  analytics,
  logger,
  onEarned,
  checkRefundRate,
  checkSale,
}: Options): BillingHooks {
  const isolated = isolate(logger);
  const orders = schema.storeOrders;
  type Candidate = {
    affiliateId: string;
    affiliateUserId: string | null;
    status: string;
    tag: string | null;
    since: Date;
  };

  /**
   * Whether an admin reversed a flag about this buyer and affiliate: on a
   * referral of theirs (which voids it), or on a course sale of theirs.
   */
  async function voided(
    tx: BillingTransaction,
    buyerId: string,
    affiliateId: string,
  ) {
    const referrals = schema.affiliateReferrals;
    const flags = schema.affiliateFlags;
    const [referral] = await tx
      .select({ id: referrals.organizationId })
      .from(referrals)
      .where(
        and(
          eq(referrals.referredUserId, buyerId),
          eq(referrals.affiliateId, affiliateId),
          isNotNull(referrals.voidedAt),
        ),
      )
      .limit(1);
    if (referral) return true;
    const [sale] = await tx
      .select({ id: flags.id })
      .from(flags)
      .innerJoin(orders, eq(orders.id, flags.storeOrderId))
      .where(
        and(
          eq(flags.affiliateId, affiliateId),
          eq(flags.status, "reversed"),
          eq(orders.userId, buyerId),
        ),
      )
      .limit(1);
    return Boolean(sale);
  }

  /**
   * The buyer's affiliate for an order, as described above, with its rate:
   * the first that can earn on it; or else the first, with no rate, whose
   * referred revenue it still is.
   */
  async function attribution(
    tx: BillingTransaction,
    order: typeof orders.$inferSelect,
    buyerId: string,
    paidAt: Date,
  ) {
    const candidates: Candidate[] = [];
    const [signup] = await tx
      .select({
        affiliateId: schema.affiliates.id,
        affiliateUserId: schema.affiliates.userId,
        status: schema.affiliates.status,
        tag: schema.affiliateSignups.tag,
        since: schema.affiliateSignups.createdAt,
      })
      .from(schema.affiliateSignups)
      .innerJoin(
        schema.affiliates,
        eq(schema.affiliates.id, schema.affiliateSignups.affiliateId),
      )
      .where(eq(schema.affiliateSignups.userId, buyerId))
      .limit(1);
    if (signup && signup.affiliateUserId !== buyerId) candidates.push(signup);
    const code = order.referral?.code;
    const [linked] = code
      ? await tx
          .select({
            affiliateId: schema.affiliates.id,
            affiliateUserId: schema.affiliates.userId,
            status: schema.affiliates.status,
          })
          .from(schema.affiliates)
          .where(
            and(
              eq(schema.affiliates.code, code),
              eq(schema.affiliates.status, "approved"),
            ),
          )
          .limit(1)
      : [];
    // The demo seed's affiliate (PRD 85) refers nobody.
    if (
      linked &&
      !isSampleData(linked.affiliateId) &&
      linked.affiliateUserId !== buyerId
    )
      candidates.push({
        ...linked,
        tag: order.referral?.tag ?? null,
        // The link's window opens with the order's first payment, so a
        // payment plan's later payments (PRD 126) earn only inside it.
        since: order.paidAt ?? paidAt,
      });
    for (const candidate of candidates) {
      if (candidate.status !== "approved") continue;
      const rate = await rateAt(tx, candidate.affiliateId, paidAt, terms);
      if (
        withinCommissionMonths(
          candidate.since,
          paidAt,
          rate.commissionMonths,
        ) &&
        !(await voided(tx, buyerId, candidate.affiliateId))
      )
        return { ...candidate, rate };
    }
    const [first] = candidates;
    return first ? { ...first, rate: null } : null;
  }

  async function paid(
    event: StoreSessionEvent,
    tx: BillingTransaction,
    context: BillingHookContext,
  ) {
    if (event.kind !== "completed" && event.kind !== "async_payment_succeeded")
      return;
    const [order] = await tx
      .select()
      .from(orders)
      .where(
        or(
          eq(orders.id, event.session.metadata?.storeOrderId ?? ""),
          eq(orders.stripeSessionId, event.session.id),
        ),
      )
      .limit(1);
    const invoiceId = order?.stripePaymentIntentId;
    if (!order?.userId || !invoiceId || !orderPaid(order.status as OrderStatus))
      return;
    // Shipping's tax is in the order's tax, as shipping is in its total.
    const sale = order.instalments
      ? await planSaleOf(tx, order.id, invoiceId)
      : await courseSaleOf(
          tx,
          order,
          event.session.shipping_cost?.amount_tax ?? 0,
        );
    await earn(tx, context, {
      order,
      invoiceId,
      sale,
      eventId: event.eventId,
      paidAt: order.paidAt ?? event.at,
    });
  }

  // One of a payment plan's later payments (PRD 126): its own commission.
  // The first is the checkout's (paid, above); its invoice comes here too,
  // and the commission's key makes it one.
  async function planPaid(
    event: StorePlanInvoice,
    tx: BillingTransaction,
    context: BillingHookContext,
  ) {
    const invoiceId = event.paymentIntentId;
    if (event.kind !== "paid" || !invoiceId) return;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, event.orderId))
      .limit(1);
    if (!order?.userId || !orderPaid(order.status as OrderStatus)) return;
    await earn(tx, context, {
      order,
      invoiceId,
      sale: await planSaleOf(tx, order.id, invoiceId),
      eventId: event.eventId,
      paidAt: event.at,
    });
  }

  async function earn(
    tx: BillingTransaction,
    context: BillingHookContext,
    input: {
      order: typeof orders.$inferSelect;
      invoiceId: string;
      sale: Awaited<ReturnType<typeof courseSaleOf>>;
      eventId: string;
      paidAt: Date;
    },
  ) {
    const { order, invoiceId, sale, paidAt } = input;
    const buyerId = order.userId;
    if (!buyerId || !sale || sale.amountPaid <= 0) return;
    await lockInvoice(tx, invoiceId);
    const referral = await attribution(tx, order, buyerId, paidAt);
    if (!referral) return;
    const currency = order.currency.toLowerCase();
    const base = Math.max(0, sale.amountPaid - sale.tax);
    // Referred revenue whether or not it earns, as for an invoice.
    await tx
      .insert(schema.affiliateReferredPayments)
      .values({
        invoiceId,
        affiliateId: referral.affiliateId,
        organizationId: null,
        tag: referral.tag,
        currency,
        amountPaid: sale.amountPaid,
        base,
        paidAt,
      })
      .onConflictDoNothing();
    if (!referral.rate) return;
    const rateBasisPoints = commissionBasisPoints(referral.rate);
    const uncapped = commissionFor(base, rateBasisPoints);
    if (uncapped <= 0) return;
    // The buyer is the customer, so their course purchases and their
    // organisations' invoices share one cap.
    const { earned, columns } = await underCaps(tx, {
      affiliateId: referral.affiliateId,
      caps: referral.rate.caps,
      currency,
      paidAt,
      customer: { personId: buyerId, organizationId: null },
      uncapped,
    });
    // What has come back already: the order writer applied it first.
    const refunds = { refunded: sale.refunded, disputed: sale.disputed };
    const amount = remainingCommission(
      earned,
      sale.amountPaid,
      taken(sale.amountPaid, refunds),
    );
    const [row] = await tx
      .insert(schema.affiliateCommissions)
      .values({
        id: randomUUID(),
        affiliateId: referral.affiliateId,
        organizationId: null,
        invoiceId,
        storeOrderId: order.id,
        stripeEventId: input.eventId,
        tag: referral.tag,
        currency,
        amountPaid: sale.amountPaid,
        tax: sale.tax,
        base,
        rateBasisPoints,
        earned,
        amount,
        ...columns,
        ...refunds,
        status: amount === 0 ? "reversed" : "pending",
        reversedAt: amount === 0 ? (order.refundedAt ?? paidAt) : null,
        earnedAt: paidAt,
        approvesAt: new Date(paidAt.getTime() + terms.refundWindowDays * day),
      })
      // One commission per order's payment, whatever Stripe sends.
      .onConflictDoNothing({ target: schema.affiliateCommissions.invoiceId })
      .returning({ id: schema.affiliateCommissions.id });
    const affiliateUserId = referral.affiliateUserId;
    if (row && amount > 0 && affiliateUserId) {
      context.afterCommit(() =>
        analytics.capture("affiliate.commission_earned", affiliateUserId, {
          affiliateId: referral.affiliateId,
          currency,
          amount,
        }),
      );
      if (onEarned)
        context.afterCommit(() =>
          onEarned(referral.affiliateId, amount, currency),
        );
    }
    // Checked whatever it earned: a sale capped to nothing still says who
    // bought, and a self-referral is worth flagging either way.
    if (row && checkSale)
      context.afterCommit(() =>
        checkSale(referral.affiliateId, order.id, buyerId),
      );
  }

  // A refund or chargeback on a course sale's payment: its commission
  // takes back what the order now has back of its courses (courseSaleOf).
  // One before the commission needs nothing kept: the paid listener reads
  // the order, which already counts it.
  async function refunded(event: StoreChargeRefunded, tx: BillingTransaction) {
    await lockInvoice(tx, event.paymentIntentId);
    const [commission] = await tx
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, event.paymentIntentId))
      .for("update")
      .limit(1);
    if (!commission?.storeOrderId) return;
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, commission.storeOrderId))
      .limit(1);
    const sale = !order
      ? null
      : order.instalments
        ? await planSaleOf(tx, order.id, event.paymentIntentId)
        : await courseSaleOf(tx, order);
    if (!sale) return;
    // What has come back only grows, though a chargeback can move some of
    // it from refunded to disputed.
    const next = { refunded: sale.refunded, disputed: sale.disputed };
    if (
      next.refunded + next.disputed <
      commission.refunded + commission.disputed
    )
      return;
    await applyTaken(tx, commission, next, event.refundedAt, checkRefundRate);
  }

  return {
    storeSession: [
      isolated("store_session", paid, (event) => event.session.id),
    ],
    storePlanInvoice: [
      isolated("store_plan_invoice", planPaid, (event) => event.invoiceId),
    ],
    storeRefunded: [
      isolated("store_refunded", refunded, (event) => event.paymentIntentId),
    ],
  };
}

// Approves pending commissions whose refund window has passed. Reads run it
// first, and the server runs it every hour, so the stored status is current
// for anything that reads the table directly. A commission counts as
// approved when its window ended, not when this ran, so it lands in the same
// month's statement however late the run.
export async function approveDueCommissions(db: Database, now: Date) {
  const rows = await db
    .update(schema.affiliateCommissions)
    .set({
      status: "approved",
      approvedAt: sql`${schema.affiliateCommissions.approvesAt}`,
    })
    .where(
      and(
        eq(schema.affiliateCommissions.status, "pending"),
        lte(schema.affiliateCommissions.approvesAt, now),
      ),
    )
    .returning({ id: schema.affiliateCommissions.id });
  return rows.length;
}
