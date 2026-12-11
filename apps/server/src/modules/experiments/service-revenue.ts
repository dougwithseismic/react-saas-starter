import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notInArray,
  schema,
  sql,
} from "@repo/db";
import type {
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
  InvoiceRefunded,
} from "../billing/hooks.js";
import { afterRefund, netAfterRefunds, nothingTaken } from "./refunds.js";
import {
  assignments,
  belongingTo,
  type Executor,
  type ExperimentsRuntime,
  experiments,
  type OrderRevenue,
  payments,
} from "./service-shared.js";

// A new customer's first payment, booked on one assignment per running
// revenue test (PRD 53): the earliest of its members' assignments made
// before the organisation first subscribed, so a long-standing customer
// who sees a test and then renews adds nothing, and a team or a visitor on
// two devices is counted once. An organisation with no subscription
// stored yet (Stripe sends events in any order) is new.
// When an organisation first subscribed, as stored; null for one Stripe
// hasn't told us about yet, which counts as new.
const subscribedAtOf = (organizationId: string) =>
  sql`(select min(${schema.subscriptions.createdAt}) from ${schema.subscriptions} where ${schema.subscriptions.organizationId} = ${organizationId})`;

// The assignments a first payment could still book: in a running revenue
// test and made before the organisation first subscribed.
const bookable = (organizationId: string) => {
  const subscribedAt = subscribedAtOf(organizationId);
  return and(
    eq(experiments.status, "running"),
    eq(experiments.reward, "revenue"),
    sql`(${subscribedAt} is null or ${assignments.assignedAt} <= ${subscribedAt})`,
  );
};

// A refund held for a payment that turned out to book nothing.
async function dropHeld(executor: Executor, invoiceId: string) {
  await executor
    .delete(payments)
    .where(and(eq(payments.invoiceId, invoiceId), isNull(payments.paidAt)));
}

// The paid and refunded events for one invoice can arrive together. A
// lock per invoice, held to the end of the webhook's transaction, makes
// the second wait for the first, so neither misses the other.
async function lockPayment(executor: Executor, invoiceId: string) {
  await executor.execute(
    sql`select pg_advisory_xact_lock(62, hashtext(${invoiceId}))`,
  );
}

export function createExperimentRevenue(
  runtime: ExperimentsRuntime,
  deps: {
    convertUsers: (
      executor: Executor,
      userIds: string[],
      goal: "signup" | "subscribe",
    ) => Promise<number>;
  },
) {
  const { logger } = runtime;
  const { convertUsers } = deps;

  async function creditRevenue(
    executor: Executor,
    event: Pick<
      InvoicePaid,
      "organizationId" | "currency" | "invoiceId" | "amountPaid" | "paidAt"
    >,
    userIds: string[],
    net: number,
  ) {
    await lockPayment(executor, event.invoiceId);
    // A refund or chargeback Stripe delivered before this payment.
    const [early] = await executor
      .select()
      .from(payments)
      .where(eq(payments.invoiceId, event.invoiceId))
      .limit(1);
    const credited = executor
      .select({ id: assignments.experimentId })
      .from(assignments)
      .where(
        and(
          inArray(assignments.userId, userIds),
          isNotNull(assignments.revenue),
        ),
      );
    const firsts = await executor
      .selectDistinctOn([assignments.experimentId], { id: assignments.id })
      .from(assignments)
      .innerJoin(experiments, eq(experiments.id, assignments.experimentId))
      .where(
        and(
          inArray(assignments.userId, userIds),
          bookable(event.organizationId),
          notInArray(assignments.experimentId, credited),
        ),
      )
      .orderBy(
        assignments.experimentId,
        // One the test counts before a short link's pin (PRD 149), so a
        // pinned device doesn't take revenue the test would have booked.
        asc(assignments.pinned),
        asc(assignments.assignedAt),
        asc(assignments.id),
      );
    if (!firsts.length) return dropHeld(executor, event.invoiceId);
    const currency = event.currency.toLowerCase();
    // A held chargeback in another currency than the invoice counts as the
    // whole payment, as it would have once booked.
    const foreign = early?.currency != null && early.currency !== currency;
    const taken = early
      ? {
          refunded: Math.min(early.refunded, event.amountPaid),
          disputed:
            foreign && early.disputed > 0 ? event.amountPaid : early.disputed,
        }
      : nothingTaken;
    const booked = await executor
      .update(assignments)
      .set({
        revenue: netAfterRefunds(net, event.amountPaid, taken),
        currency,
        revenueInvoiceId: event.invoiceId,
      })
      .where(
        and(
          inArray(
            assignments.id,
            firsts.map((row) => row.id),
          ),
          isNull(assignments.revenue),
        ),
      )
      .returning({ id: assignments.id });
    if (!booked.length) return dropHeld(executor, event.invoiceId);
    const paid = {
      amountPaid: event.amountPaid,
      net,
      currency,
      ...taken,
      paidAt: event.paidAt,
    };
    await executor
      .insert(payments)
      .values({ invoiceId: event.invoiceId, ...paid })
      .onConflictDoUpdate({ target: payments.invoiceId, set: paid });
  }

  // A refund or lost chargeback takes the same share of the net amount back
  // out of every assignment its payment was booked on (PRD 62), floored at
  // zero, in tests running or finished. One heard before its payment is
  // held until the paid event books it (or drops it, if it books nothing),
  // unless the organisation is known and none of its members has an
  // assignment a first payment could still book: then no test will count
  // the payment, and the refund changes nothing.
  async function refundRevenue(executor: Executor, event: InvoiceRefunded) {
    await lockPayment(executor, event.invoiceId);
    const [payment] = await executor
      .select()
      .from(payments)
      .where(eq(payments.invoiceId, event.invoiceId))
      .for("update")
      .limit(1);
    if (!payment) {
      if (event.organizationId) {
        const [open] = await executor
          .select({ id: assignments.id })
          .from(assignments)
          .innerJoin(
            schema.member,
            eq(schema.member.userId, assignments.userId),
          )
          .innerJoin(experiments, eq(experiments.id, assignments.experimentId))
          .where(
            and(
              eq(schema.member.organizationId, event.organizationId),
              bookable(event.organizationId),
              isNull(assignments.revenue),
            ),
          )
          .limit(1);
        if (!open) return;
      }
      await executor
        .insert(payments)
        .values({
          invoiceId: event.invoiceId,
          ...afterRefund(nothingTaken, event, event.amount),
          currency: event.currency.toLowerCase(),
          refundedAt: event.refundedAt,
        })
        .onConflictDoNothing();
      return;
    }
    const base = payment.paidAt ? payment.amountPaid : event.amount;
    // A chargeback in another currency than the payment can't be compared,
    // so it counts as the whole payment.
    const foreign =
      event.reason === "chargeback" &&
      payment.currency !== null &&
      event.currency.toLowerCase() !== payment.currency;
    const next = afterRefund(
      payment,
      foreign ? { ...event, amountRefunded: base } : event,
      base,
    );
    if (
      next.refunded === payment.refunded &&
      next.disputed === payment.disputed
    )
      return;
    await executor
      .update(payments)
      .set({ ...next, refundedAt: event.refundedAt })
      .where(eq(payments.invoiceId, event.invoiceId));
    if (!payment.paidAt) return;
    await executor
      .update(assignments)
      .set({
        revenue: netAfterRefunds(payment.net, payment.amountPaid, next),
      })
      .where(eq(assignments.revenueInvoiceId, event.invoiceId));
  }

  // A paid store order (PRD 93) books its total net of tax on the buyer's
  // earliest assignment, made before it was paid, in each running revenue
  // test where the buyer hasn't booked revenue yet: like a subscription's
  // first payment, a buyer counts once per test. The buyer is the visitor
  // who checked out and their account. Kept in the payments as
  // `order:<id>`, so a refund comes back out the same way. Runs in a
  // savepoint and never throws: experiments must not fail a Stripe webhook.
  async function creditOrder(tx: BillingTransaction, order: OrderRevenue) {
    const key = `order:${order.orderId}`;
    const net = Math.max(0, order.amountPaid - order.tax);
    try {
      await tx.transaction(async (executor) => {
        await lockPayment(executor, key);
        const who = belongingTo(order.visitorId, order.userId);
        if (!who || net <= 0) return dropHeld(executor, key);
        const [early] = await executor
          .select()
          .from(payments)
          .where(eq(payments.invoiceId, key))
          .limit(1);
        // One the test counts before a short link's pin (PRD 149), as
        // creditRevenue does, so a pinned device doesn't take the order.
        const found = await executor.execute(sql`
          select a.id, a.experiment_id, a.assigned_at, a.revenue
          from experiment_assignments a
          join experiments e on e.id = a.experiment_id
          where e.status = 'running' and e.reward = 'revenue' and (${who})
          order by a.experiment_id, a.pinned, a.assigned_at, a.id`);
        const rows = found.rows as {
          id: string;
          experiment_id: string;
          assigned_at: Date | string;
          revenue: number | string | null;
        }[];
        const booked = new Set(
          rows
            .filter((row) => row.revenue !== null)
            .map((row) => row.experiment_id),
        );
        const firsts = new Map<string, string>();
        for (const row of rows)
          if (
            !booked.has(row.experiment_id) &&
            !firsts.has(row.experiment_id) &&
            new Date(row.assigned_at) <= order.paidAt
          )
            firsts.set(row.experiment_id, row.id);
        if (!firsts.size) return dropHeld(executor, key);
        const currency = order.currency.toLowerCase();
        const taken = early
          ? {
              refunded: Math.min(early.refunded, order.amountPaid),
              disputed: Math.min(early.disputed, order.amountPaid),
            }
          : nothingTaken;
        const updated = await executor
          .update(assignments)
          .set({
            revenue: netAfterRefunds(net, order.amountPaid, taken),
            currency,
            revenueInvoiceId: key,
          })
          .where(
            and(
              inArray(assignments.id, [...firsts.values()]),
              isNull(assignments.revenue),
            ),
          )
          .returning({ id: assignments.id });
        if (!updated.length) return dropHeld(executor, key);
        const paid = {
          amountPaid: order.amountPaid,
          net,
          currency,
          ...taken,
          paidAt: order.paidAt,
        };
        await executor
          .insert(payments)
          .values({ invoiceId: key, ...paid })
          .onConflictDoUpdate({ target: payments.invoiceId, set: paid });
      });
    } catch (error) {
      logger.warn(
        {
          orderId: order.orderId,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Booking an order's revenue on tests failed; the order was recorded",
      );
    }
  }

  // A store order's refund or lost chargeback, as for an invoice's.
  async function refundOrder(
    tx: BillingTransaction,
    orderId: string,
    event: Omit<InvoiceRefunded, "invoiceId" | "organizationId" | "chargeId">,
  ) {
    try {
      await tx.transaction((savepoint) =>
        refundRevenue(savepoint, {
          ...event,
          invoiceId: `order:${orderId}`,
          organizationId: null,
          chargeId: "",
        }),
      );
    } catch (error) {
      logger.warn(
        { orderId, errorName: error instanceof Error ? error.name : "Error" },
        "Taking an order's refund out of test revenue failed; the refund was recorded",
      );
    }
  }

  const hooks: BillingHooks = {
    invoicePaid: [
      // An organisation's first payment credits its members' assignments,
      // once each. A trial's first invoice is for nothing, so any paid
      // invoice counts, whatever its billing reason. It runs in a savepoint
      // and never throws: experiments must not fail a Stripe webhook.
      // Revenue bandits (PRD 53) also book the payment net of tax, once per
      // organisation and test (see creditRevenue).
      async (event, tx) => {
        if (event.amountPaid <= 0) return;
        try {
          await tx.transaction(async (savepoint) => {
            const members = await savepoint
              .select({ userId: schema.member.userId })
              .from(schema.member)
              .where(eq(schema.member.organizationId, event.organizationId));
            const userIds = members.map((row) => row.userId);
            await convertUsers(savepoint, userIds, "subscribe");
            const net = Math.max(0, event.amountPaid - event.tax);
            if (userIds.length && net > 0)
              await creditRevenue(savepoint, event, userIds, net);
            else await dropHeld(savepoint, event.invoiceId);
          });
        } catch (error) {
          logger.warn(
            {
              eventId: event.eventId,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Counting the subscribe goal failed; the payment was recorded",
          );
        }
      },
    ],
    invoiceRefunded: [
      // Refunds and lost chargebacks come back out of revenue tests (PRD
      // 62). In a savepoint and never throws, like the paid listener.
      async (event, tx) => {
        try {
          await tx.transaction((savepoint) => refundRevenue(savepoint, event));
        } catch (error) {
          logger.warn(
            {
              eventId: event.eventId,
              invoiceId: event.invoiceId,
              errorName: error instanceof Error ? error.name : "Error",
            },
            "Taking a refund out of test revenue failed; the refund was recorded",
          );
        }
      },
    ],
  };

  return {
    hooks,
    creditOrder,
    refundOrder,
  };
}
