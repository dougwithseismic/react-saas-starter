import { randomUUID } from "node:crypto";
import {
  isEntitled,
  isSampleData,
  type MeterId,
  type MeterUsage,
  meterAllowance,
  meterCount,
  meterIdSchema,
  meterIds,
  meters,
  monthBounds,
  monthOf,
  overageCost,
  type PlanId,
  planCurrency,
  plans,
  planTermEnd,
  type UsageLevel,
  usageAlertTitle,
  usageCrossed,
  usageLevel,
  usageLimitCode,
  usageLimitMessage,
  usageWarningShare,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { SendEmail } from "../auth/email.js";
import { describeError } from "../hooks/run.js";
import {
  organizationOwners,
  organizationSubscriptions,
  type SubscriptionRow,
} from "./queries.js";
import type { BillingGateway } from "./stripe.js";

export type Usage = ReturnType<typeof createUsage>;
export type RecordedUsage = {
  // false when the idempotency key was seen before: nothing more counted.
  counted: boolean;
  used: number;
  included: number | null;
};
type Period = { start: Date; end: Date };

const day = 24 * 60 * 60 * 1000;
// Stripe takes meter events up to 35 days old; older ones stay local.
const stripeAcceptsFor = 35 * day;
// How long a claimed event is held before another reporter may try it.
const claimFor = 5 * 60 * 1000;
// The wait after a failed report: a minute, doubling, at most six hours.
const firstRetry = 60 * 1000;
const longestRetry = 6 * 60 * 60 * 1000;
const batch = 100;
// Settled events are kept this long, then pruned; a key reused after that
// counts again.
const keepFor = 90 * day;
const pruneBatch = 5_000;
// One sweep stops claiming after this long and leaves the rest for the next.
const sweepBudget = 45 * 1000;
const idempotencyKeyLength = 200;

export const retryAfter = (attempts: number) =>
  Math.min(firstRetry * 2 ** Math.max(0, attempts - 1), longestRetry);

const calendarMonth = (now: Date): Period => monthBounds(monthOf(now));

/**
 * The billing period usage counts in: the live subscription's current
 * period as the webhook last wrote it, carried forward a period at a time
 * when the renewal's webhook hasn't arrived yet. A yearly price's term
 * (PRD 125) counts a month at a time, from its start: allowances are
 * monthly whichever price is paid. With no live subscription (free,
 * ended, or a prepaid term alone), the calendar month in UTC.
 */
export function usagePeriod(current: SubscriptionRow | null, now: Date) {
  const start = current?.currentPeriodStart;
  const end = current?.currentPeriodEnd;
  if (!current || !isEntitled(current.status) || !start || !end)
    return calendarMonth(now);
  const length = end.getTime() - start.getTime();
  if (length <= 0) return calendarMonth(now);
  const behind =
    now < end ? 0 : Math.floor((now.getTime() - end.getTime()) / length) + 1;
  const term = {
    start: new Date(start.getTime() + behind * length),
    end: new Date(end.getTime() + behind * length),
  };
  // Longer than a month: a year, or several months.
  const longer =
    current.priceInterval === "year" ||
    (current.priceInterval === "month" &&
      (current.priceIntervalCount ?? 1) > 1);
  return longer ? monthOfTerm(term, now) : term;
}

// The month of a longer term that `now` is in, counted from the term's
// start: the same day each month, or the month's last day when it's
// shorter. The last runs to the term's end.
function monthOfTerm(term: Period, now: Date): Period {
  let start = term.start;
  for (let months = 1; ; months += 1) {
    const end = planTermEnd(term.start, months);
    if (end >= term.end) return { start, end: term.end };
    if (now < end) return { start, end };
    start = end;
  }
}

/**
 * Usage-based billing (PRD 70). `record` counts what an organisation uses
 * of a meter, once per idempotency key, against its plan's allowance for
 * the billing period, and refuses a hard-capped meter past it with 402.
 * Each recording waits in `usage_events` (an outbox) until `report`, on a
 * timer off the request path, sends it to Stripe as a meter event, retried
 * until Stripe takes it. Nothing here writes subscription state: the
 * webhook stays its only writer, and Stripe bills the usage on the plan's
 * metered price.
 */
export function createUsage(
  db: Database,
  options: {
    // false without Stripe keys: no plan can be bought, so no meter is
    // capped, and nothing is reported.
    enabled: boolean;
    gateway: BillingGateway | null;
    logger?: Pick<Logger, "warn">;
    sendEmail?: SendEmail | null;
    // Where the warning emails link: the organisation's Billing tab.
    billingUrl: (organizationId: string) => string;
    now?: () => Date;
  },
) {
  const { enabled, gateway } = options;
  const logger = options.logger ?? { warn() {} };
  const now = options.now ?? (() => new Date());
  const events = schema.usageEvents;
  const periods = schema.usagePeriods;
  const alerts = schema.usageAlerts;

  async function record(
    organizationId: string,
    meter: MeterId,
    quantity: number,
    idempotencyKey: string,
  ): Promise<RecordedUsage> {
    if (!Number.isSafeInteger(quantity) || quantity < 1)
      throw new Error("Usage is counted in whole units, at least one");
    if (!idempotencyKey || idempotencyKey.length > idempotencyKeyLength)
      throw new Error(
        `An idempotency key is 1 to ${idempotencyKeyLength} characters`,
      );
    meterIdSchema.parse(meter);
    const at = now();
    const { current, plan } = await organizationSubscriptions(
      db,
      organizationId,
    );
    const { included, overage } = meterAllowance(plan, meter);
    const period = usagePeriod(current, at);
    const capped = enabled && included !== null && overage === null;
    const key = and(
      eq(periods.organizationId, organizationId),
      eq(periods.meter, meter),
      eq(periods.periodStart, period.start),
    );
    return db.transaction(async (tx) => {
      await tx
        .insert(periods)
        .values({
          organizationId,
          meter,
          periodStart: period.start,
          periodEnd: period.end,
        })
        .onConflictDoNothing();
      const [event] = await tx
        .insert(events)
        .values({
          id: randomUUID(),
          organizationId,
          meter,
          quantity,
          idempotencyKey,
          occurredAt: at,
          nextAttemptAt: at,
          // Nowhere to report it: settled at once.
          ...(enabled && gateway?.reportUsage ? {} : { state: "local" }),
        })
        .onConflictDoNothing()
        .returning({ id: events.id });
      if (!event) {
        const [row] = await tx
          .select({ used: periods.used })
          .from(periods)
          .where(key);
        return { counted: false, used: row?.used ?? 0, included };
      }
      // The row's lock lines up concurrent recordings, and the cap is
      // checked against the total each one sees.
      const [row] = await tx
        .update(periods)
        .set({ used: sql`${periods.used} + ${quantity}`, updatedAt: at })
        .where(
          capped
            ? and(key, sql`${periods.used} + ${quantity} <= ${included}`)
            : key,
        )
        .returning({ used: periods.used });
      // Rolling back takes the event with it, so a retry can try again.
      if (!row)
        throw new HTTPException(402, {
          message: usageLimitMessage(plan, meter),
          cause: { code: usageLimitCode },
        });
      // Warnings only while billing is on: off, nothing is billed or refused.
      const crossed =
        enabled && usageCrossed(row.used - quantity, row.used, included);
      if (crossed)
        await tx
          .insert(alerts)
          .values({
            organizationId,
            meter,
            periodStart: period.start,
            level: crossed,
          })
          .onConflictDoNothing();
      return { counted: true, used: row.used, included };
    });
  }

  async function summary(
    organizationId: string,
    plan: PlanId,
    current: SubscriptionRow | null,
  ): Promise<MeterUsage[]> {
    const at = now();
    const period = usagePeriod(current, at);
    const rows = await db
      .select({ meter: periods.meter, used: periods.used })
      .from(periods)
      .where(
        and(
          eq(periods.organizationId, organizationId),
          eq(periods.periodStart, period.start),
        ),
      );
    const usedOf = new Map(rows.map((row) => [row.meter, row.used]));
    const span = period.end.getTime() - period.start.getTime();
    const elapsed = at.getTime() - period.start.getTime();
    return meterIds.flatMap((id) => {
      const allowance = meterAllowance(plan, id);
      const { included } = allowance;
      const used = usedOf.get(id) ?? 0;
      // A plan without the meter, and nothing used: nothing to show.
      if (included === 0 && !allowance.overage && used === 0) return [];
      // Only a pay-as-you-go plan has overage; a capped one past its
      // allowance (after a downgrade, say) owes nothing for it.
      const over = (units: number) =>
        included === null || !allowance.overage
          ? 0
          : Math.max(0, units - included);
      const projectedUsed =
        elapsed >= day ? Math.round((used * span) / elapsed) : null;
      const meter = meters[id];
      return [
        {
          meter: id,
          name: meter.name,
          unit: meter.unit,
          units: meter.units,
          used,
          included,
          // Billing off refuses nothing, so nothing is capped or warned.
          capped: enabled && included !== null && !allowance.overage,
          level: enabled ? usageLevel(used, included) : "ok",
          overage: over(used),
          overageCost: overageCost(over(used), allowance),
          price: allowance.overage,
          projected:
            projectedUsed === null
              ? null
              : {
                  used: projectedUsed,
                  overageCost: overageCost(over(projectedUsed), allowance),
                },
          currency: planCurrency,
          periodStart: period.start.toISOString(),
          periodEnd: period.end.toISOString(),
        },
      ];
    });
  }

  // Claims due events for this reporter: held for a few minutes, so another
  // instance skips them, and tried again after that if this one stops.
  async function claim(limit: number) {
    const at = now();
    const due = db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.state, "pending"), lte(events.nextAttemptAt, at)))
      .orderBy(asc(events.nextAttemptAt))
      .limit(limit)
      .for("update", { skipLocked: true });
    const claimed = await db
      .update(events)
      .set({
        nextAttemptAt: new Date(at.getTime() + claimFor),
        attempts: sql`${events.attempts} + 1`,
      })
      .where(inArray(events.id, due))
      .returning();
    // Oldest first, as they happened.
    return claimed.sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
    );
  }

  // The Stripe customer each organisation's usage is billed to: its latest
  // subscription's, which carries the metered price, else the one its
  // checkout made.
  async function customers(organizationIds: string[]) {
    const found = new Map<string, string>();
    if (organizationIds.length === 0) return found;
    const subscriptions = schema.subscriptions;
    const [subscribed, made] = await Promise.all([
      db
        .selectDistinctOn([subscriptions.organizationId], {
          organizationId: subscriptions.organizationId,
          customer: subscriptions.stripeCustomerId,
        })
        .from(subscriptions)
        .where(inArray(subscriptions.organizationId, organizationIds))
        .orderBy(subscriptions.organizationId, desc(subscriptions.createdAt)),
      db
        .select({
          organizationId: schema.billingCustomers.organizationId,
          customer: schema.billingCustomers.stripeCustomerId,
        })
        .from(schema.billingCustomers)
        .where(
          inArray(schema.billingCustomers.organizationId, organizationIds),
        ),
    ]);
    for (const row of [...made, ...subscribed])
      found.set(row.organizationId, row.customer);
    return found;
  }

  const settle = (id: string, values: Partial<typeof events.$inferInsert>) =>
    db.update(events).set(values).where(eq(events.id, id));

  // Sends one claimed batch to Stripe, one meter event each. A Stripe
  // failure is recorded and retried; a database failure throws, and the
  // claims run out for the next sweep.
  async function reportBatch(
    claimed: (typeof events.$inferSelect)[],
  ): Promise<number> {
    const send = enabled ? gateway?.reportUsage?.bind(gateway) : undefined;
    const customerOf = await customers([
      ...new Set(claimed.map((event) => event.organizationId)),
    ]);
    let reported = 0;
    for (const event of claimed) {
      const meter = meterIdSchema.safeParse(event.meter).data;
      const customer = customerOf.get(event.organizationId);
      const at = now();
      // Nothing to report it to: billing is off, the organisation has never
      // checked out, or it's the demo's sample organisation.
      if (!send || !customer || isSampleData(customer) || !meter) {
        await settle(event.id, {
          state: "local",
          lastError: meter ? null : `No meter named ${event.meter}`,
        });
        continue;
      }
      if (at.getTime() - event.occurredAt.getTime() > stripeAcceptsFor) {
        await settle(event.id, {
          state: "failed",
          lastError: "Older than Stripe accepts meter events",
        });
        continue;
      }
      try {
        await send({
          eventName: meters[meter].eventName,
          customerId: customer,
          value: event.quantity,
          identifier: event.id,
          timestamp: event.occurredAt,
        });
        await settle(event.id, {
          state: "reported",
          reportedAt: at,
          lastError: null,
        });
        reported += 1;
      } catch (error) {
        await settle(event.id, {
          nextAttemptAt: new Date(at.getTime() + retryAfter(event.attempts)),
          lastError: describeError(error),
        });
        logger.warn(
          {
            usageEventId: event.id,
            attempts: event.attempts,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Stripe didn't take a usage meter event; it's tried again later",
        );
      }
    }
    return reported;
  }

  function warningEmail(
    organizationName: string,
    plan: PlanId,
    meter: MeterId,
    level: Exclude<UsageLevel, "ok">,
  ) {
    const allowance = meterAllowance(plan, meter);
    const what = meterCount(allowance.included ?? 0, meter);
    const subject = usageAlertTitle(organizationName, meter, level);
    if (level === "warning")
      return {
        subject,
        body: `${organizationName} has used ${usageWarningShare * 100}% of the ${what} ${plans[plan].name} includes this billing period.\n${
          allowance.overage
            ? "Past that, each one is billed at the plan's usage price."
            : "Past that, they're refused until the next period starts."
        }`,
      };
    return {
      subject,
      body: allowance.overage
        ? `${organizationName} has used the ${what} ${plans[plan].name} includes this billing period. From now on, each one is billed at the plan's usage price.`
        : usageLimitMessage(plan, meter),
    };
  }

  // Emails each organisation's owners about the warnings recorded since
  // the last sweep, once each: a warning is stamped before it's sent. One
  // older than a day, from before email was set up, is stamped unsent.
  async function notify() {
    const at = now();
    const due = await db
      .update(alerts)
      .set({ notifiedAt: at })
      .where(isNull(alerts.notifiedAt))
      .returning();
    const send = options.sendEmail;
    let sent = 0;
    for (const alert of due) {
      const meter = meterIdSchema.safeParse(alert.meter).data;
      if (
        !send ||
        !meter ||
        (alert.level !== "warning" && alert.level !== "exhausted") ||
        at.getTime() - alert.createdAt.getTime() > day
      )
        continue;
      try {
        const [organization] = await db
          .select({ name: schema.organization.name })
          .from(schema.organization)
          .where(eq(schema.organization.id, alert.organizationId));
        if (!organization) continue;
        const { plan } = await organizationSubscriptions(
          db,
          alert.organizationId,
        );
        const message = warningEmail(
          organization.name,
          plan,
          meter,
          alert.level,
        );
        for (const owner of await organizationOwners(
          db,
          alert.organizationId,
        )) {
          await send({
            kind: "notice",
            email: owner.email,
            name: owner.name,
            ...message,
            url: options.billingUrl(alert.organizationId),
          });
          sent += 1;
        }
      } catch (error) {
        logger.warn(
          {
            organizationId: alert.organizationId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A usage warning email failed",
        );
      }
    }
    return sent;
  }

  let sweeping = false;

  return {
    record,
    summary,
    /**
     * Deletes events Stripe took (or that stayed local or failed) more
     * than 90 days ago, a batch at a time. Pending ones stay until settled.
     * Returns how many went.
     */
    async prune() {
      const before = new Date(now().getTime() - keepFor);
      // A warning older than that is from a finished period.
      await db.delete(alerts).where(lt(alerts.createdAt, before));
      let removed = 0;
      for (;;) {
        const old = db
          .select({ id: events.id })
          .from(events)
          .where(
            and(lt(events.occurredAt, before), ne(events.state, "pending")),
          )
          .limit(pruneBatch);
        const gone = await db
          .delete(events)
          .where(inArray(events.id, old))
          .returning({ id: events.id });
        removed += gone.length;
        if (gone.length < pruneBatch) return removed;
      }
    },
    /**
     * Reports due usage to Stripe and emails owners their warnings. Runs
     * once at a time in this process; claims keep instances apart. Returns
     * the meter events Stripe took.
     */
    async report() {
      if (sweeping) return 0;
      sweeping = true;
      try {
        const started = Date.now();
        let reported = 0;
        while (Date.now() - started < sweepBudget) {
          const claimed = await claim(batch);
          if (claimed.length === 0) break;
          reported += await reportBatch(claimed);
          if (claimed.length < batch) break;
        }
        await notify();
        return reported;
      } finally {
        sweeping = false;
      }
    },
  };
}
