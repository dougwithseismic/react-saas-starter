/*
 * Admin → Analytics → Revenue (PRD 127): MRR and its movements by month and
 * by plan, what else was paid less refunds, and why subscribers cancelled.
 * Reads only what Stripe's webhook and the store already wrote:
 * `subscriptions` and `subscription_changes` (billing's webhook),
 * `paid_invoices` (billing's invoice listener), store orders and their
 * payments, gifts, and the newsletter's visits. Nothing here writes, and
 * nothing reads Stripe. The maths is in mrr.ts.
 */
import {
  type CancellationReason,
  cancellationReasonOf,
  type MrrMovement,
  mrrMovements,
  type PlanId,
  planCurrency,
  plans,
  type RevenueChange,
  type RevenueReport,
  type RevenueSources,
  type RevenueWindow,
} from "@repo/contracts";
import { asc, type Database, inArray, type SQL, schema, sql } from "@repo/db";
import type { Privacy } from "../../lib/demo-privacy.js";
import { creditedByMonth } from "../newsletter/revenue.js";
import {
  type ChangeFacts,
  type History,
  historyOf,
  type Movement,
  monthly,
  monthsBefore,
  movementsOf,
  mrrOf,
  netOf,
  orderSplit,
  otherPlan,
  type SubscriptionFacts,
  unpricedIn,
  type Worth,
} from "./mrr.js";

type Row = Record<string, unknown>;
const int = (value: unknown) => Number(value ?? 0);
const upper = (value: string | null | undefined) => (value ?? "").toUpperCase();
/** Paid, whatever has come back since. */
const paidStatuses = sql`('paid', 'partially_refunded', 'refunded')`;
/** How many of the latest movements the view lists. */
export const revenueChangeLimit = 20;

/** A plan's name as Admin → Analytics → Revenue shows it. */
export const planName = (plan: string) =>
  plan === otherPlan
    ? "Other prices"
    : (plans[plan as PlanId]?.name ??
      plan.replace(/^./, (c) => c.toUpperCase()));

const emptySources = (): RevenueSources => ({
  plans: 0,
  store: 0,
  courses: 0,
  gifts: 0,
  newsletter: 0,
});

/** Every subscription's history, from its row and its recorded changes. */
async function histories(db: Database) {
  const [rows, changes] = await Promise.all([
    db
      .select({
        id: schema.subscriptions.id,
        organizationId: schema.subscriptions.organizationId,
        status: schema.subscriptions.status,
        plan: schema.subscriptions.plan,
        amount: schema.subscriptions.priceAmount,
        interval: schema.subscriptions.priceInterval,
        intervalCount: schema.subscriptions.priceIntervalCount,
        quantity: schema.subscriptions.quantity,
        currency: schema.subscriptions.priceCurrency,
        createdAt: schema.subscriptions.createdAt,
        trialEnd: schema.subscriptions.trialEnd,
        endedAt: schema.subscriptions.endedAt,
        stripeEventAt: schema.subscriptions.stripeEventAt,
        paymentFailedAt: schema.subscriptions.paymentFailedAt,
        currentPeriodEnd: schema.subscriptions.currentPeriodEnd,
        canceledAt: schema.subscriptions.canceledAt,
        cancellationReason: schema.subscriptions.cancellationReason,
        cancellationFeedback: schema.subscriptions.cancellationFeedback,
      })
      .from(schema.subscriptions),
    db
      .select()
      .from(schema.subscriptionChanges)
      .orderBy(
        asc(schema.subscriptionChanges.at),
        asc(schema.subscriptionChanges.recordedAt),
      ),
  ]);
  const bySubscription = new Map<string, ChangeFacts[]>();
  for (const change of changes) {
    const facts: ChangeFacts = {
      subscriptionId: change.subscriptionId,
      organizationId: change.organizationId,
      at: change.at,
      startedAt: change.startedAt,
      previous: change.previousStatus
        ? {
            status: change.previousStatus,
            plan: change.previousPlan,
            amount: change.previousAmount,
            interval: change.previousInterval,
            intervalCount: change.previousIntervalCount,
            quantity: change.previousQuantity,
            currency: change.previousCurrency,
          }
        : null,
      before: {
        endedAt: change.previousEndedAt,
        eventAt: change.previousEventAt,
        paymentFailedAt: change.previousPaymentFailedAt,
        periodEnd: change.previousPeriodEnd,
      },
      worth: {
        status: change.status,
        plan: change.plan,
        amount: change.amount,
        interval: change.interval,
        intervalCount: change.intervalCount,
        quantity: change.quantity,
        currency: change.currency,
      },
    };
    const list = bySubscription.get(change.subscriptionId);
    if (list) list.push(facts);
    else bySubscription.set(change.subscriptionId, [facts]);
  }
  const out: History[] = [];
  for (const row of rows) {
    const facts: SubscriptionFacts = {
      id: row.id,
      organizationId: row.organizationId,
      createdAt: row.createdAt,
      trialEnd: row.trialEnd,
      endedAt: row.endedAt,
      stripeEventAt: row.stripeEventAt,
      paymentFailedAt: row.paymentFailedAt,
      currentPeriodEnd: row.currentPeriodEnd,
      worth: {
        status: row.status,
        plan: row.plan,
        amount: row.amount,
        interval: row.interval,
        intervalCount: row.intervalCount,
        quantity: row.quantity,
        currency: row.currency,
      },
    };
    out.push({
      subscriptionId: row.id,
      organizationId: row.organizationId,
      points: historyOf(facts, bySubscription.get(row.id) ?? []),
    });
    bySubscription.delete(row.id);
  }
  // Subscriptions whose organisation was deleted: their changes remain.
  for (const [subscriptionId, list] of bySubscription)
    out.push({
      subscriptionId,
      organizationId: (list[0] as ChangeFacts).organizationId,
      points: historyOf(null, list),
    });
  return {
    histories: out,
    subscriptions: rows,
    recordedSince: changes.reduce<Date | null>(
      (first, change) =>
        !first || change.recordedAt < first ? change.recordedAt : first,
      null,
    ),
  };
}

type Money = { month: string; currency: string; amount: number };

/**
 * What was paid less refunds and lost chargebacks since `since`, by UTC
 * month, currency and source. A plan invoice counts the month it was paid;
 * one that paid a store order (a bundle that started a plan) is that
 * order's. A payment plan's payments count one by one, as each was paid.
 */
async function paid(db: Database, since: Date) {
  const run = async <T extends Row>(query: SQL) =>
    (await db.execute<T>(query)).rows;
  const month = (column: string) =>
    sql`to_char(${sql.raw(column)} at time zone 'UTC', 'YYYY-MM')`;
  const [invoices, orders, payments, gifts, newsletter] = await Promise.all([
    run<{ month: string; currency: string; amount: unknown }>(sql`
      select ${month("i.paid_at")} as month, upper(i.currency) as currency,
        sum(i.amount_paid - least(i.amount_paid, i.amount_refunded)) as amount
      from paid_invoices i
      where i.paid_at >= ${since}
        and not exists (
          select 1 from store_orders o where o.stripe_invoice_id = i.invoice_id
        )
      group by 1, 2`),
    run<{
      month: string;
      currency: string;
      total: unknown;
      subtotal: unknown;
      shipping: unknown;
      amount_refunded: unknown;
      sold: unknown;
      revoked: boolean | null;
    }>(sql`
      select ${month("o.paid_at")} as month, upper(o.currency) as currency,
        o.total, o.subtotal, o.shipping, o.amount_refunded,
        c.sold, c.revoked
      from store_orders o
      left join lateral (
        select sum(i.unit_price * i.quantity) as sold,
          bool_and(i.revoked_at is not null) as revoked
        from store_order_items i
        where i.order_id = o.id and i.kind = 'course'
          and i.bundle_line_id is null
      ) c on true
      where o.status in ${paidStatuses} and o.paid_at >= ${since}
        and o.instalments is null`),
    run<{
      month: string;
      currency: string;
      amount: unknown;
      refunded: unknown;
      fully_refunded: boolean | null;
      disputed: unknown;
      course: boolean;
    }>(sql`
      select ${month("p.paid_at")} as month, upper(o.currency) as currency,
        p.amount, r.refunded, r.fully_refunded, r.disputed,
        exists (
          select 1 from store_order_items i
          where i.order_id = o.id and i.kind = 'course'
            and i.bundle_line_id is null
        ) as course
      from store_order_instalments p
      join store_orders o on o.id = p.order_id
      left join store_payment_refunds r
        on r.payment_intent_id = p.payment_intent_id
      where p.status = 'paid' and p.paid_at >= ${since}`),
    run<{
      month: string;
      currency: string;
      status: string;
      amount: unknown;
      refunded: unknown;
      fully_refunded: boolean | null;
      disputed: unknown;
    }>(sql`
      select ${month("g.paid_at")} as month, upper(g.currency) as currency,
        g.status, g.amount, r.refunded, r.fully_refunded, r.disputed
      from gifts g
      left join store_payment_refunds r
        on r.payment_intent_id = g.payment_intent_id
      where g.paid_at >= ${since} and g.amount is not null
        and g.currency is not null`),
    creditedByMonth(db, since),
  ]);
  const out: Array<Money & { source: keyof RevenueSources }> = [];
  for (const row of invoices)
    out.push({
      month: row.month,
      currency: row.currency,
      amount: int(row.amount),
      source: "plans",
    });
  for (const row of orders) {
    const split = orderSplit(
      {
        total: int(row.total),
        subtotal: int(row.subtotal),
        shipping: int(row.shipping),
        amountRefunded: int(row.amount_refunded),
      },
      row.sold === null
        ? null
        : { sold: int(row.sold), revoked: row.revoked === true },
    );
    const { month: at, currency } = row;
    out.push({ month: at, currency, amount: split.store, source: "store" });
    out.push({ month: at, currency, amount: split.courses, source: "courses" });
  }
  for (const row of payments)
    out.push({
      month: row.month,
      currency: row.currency,
      amount: netOf({
        amount: int(row.amount),
        refunded: int(row.refunded),
        fullyRefunded: row.fully_refunded,
        disputed: int(row.disputed),
      }),
      source: row.course ? "courses" : "store",
    });
  for (const row of gifts)
    out.push({
      month: row.month,
      currency: row.currency,
      // A gift is marked refunded once all of it has come back.
      amount:
        row.status === "refunded"
          ? 0
          : netOf({
              amount: int(row.amount),
              refunded: int(row.refunded),
              fullyRefunded: row.fully_refunded,
              disputed: int(row.disputed),
            }),
      source: "gifts",
    });
  for (const row of newsletter) out.push({ ...row, source: "newsletter" });
  return out;
}

/** Every currency anything was ever sold in, upper case. */
async function currenciesOf(db: Database) {
  const result = await db.execute<{ currency: string }>(sql`
    select distinct upper(currency) as currency from (
      select price_currency as currency from subscriptions
      union all select currency from subscription_changes
      union all select previous_currency from subscription_changes
      union all select currency from paid_invoices
      union all select currency from store_orders
        where status in ${paidStatuses}
      union all select currency from gifts where paid_at is not null
    ) each
    where currency is not null and currency <> ''`);
  return result.rows.map((row) => row.currency);
}

/**
 * The movements a caller may be listed, one by one. An admin: all of them.
 * A read-only account (the shared demo login) gets totals and charts only:
 * a day, a plan and an amount name a customer well enough on a site with a
 * handful of them, so it's listed the demo seed's own organisations and no
 * other. A caller that doesn't say how it sees people is listed none.
 */
export function listedMovements(
  movements: Movement[],
  privacy: Privacy | null,
): Movement[] {
  if (!privacy) return [];
  return privacy.masks
    ? movements.filter((movement) => privacy.shows(movement.organizationId))
    : movements;
}

/**
 * Movements as the view lists them, each with its customer's workspace. A
 * workspace deleted since has no name to give.
 */
export function listChanges(
  movements: Movement[],
  names: ReadonlyMap<string, string>,
): RevenueChange[] {
  return movements.map((movement) => {
    const name = names.get(movement.organizationId);
    return {
      day: movement.day,
      kind: movement.kind,
      amount: movement.amount,
      mrr: movement.mrr,
      plan: movement.plan,
      organization:
        name === undefined ? null : { id: movement.organizationId, name },
    };
  });
}

export type RevenueInput = {
  months: RevenueWindow;
  /** Narrow MRR and its movements to one plan. */
  plan?: string | null;
  /** One of the report's currencies; another reads as the default. */
  currency?: string | null;
  now?: Date;
  /** Whether Stripe's keys are set. */
  billing?: boolean;
  /**
   * How the caller sees people: a read-only account is listed no customer's
   * movements, and nor is a caller that leaves this out.
   */
  privacy?: Privacy | null;
};

export async function revenueReport(
  db: Database,
  {
    months: window,
    plan: asked = null,
    currency: wanted = null,
    now = new Date(),
    billing = false,
    privacy = null,
  }: RevenueInput,
): Promise<RevenueReport> {
  const months = monthsBefore(now, window);
  const since = new Date(`${months[0]}-01T00:00:00Z`);
  const [ledger, money, currencies, settings] = await Promise.all([
    histories(db),
    paid(db, since),
    currenciesOf(db),
    db
      .select({ currency: schema.storeSettings.currency })
      .from(schema.storeSettings)
      .limit(1),
  ]);
  // Nothing that happens after `now` counts (a clock set back in a test).
  const all = ledger.histories.map((history) => ({
    ...history,
    points: history.points.filter((point) => point.at <= now),
  }));
  const last = (history: History) => history.points.at(-1)?.worth ?? null;
  const site = upper(settings[0]?.currency ?? planCurrency);
  const known = [...new Set(currencies)].sort();
  const mrrNow = (currency: string) =>
    all.reduce((sum, history) => {
      const worth = last(history);
      return worth && upper(worth.currency) === currency
        ? sum + mrrOf(worth)
        : sum;
    }, 0);
  // The currency shown when none is asked for: the one with the most MRR
  // now, or else the store's.
  const usual =
    [...known]
      .sort((a, b) => mrrNow(b) - mrrNow(a))
      .find((each) => mrrNow(each) > 0) ??
    known.find((each) => each === site) ??
    known[0] ??
    site;
  const currency = known.find((each) => each === upper(wanted)) ?? usual;
  // A subscription from before prices were kept has no currency on record
  // either (they came together): it's the usual currency's, so it's
  // counted somewhere rather than nowhere.
  const currencyOf = (value: string | null) => upper(value) || usual;
  const inScope = (worth: Worth, plan: string | null) =>
    currencyOf(worth.currency) === currency &&
    (!plan || (worth.plan ?? otherPlan) === plan);
  const live = (plan: string | null) =>
    all.flatMap((history) => {
      const worth = last(history);
      return worth && inScope(worth, plan) ? [{ history, worth }] : [];
    });

  const planIds = [
    ...new Set(
      all.flatMap((history) =>
        history.points.flatMap((point) =>
          upper(point.worth.currency) === currency && mrrOf(point.worth) > 0
            ? [point.worth.plan ?? otherPlan]
            : [],
        ),
      ),
    ),
    // In a fixed order, whatever order the rows came in.
  ].sort();
  const plan = asked && planIds.includes(asked) ? asked : null;
  const movements = movementsOf(all, { currency, plan });
  const series = monthly(movements, months);
  const perPlan = planIds.map((id) => {
    const own = movementsOf(all, { currency, plan: id });
    return { id, movements: own, series: monthly(own, months) };
  });

  const revenue = new Map(months.map((month) => [month, emptySources()]));
  for (const each of money) {
    if (each.currency !== currency) continue;
    const row = revenue.get(each.month);
    if (row) row[each.source] += each.amount;
  }

  const current = live(plan);
  const paying = current.filter((each) => mrrOf(each.worth) > 0);
  const worthIf = (worth: Worth) => mrrOf({ ...worth, status: "active" });
  const trials = current.filter((each) => each.worth.status === "trialing");
  const pastDue = paying.filter((each) => each.worth.status === "past_due");
  const end = series.at(-1);
  const whole = series.at(-2);
  // The MRR the last whole month started with.
  const startMrr = whole ? whole.mrr - whole.net : 0;
  // Subscriptions that counted with no price on record counted as nothing:
  // the ones that still do, and when the last of the others stopped.
  let unpricedNow = 0;
  let incompleteBefore: Date | null = null;
  for (const history of all) {
    const { open, until } = unpricedIn(history.points, (worth) =>
      inScope(worth, plan),
    );
    if (open) unpricedNow += 1;
    if (until && (!incompleteBefore || until > incompleteBefore))
      incompleteBefore = until;
  }
  // The last whole month's opening MRR is short when a subscription with no
  // price was paying as it opened: one still unpriced, or one that stopped
  // after that.
  const churnIncomplete = whole
    ? unpricedNow > 0 ||
      (incompleteBefore !== null &&
        incompleteBefore > new Date(`${whole.month}-01T00:00:00Z`))
    : false;

  const inWindow = movements.filter(
    (movement) => movement.day >= `${months[0]}-01`,
  );
  const latest = listedMovements(inWindow, privacy)
    .slice(-revenueChangeLimit)
    .reverse();
  const named = latest.length
    ? await db
        .select({ id: schema.organization.id, name: schema.organization.name })
        .from(schema.organization)
        .where(
          inArray(schema.organization.id, [
            ...new Set(latest.map((movement) => movement.organizationId)),
          ]),
        )
    : [];
  const names = new Map(named.map((row) => [row.id, row.name]));

  const reasons = new Map<CancellationReason, number>();
  for (const row of ledger.subscriptions) {
    if (!row.canceledAt || row.canceledAt < since || row.canceledAt > now)
      continue;
    if (currencyOf(row.currency) !== currency) continue;
    if (plan && (row.plan ?? otherPlan) !== plan) continue;
    const reason = cancellationReasonOf(
      row.cancellationFeedback,
      row.cancellationReason,
    );
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }

  const sum = (rows: Movement[], kind: MrrMovement) =>
    rows.reduce(
      (total, movement) =>
        movement.kind === kind ? total + movement.amount : total,
      0,
    );
  const kinds = (rows: Movement[]) =>
    Object.fromEntries(
      mrrMovements.map((kind) => [kind, sum(rows, kind)]),
    ) as Record<MrrMovement, number>;
  const totalRevenue = emptySources();
  for (const row of revenue.values())
    for (const source of Object.keys(totalRevenue) as Array<
      keyof RevenueSources
    >)
      totalRevenue[source] += row[source];

  return {
    months: window,
    currency,
    currencies: known.includes(currency) ? known : [...known, currency].sort(),
    plan,
    billing,
    everPaid: all.some((history) =>
      history.points.some((point) => mrrOf(point.worth) > 0),
    ),
    recordedSince: ledger.recordedSince?.toISOString() ?? null,
    incompleteBefore: incompleteBefore?.toISOString() ?? null,
    now: {
      mrr: end?.mrr ?? 0,
      arr: (end?.mrr ?? 0) * 12,
      customers: end?.customers ?? 0,
      subscriptions: paying.length,
      trials: {
        count: trials.length,
        mrr: trials.reduce((total, each) => total + worthIf(each.worth), 0),
      },
      pastDue: {
        count: pastDue.length,
        mrr: pastDue.reduce((total, each) => total + mrrOf(each.worth), 0),
      },
      unpriced: current.filter(
        (each) =>
          ["active", "past_due", "trialing"].includes(each.worth.status) &&
          each.worth.amount === null,
      ).length,
    },
    churn: whole
      ? {
          month: whole.month,
          churned: whole.churn,
          startMrr,
          incomplete: churnIncomplete,
          rate:
            startMrr > 0 && !churnIncomplete ? whole.churn / startMrr : null,
        }
      : null,
    series: series.map((row, index) => ({
      ...row,
      partial: index === series.length - 1,
      plans: perPlan
        .map((each) => ({ plan: each.id, mrr: each.series[index]?.mrr ?? 0 }))
        .filter((each) => each.mrr > 0),
      revenue: revenue.get(row.month) ?? emptySources(),
    })),
    totals: { ...kinds(inWindow), revenue: totalRevenue },
    plans: perPlan
      .map((each) => ({
        plan: each.id,
        name: planName(each.id),
        subscriptions: live(each.id).filter((one) => mrrOf(one.worth) > 0)
          .length,
        mrr: each.series.at(-1)?.mrr ?? 0,
        ...kinds(
          each.movements.filter(
            (movement) => movement.day >= `${months[0]}-01`,
          ),
        ),
      }))
      .filter(
        (row) => row.mrr > 0 || mrrMovements.some((kind) => row[kind] > 0),
      )
      .sort((a, b) => b.mrr - a.mrr || a.name.localeCompare(b.name)),
    cancellations: {
      total: [...reasons.values()].reduce((total, count) => total + count, 0),
      reasons: [...reasons]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    },
    changes: listChanges(latest, names),
  };
}
