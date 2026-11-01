import { randomUUID } from "node:crypto";
import {
  type AffiliateTerms,
  commissionBasisPoints,
  commissionFor,
} from "@repo/contracts";
import { and, type Database, eq, lte, schema, sql } from "@repo/db";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
  InvoiceRefunded,
} from "../billing/hooks.js";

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
};

// The billing listeners. They run inside the webhook's transaction, after
// the Stripe event id is recorded, so a redelivered event writes nothing.
export function commissionHooks({ terms, analytics }: Options): BillingHooks {
  async function invoicePaid(
    event: InvoicePaid,
    tx: BillingTransaction,
    context: BillingHookContext,
  ) {
    if (event.amountPaid <= 0) return; // A trial or fully credited invoice.
    const [referral] = await tx
      .select({
        affiliateId: schema.affiliateReferrals.affiliateId,
        firstPaidAt: schema.affiliateReferrals.firstPaidAt,
        referredUserId: schema.affiliateReferrals.referredUserId,
        affiliateUserId: schema.affiliates.userId,
        status: schema.affiliates.status,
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
    const firstPaidAt = referral.firstPaidAt ?? event.paidAt;
    if (!referral.firstPaidAt) {
      await tx
        .update(schema.affiliateReferrals)
        .set({ firstPaidAt })
        .where(
          eq(schema.affiliateReferrals.organizationId, event.organizationId),
        );
      context.afterCommit(() =>
        analytics.capture(
          "affiliate.referred_subscription",
          referral.referredUserId ?? referral.affiliateUserId,
          {
            organizationId: event.organizationId,
            affiliateId: referral.affiliateId,
            ...(event.plan ? { plan: event.plan } : {}),
          },
        ),
      );
    }
    // A suspended affiliate earns nothing until reinstated.
    if (referral.status !== "approved") return;
    if (
      !withinCommissionMonths(firstPaidAt, event.paidAt, terms.commissionMonths)
    )
      return;
    const base = Math.max(0, event.amountPaid - event.tax);
    const rateBasisPoints = commissionBasisPoints(terms);
    const earned = commissionFor(base, rateBasisPoints);
    if (earned <= 0) return;
    const [row] = await tx
      .insert(schema.affiliateCommissions)
      .values({
        id: randomUUID(),
        affiliateId: referral.affiliateId,
        organizationId: event.organizationId,
        invoiceId: event.invoiceId,
        stripeEventId: event.eventId,
        currency: event.currency.toLowerCase(),
        amountPaid: event.amountPaid,
        tax: event.tax,
        base,
        rateBasisPoints,
        earned,
        amount: earned,
        status: "pending",
        earnedAt: event.paidAt,
        approvesAt: new Date(
          event.paidAt.getTime() + terms.refundWindowDays * day,
        ),
      })
      // One commission per invoice, whatever Stripe sends.
      .onConflictDoNothing({ target: schema.affiliateCommissions.invoiceId })
      .returning({ id: schema.affiliateCommissions.id });
    if (row)
      context.afterCommit(() =>
        analytics.capture(
          "affiliate.commission_earned",
          referral.affiliateUserId,
          {
            organizationId: event.organizationId,
            affiliateId: referral.affiliateId,
            currency: event.currency.toLowerCase(),
            amount: earned,
          },
        ),
      );
  }

  // Stripe reports the refunded total so far, so the largest value seen
  // wins and a redelivered or late event changes nothing. A pending or
  // approved commission shrinks by the refunded share and is reversed when
  // nothing is left. A paid one has already left the business; it records
  // the refund and stays paid for a person to settle.
  async function invoiceRefunded(
    event: InvoiceRefunded,
    tx: BillingTransaction,
  ) {
    const [commission] = await tx
      .select()
      .from(schema.affiliateCommissions)
      .where(eq(schema.affiliateCommissions.invoiceId, event.invoiceId))
      .for("update")
      .limit(1);
    if (!commission) return;
    const refunded = Math.min(
      commission.amountPaid,
      Math.max(
        commission.refunded,
        event.fullyRefunded ? commission.amountPaid : event.amountRefunded,
      ),
    );
    if (refunded === commission.refunded) return;
    if (commission.status === "paid" || commission.status === "reversed") {
      await tx
        .update(schema.affiliateCommissions)
        .set({ refunded })
        .where(eq(schema.affiliateCommissions.id, commission.id));
      return;
    }
    const amount = remainingCommission(
      commission.earned,
      commission.amountPaid,
      refunded,
    );
    await tx
      .update(schema.affiliateCommissions)
      .set({
        refunded,
        amount,
        ...(amount === 0
          ? { status: "reversed", reversedAt: event.refundedAt }
          : {}),
      })
      .where(eq(schema.affiliateCommissions.id, commission.id));
  }

  return { invoicePaid: [invoicePaid], invoiceRefunded: [invoiceRefunded] };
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
