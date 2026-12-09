/*
 * A course's completion funnel and revenue (PRD 99, part B2; PRD 135), for
 * its Analytics tab, its revenue CSV and the course_funnel agent tool.
 * Read only.
 *
 * The funnel follows the people who enrolled in the window (the team,
 * admins and viewers, left out): how many opened a lesson, how many
 * completed each published lesson (the first time counts, even if it was
 * unticked since), and how many finished: completed every lesson published
 * now, by the same rule, so a lesson added later counts against everyone
 * until they've done it (what earns a certificate, too). Each step says
 * how many fewer got that far than the step before; the lesson with the
 * biggest drop is where most people stop. Each step also says how many
 * people it was the furthest step for, and how many of those left: they
 * cancelled a subscription the course started, or had some of a course
 * order refunded (PRD 135).
 *
 * Revenue is only what the product records about this course, the team's
 * own left out:
 * - the subscriptions its offer started: the paywall's checkout on the
 *   course's page or a lesson's sends paywall_converted, with the new
 *   monthly revenue, from Stripe's webhook. Since PRD 135 the checkout
 *   keeps the course's id and the subscription's, so it's the course's
 *   whatever its address becomes; an older one is matched by the address
 *   it started on, in any language, while the course had that address
 *   (its current one since it last moved, its former ones from its
 *   lessons' old addresses), so a course that has or had the same address
 *   at another time doesn't share it. Of those, billing says which were
 *   cancelled and which renewed at least once, and which trials have been
 *   paid since (counted at their price now).
 * - the course sold alone in the store (PRD 99, part C1): its share of
 *   each paid order, less what came back of it, so that the courses in an
 *   order add up to what Admin → Analytics → Revenue gives them
 *   (`courseSplit`, from `orderSplit`'s rule).
 * - how the people enrolled got in (a plan that includes it, free, the
 *   email list, an admin, a purchase).
 * A plan pays for everything it includes, so none of it is put on one
 * course. Windows start at the window's first UTC day, as Admin →
 * Analytics counts them; subscriptions and sales are those started in the
 * window, with their cancellations and refunds whenever they came. A
 * payment plan's order is one sale, on the day it was first paid, for what
 * its order says was paid so far (Admin → Revenue counts each payment in
 * its own month instead).
 */
import {
  type CourseFunnel,
  type CourseFunnelStep,
  type CourseRevenueRowKind,
  type CourseSalesAmount,
  funnelDropOff,
  lessonAddress,
  monthlyAmount,
  planCurrency,
  plans,
  reachedLabels,
} from "@repo/contracts";
import { type Database, type SQL, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";
import { courseAddressPattern } from "../paywalls/attribution.js";

const ratio = (part: number, whole: number) => (whole ? part / whole : 0);
const int = (value: unknown) => Math.round(Number(value ?? 0)) || 0;
const date = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(value as string | Date);
const hour = 3_600_000;
const day = 24 * hour;

type FunnelInput = {
  courseId: string;
  slug: string;
  // The published lessons, in order.
  lessons: readonly { id: string; title: string }[];
  days: number | null;
  now: Date;
};

/** A subscription the course's offer started, and what became of it. */
type Conversion = {
  at: Date;
  userId: string | null;
  plan: string | null;
  currency: string;
  // Its new monthly revenue: what the event said or, for a trial that's
  // been paid since, its price now.
  amount: number;
  // Still a trial: started as one and not paid since.
  trial: boolean;
  // Null when the event doesn't say which subscription (before PRD 135),
  // or billing has no record of it.
  subscription: { cancelledAt: Date | null; renewed: boolean } | null;
};

/** A paid store order with the course sold alone in it. */
type Sale = {
  paidAt: Date;
  refundedAt: Date | null;
  userId: string | null;
  title: string;
  currency: string;
  // The course's share of what was paid, and what of that came back.
  paid: number;
  refunded: number;
};

const windowStart = (days: number | null, now: Date) =>
  days ? new Date(`${windowDays(days, now)[0]}T00:00:00Z`) : null;

/** A period's start, `count` intervals back; null for an unknown interval. */
function periodBack(start: Date, interval: string | null, count: number) {
  const back = new Date(start);
  if (interval === "month") back.setUTCMonth(back.getUTCMonth() - count);
  else if (interval === "year")
    back.setUTCFullYear(back.getUTCFullYear() - count);
  else if (interval === "week") back.setUTCDate(back.getUTCDate() - 7 * count);
  else if (interval === "day") back.setUTCDate(back.getUTCDate() - count);
  else return null;
  return back;
}

/** What billing knows of a subscription, for `renewedOf`. */
export type RenewalFacts = {
  // When this site first heard of it.
  firstAt: Date | null;
  trialEnd: Date | null;
  currentPeriodStart: Date | null;
  paymentFailedAt: Date | null;
  interval: string | null;
  intervalCount: number | null;
  // Its latest switch of billing period (monthly to yearly, say), which
  // starts a new period without a renewal: when, and the period it left.
  switchedAt: Date | null;
  switchedFrom: {
    periodEnd: Date | null;
    interval: string | null;
    intervalCount: number | null;
  } | null;
};

/**
 * Whether a subscription renewed at least once: a period, if paid, started
 * after its first paid one, which starts when it was first heard of or,
 * after a trial, when that ended. The current period is the one to look
 * at, or the one before while its payment is failing. A switch of billing
 * period starts a period that isn't a renewal, so after one it's the
 * period running before the switch, or a period started after it.
 */
export function renewedOf(facts: RenewalFacts) {
  const first = facts.firstAt;
  if (!first) return false;
  const firstPaid =
    facts.trialEnd && facts.trialEnd > first ? facts.trialEnd : first;
  const after = (start: Date | null, from: Date) =>
    !!start && start.getTime() > from.getTime() + hour;
  const switched = facts.switchedAt;
  if (switched && facts.switchedFrom?.periodEnd) {
    const before = periodBack(
      facts.switchedFrom.periodEnd,
      facts.switchedFrom.interval,
      Math.max(1, facts.switchedFrom.intervalCount ?? 1),
    );
    if (before && before < switched && after(before, firstPaid)) return true;
  }
  let start = facts.currentPeriodStart;
  if (start && facts.paymentFailedAt && facts.paymentFailedAt >= start)
    start = periodBack(
      start,
      facts.interval,
      Math.max(1, facts.intervalCount ?? 1),
    );
  return after(start, switched && switched > firstPaid ? switched : firstPaid);
}

/** One order's totals, as on `store_orders`. */
type OrderTotals = {
  total: number;
  subtotal: number;
  shipping: number;
  amountRefunded: number;
};

/** The courses sold alone in an order, as `courseSplit` reads them. */
export type OrderCourses = {
  // Every course's lines, and those of the courses whose every line was
  // taken back.
  sold: number;
  revokedSold: number;
  // This course's lines, whether they were all taken back, and the lines of
  // the courses before it (by id) that were taken back or not, as it was.
  mine: number;
  mineRevoked: boolean;
  before: number;
};

/**
 * One course's share of a paid order and what of it came back, so that the
 * courses in an order add up to what `orderSplit` gives them all (Admin →
 * Analytics → Revenue). The courses are paid their share of the lines, of
 * what was paid less shipping. A refund comes off the rest of the order
 * first (or, once every course was taken back, off the courses first),
 * then off the courses taken back, then off the others by their share.
 * Each course's part is its slice of the running total, so the rounding
 * adds up too.
 */
export function courseSplit(order: OrderTotals, courses: OrderCourses) {
  if (
    courses.sold <= 0 ||
    courses.mine <= 0 ||
    order.subtotal <= 0 ||
    order.total <= 0
  )
    return { paid: 0, refunded: 0 };
  const back = Math.min(order.total, Math.max(0, order.amountRefunded));
  const paidAll = Math.round(
    Math.max(0, order.total - order.shipping) *
      Math.min(1, courses.sold / order.subtotal),
  );
  const everyRevoked = courses.revokedSold >= courses.sold;
  const coursesBack = everyRevoked
    ? Math.min(paidAll, back)
    : Math.min(paidAll, Math.max(0, back - (order.total - paidAll)));
  const slice = (amount: number, whole: number, from: number, to: number) =>
    whole > 0
      ? Math.round((amount * to) / whole) - Math.round((amount * from) / whole)
      : 0;
  // The courses taken back first, then the others.
  const offset =
    (courses.mineRevoked ? 0 : courses.revokedSold) + courses.before;
  const paid = slice(paidAll, courses.sold, offset, offset + courses.mine);
  const paidRevoked = slice(paidAll, courses.sold, 0, courses.revokedSold);
  const offRevoked = Math.min(paidRevoked, coursesBack);
  const refunded = courses.mineRevoked
    ? slice(
        offRevoked,
        courses.revokedSold,
        courses.before,
        courses.before + courses.mine,
      )
    : slice(
        coursesBack - offRevoked,
        courses.sold - courses.revokedSold,
        courses.before,
        courses.before + courses.mine,
      );
  return { paid, refunded: Math.min(paid, Math.max(0, refunded)) };
}

/** An address the course had, and when it had it. */
type Address = { slug: string; from: Date; until: Date | null };

/**
 * The addresses a course's revenue may be recorded under, each with when
 * the course had it: its own since it last moved, and the ones it had
 * before, from its lessons' old addresses (a new address moves them and
 * each keeps its old one, made when it moved), one after the other from
 * when the course was made. So another course that has one of them now, or
 * had it once, doesn't share what was recorded there.
 */
async function addressesOf(db: Database, courseId: string, slug: string) {
  const rows = await db.execute<{
    created_at: unknown;
    from_path: string | null;
    moved_at: unknown;
  }>(sql`
    select c.created_at, r.from_path, r.created_at as moved_at
    from courses c
    left join course_lessons l on l.course_id = c.id
    left join page_redirects r on r.page_id = l.page_id
    where c.id = ${courseId}`);
  const created = date(rows.rows[0]?.created_at) ?? new Date(0);
  const left = new Map<string, Date>();
  for (const row of rows.rows) {
    const old = row.from_path
      ? lessonAddress(row.from_path.slice(1))?.course
      : null;
    const at = date(row.moved_at);
    if (!old || old === slug || !at) continue;
    const had = left.get(old);
    if (!had || at > had) left.set(old, at);
  }
  const addresses: Address[] = [];
  let from = created;
  for (const [old, until] of [...left].sort((a, b) => +a[1] - +b[1])) {
    addresses.push({ slug: old, from, until });
    if (until > from) from = until;
  }
  addresses.push({ slug, from, until: null });
  return addresses;
}

/** The ids, as one parameter: `column = any(ids)`. */
const anyOf = (column: SQL, ids: readonly string[]) =>
  sql`${column} = any(${sql.param([...ids])}::text[])`;

/**
 * Every subscription the course's offer started and every paid store order
 * the course was sold alone in, oldest first, the team's left out. With a
 * window, those started in it, and (`followed`) any of the people who
 * enrolled in it, for who left.
 */
async function moneyOf(
  db: Database,
  input: FunnelInput,
  window: { since: Date | null; followed: boolean },
) {
  const { courseId, now } = input;
  const { since } = window;
  const followed = (column: SQL) =>
    window.followed
      ? sql`or ${column} in (
          select ce.user_id from course_enrolments ce
          where ce.course_id = ${courseId} and ce.created_at >= ${since}
        )`
      : sql``;
  const byAddress = sql.join(
    (await addressesOf(db, courseId, input.slug)).map(
      (address) => sql`(coalesce(e.path, e.properties ->> 'path')
          ~* ${courseAddressPattern([address.slug])}
        and e.occurred_at >= ${address.from}
        ${address.until ? sql`and e.occurred_at <= ${address.until}` : sql``})`,
    ),
    sql` or `,
  );
  // A switch of billing period, as billing records a change.
  const switched = sql`c.previous_interval is not null
    and (c.previous_interval, coalesce(c.previous_interval_count, 1))
      is distinct from (c.interval, coalesce(c.interval_count, 1))`;
  const latest = sql`order by c.at desc, c.recorded_at desc`;
  const [conversions, orders] = await Promise.all([
    db.execute<{
      user_id: string | null;
      occurred_at: unknown;
      plan: string | null;
      currency: string | null;
      trial: boolean;
      amount: unknown;
      reference: string | null;
      subscription: string | null;
      status: string | null;
      canceled_at: unknown;
      ended_at: unknown;
      cancel_at_period_end: boolean | null;
      cancel_at: unknown;
      updated_at: unknown;
      trial_end: unknown;
      current_period_start: unknown;
      payment_failed_at: unknown;
      price_interval: string | null;
      price_interval_count: unknown;
      price_amount: unknown;
      price_currency: string | null;
      quantity: unknown;
      first_at: unknown;
      last_status: string | null;
      last_at: unknown;
      switched_at: unknown;
      switched_from_end: unknown;
      switched_from_interval: string | null;
      switched_from_count: unknown;
    }>(sql`
      with matched as (
        select e.user_id, e.occurred_at,
          e.properties ->> 'plan' as plan,
          e.properties ->> 'currency' as currency,
          coalesce(e.properties ->> 'trial' = 'true', false) as trial,
          case when jsonb_typeof(e.properties -> 'amount') = 'number'
            then (e.properties ->> 'amount')::numeric else 0 end as amount,
          e.properties ->> 'subscription' as reference,
          s.id as subscription, s.status, s.canceled_at, s.ended_at,
          s.cancel_at_period_end, s.cancel_at, s.updated_at, s.trial_end,
          s.current_period_start, s.payment_failed_at, s.price_interval,
          s.price_interval_count, s.price_amount, s.price_currency,
          s.quantity, s.created_at as seen_at
        from analytics_events e
        left join "user" u on u.id = e.user_id
        left join subscriptions s on s.id = e.properties ->> 'subscription'
        where e.name = 'paywall_converted'
          -- Subscriptions only: a paywall's store sale (plan "product")
          -- isn't.
          and e.properties ->> 'plan' is distinct from 'product'
          -- The course's by its id or, recorded before the id was kept, by
          -- the address it started on while the course had it.
          and (e.properties ->> 'course' = ${courseId}
            or (e.properties ->> 'course' is null and (${byAddress})))
          and coalesce(u.role, '') not in ('admin', 'viewer')
          ${since ? sql`and (e.occurred_at >= ${since} ${followed(sql`e.user_id`)})` : sql``}
      ),
      -- Billing's record of each, read once: when it was first heard of,
      -- its latest status (for a workspace deleted since, whose row went
      -- with it) and its latest switch of billing period.
      history as (
        select c.subscription_id, min(c.at) as first_at,
          (array_agg(c.status ${latest}))[1] as last_status,
          max(c.at) as last_at,
          max(c.at) filter (where ${switched}) as switched_at,
          (array_agg(c.previous_period_end ${latest})
            filter (where ${switched}))[1] as switched_from_end,
          (array_agg(c.previous_interval ${latest})
            filter (where ${switched}))[1] as switched_from_interval,
          (array_agg(c.previous_interval_count ${latest})
            filter (where ${switched}))[1] as switched_from_count
        from subscription_changes c
        where c.subscription_id in (
          select m.reference from matched m where m.reference is not null
        )
        group by 1
      )
      select m.*, coalesce(h.first_at, m.seen_at) as first_at,
        h.last_status, h.last_at, h.switched_at, h.switched_from_end,
        h.switched_from_interval, h.switched_from_count
      from matched m
      left join history h on h.subscription_id = m.reference
      order by m.occurred_at`),
    db.execute<{
      user_id: string | null;
      currency: string;
      total: unknown;
      subtotal: unknown;
      shipping: unknown;
      amount_refunded: unknown;
      paid_at: unknown;
      refunded_at: unknown;
      mine: unknown;
      mine_revoked: boolean | null;
      title: string | null;
      sold: unknown;
      revoked_sold: unknown;
      before: unknown;
    }>(sql`
      with mine as (
        select i.order_id, sum(i.unit_price * i.quantity) as sold,
          bool_and(i.revoked_at is not null) as revoked,
          min(i.title) as title
        from store_order_items i
        where i.course_id = ${courseId} and i.kind = 'course'
          and i.bundle_line_id is null
        group by i.order_id
      )
      select o.user_id, o.currency, o.total, o.subtotal, o.shipping,
        o.amount_refunded, o.paid_at, o.refunded_at,
        m.sold as mine, m.revoked as mine_revoked, m.title,
        a.sold, a.revoked_sold, a.before
      from mine m
      join store_orders o on o.id = m.order_id
      left join "user" u on u.id = o.user_id
      -- Every course sold alone in the order, for this one's share of it.
      cross join lateral (
        select sum(g.sold) as sold,
          coalesce(sum(g.sold) filter (where g.revoked), 0) as revoked_sold,
          coalesce(sum(g.sold) filter (
            where g.revoked = m.revoked and g.course_id < ${courseId}
          ), 0) as before
        from (
          select i.course_id, sum(i.unit_price * i.quantity) as sold,
            bool_and(i.revoked_at is not null) as revoked
          from store_order_items i
          where i.order_id = o.id and i.kind = 'course'
            and i.bundle_line_id is null
          group by i.course_id
        ) g
      ) a
      where o.status in ('paid', 'partially_refunded', 'refunded')
        and o.paid_at is not null
        and coalesce(u.role, '') not in ('admin', 'viewer')
        ${since ? sql`and (o.paid_at >= ${since} ${followed(sql`o.user_id`)})` : sql``}
      order by o.paid_at`),
  ]);
  const subscriptions: Conversion[] = conversions.rows.map((row) => {
    const trialEnd = date(row.trial_end);
    const endedAt = date(row.ended_at);
    const failedAt = date(row.payment_failed_at);
    // Its row, or for a workspace deleted since, billing's record of it.
    const known = !!row.subscription || row.last_status !== null;
    const ends = row.cancel_at_period_end || row.cancel_at !== null;
    const cancelledAt = row.subscription
      ? (date(row.canceled_at) ??
        endedAt ??
        (row.status === "canceled" || ends ? date(row.updated_at) : null))
      : row.last_status === "canceled"
        ? date(row.last_at)
        : null;
    // A trial that's been paid since: active at a price after its trial
    // ended, or ended well after it with no payment failing since.
    const priced = int(row.price_amount) > 0;
    const paidSince =
      row.trial === true &&
      !!row.subscription &&
      priced &&
      !!trialEnd &&
      trialEnd <= now &&
      (row.status === "active" ||
        (!!endedAt &&
          endedAt.getTime() > trialEnd.getTime() + day &&
          !(failedAt && failedAt >= trialEnd)));
    return {
      at: date(row.occurred_at) ?? new Date(0),
      userId: row.user_id,
      plan: row.plan,
      currency: (
        (paidSince ? row.price_currency : null) ??
        row.currency ??
        planCurrency
      ).toLowerCase(),
      amount: paidSince
        ? monthlyAmount({
            amount: int(row.price_amount),
            interval: row.price_interval,
            intervalCount: int(row.price_interval_count) || 1,
            quantity: int(row.quantity) || 1,
          })
        : Number(row.amount ?? 0),
      trial: row.trial === true && !paidSince,
      subscription: known
        ? {
            cancelledAt,
            renewed:
              !!row.subscription &&
              renewedOf({
                firstAt: date(row.first_at),
                trialEnd,
                currentPeriodStart: date(row.current_period_start),
                paymentFailedAt: failedAt,
                interval: row.price_interval,
                intervalCount: int(row.price_interval_count) || null,
                switchedAt: date(row.switched_at),
                switchedFrom: row.switched_at
                  ? {
                      periodEnd: date(row.switched_from_end),
                      interval: row.switched_from_interval,
                      intervalCount: int(row.switched_from_count) || null,
                    }
                  : null,
              }),
          }
        : null,
    };
  });
  const sales: Sale[] = orders.rows.map((row) => {
    const split = courseSplit(
      {
        total: int(row.total),
        subtotal: int(row.subtotal),
        shipping: int(row.shipping),
        amountRefunded: int(row.amount_refunded),
      },
      {
        sold: int(row.sold),
        revokedSold: int(row.revoked_sold),
        mine: int(row.mine),
        mineRevoked: row.mine_revoked === true,
        before: int(row.before),
      },
    );
    return {
      paidAt: date(row.paid_at) ?? new Date(0),
      refundedAt: date(row.refunded_at),
      userId: row.user_id,
      title: row.title ?? "",
      currency: row.currency.toLowerCase(),
      paid: split.paid,
      refunded: split.refunded,
    };
  });
  return { subscriptions, sales };
}

/** Who left: cancelled a subscription the course started, or got a refund. */
function leaversOf(money: Awaited<ReturnType<typeof moneyOf>>) {
  const left = new Set<string>();
  for (const each of money.subscriptions)
    if (each.userId && each.subscription?.cancelledAt) left.add(each.userId);
  for (const sale of money.sales)
    if (sale.userId && sale.refunded > 0) left.add(sale.userId);
  return left;
}

/**
 * Each enrolment in `people` (id, user_id, last_lesson_id) and its furthest
 * step: 'completed', 'lesson:<id>' (the last published lesson, in order,
 * they've completed), 'started' or 'enrolled'.
 */
function reachedOf(
  courseId: string,
  lessons: readonly { id: string }[],
  finished: SQL,
) {
  const order = lessons.length
    ? sql`(values ${sql.join(
        lessons.map((lesson, index) => sql`(${lesson.id}, ${index}::int)`),
        sql`, `,
      )}) as o(lesson_id, position)`
    : null;
  const lastLesson = order
    ? sql`(
        select 'lesson:' || o.lesson_id
        from course_progress cp
        join ${order} on o.lesson_id = cp.lesson_id
        where cp.course_id = ${courseId} and cp.user_id = p.user_id
          and cp.first_completed_at is not null
        order by o.position desc
        limit 1
      )`
    : sql`null`;
  return sql`
    select p.user_id,
      case when ${finished} then 'completed'
        else coalesce(${lastLesson},
          case when p.last_lesson_id is not null or exists (
            select 1 from course_progress cp
            where cp.course_id = ${courseId} and cp.user_id = p.user_id
          ) then 'started' else 'enrolled' end)
      end as step
    from people p`;
}

/** Finished: a first completion of every lesson published now. */
function finishedOf(courseId: string, lessons: readonly { id: string }[]) {
  return lessons.length
    ? sql`(
        select count(distinct cp.lesson_id) from course_progress cp
        where cp.course_id = ${courseId} and cp.user_id = p.user_id
          and cp.first_completed_at is not null
          and cp.lesson_id in (${sql.join(
            lessons.map((lesson) => sql`${lesson.id}`),
            sql`, `,
          )})
      ) = ${lessons.length}`
    : sql`false`;
}

export async function funnelOf(
  db: Database,
  input: FunnelInput,
): Promise<CourseFunnel> {
  const since = windowStart(input.days, input.now);
  // The people followed: enrolled in the window, not the team. An admin
  // or viewer who opens a free course is enrolled as free, so it's their
  // role that leaves them out, as well as a staff enrolment.
  const enrolled = sql`
    select e.id, e.user_id, e.last_lesson_id, e.source
    from course_enrolments e
    join "user" u on u.id = e.user_id
    where e.course_id = ${input.courseId}
      and e.source <> 'staff'
      and coalesce(u.role, '') not in ('admin', 'viewer')
      ${since ? sql`and e.created_at >= ${since}` : sql``}`;
  const finished = finishedOf(input.courseId, input.lessons);
  const money = await moneyOf(db, input, { since, followed: true });
  const leavers = [...leaversOf(money)];
  const [people, lessons, sources, reached] = await Promise.all([
    db.execute<{
      enrolled: unknown;
      started: unknown;
      completed: unknown;
      certificates: unknown;
    }>(sql`
      with people as (${enrolled})
      select count(*) as enrolled,
        count(*) filter (where p.last_lesson_id is not null or exists (
          select 1 from course_progress cp
          where cp.course_id = ${input.courseId} and cp.user_id = p.user_id
        )) as started,
        count(*) filter (where ${finished}) as completed,
        count(c.id) as certificates
      from people p
      left join course_certificates c on c.enrolment_id = p.id`),
    db.execute<{ lesson_id: string; n: unknown }>(sql`
      with people as (${enrolled})
      select cp.lesson_id, count(*) as n
      from course_progress cp
      join people p on p.user_id = cp.user_id
      where cp.course_id = ${input.courseId}
        and cp.first_completed_at is not null
      group by 1`),
    db.execute<{ source: string; n: unknown }>(sql`
      with people as (${enrolled})
      select source, count(*) as n from people group by 1`),
    // Where each person stopped, and how many of them left.
    db.execute<{ step: string; stopped: unknown; gone: unknown }>(sql`
      with people as (${enrolled}),
        reached as (${reachedOf(input.courseId, input.lessons, finished)})
      select step, count(*) as stopped,
        count(*) filter (where ${anyOf(sql`user_id`, leavers)}) as gone
      from reached
      group by 1`),
  ]);
  const totals = people.rows[0];
  const count = Number(totals?.enrolled ?? 0);
  const done = new Map(
    lessons.rows.map((row) => [row.lesson_id, Number(row.n ?? 0)]),
  );
  const stops = new Map(
    reached.rows.map((row) => [
      row.step,
      { stopped: int(row.stopped), left: int(row.gone) },
    ]),
  );
  const steps: CourseFunnelStep[] = [];
  const step = (
    kind: CourseFunnelStep["kind"],
    label: string,
    n: number,
    key: string,
    lessonId: string | null = null,
  ) => {
    const before = steps.at(-1)?.people;
    steps.push({
      kind,
      lessonId,
      label,
      people: n,
      share: ratio(n, count),
      dropped: before === undefined ? 0 : Math.max(0, before - n),
      stopped: stops.get(key)?.stopped ?? 0,
      left: stops.get(key)?.left ?? 0,
    });
  };
  step("enrolled", "Enrolled", count, "enrolled");
  step("started", "Started", Number(totals?.started ?? 0), "started");
  for (const lesson of input.lessons)
    step(
      "lesson",
      lesson.title,
      done.get(lesson.id) ?? 0,
      `lesson:${lesson.id}`,
      lesson.id,
    );
  const completed = Number(totals?.completed ?? 0);
  step("completed", "Completed", completed, "completed");

  const students = { plan: 0, free: 0, email: 0, admin: 0, purchase: 0 };
  for (const row of sources.rows) {
    const source = row.source === "bundle" ? "purchase" : row.source;
    if (source in students)
      students[source as keyof typeof students] += Number(row.n ?? 0);
  }

  const inWindow = (at: Date) => !since || at >= since;
  const started = money.subscriptions.filter((each) => inWindow(each.at));
  const mrr = new Map<string, number>();
  for (const each of started)
    mrr.set(each.currency, (mrr.get(each.currency) ?? 0) + each.amount);
  const sold = money.sales.filter((sale) => inWindow(sale.paidAt));
  const amounts = new Map<string, CourseSalesAmount>();
  for (const sale of sold) {
    const row = amounts.get(sale.currency) ?? {
      currency: sale.currency,
      paid: 0,
      refunded: 0,
      net: 0,
    };
    row.paid += sale.paid;
    row.refunded += sale.refunded;
    row.net = row.paid - row.refunded;
    amounts.set(sale.currency, row);
  }
  return {
    courseId: input.courseId,
    days: input.days,
    since: since?.toISOString() ?? null,
    steps,
    dropOff: funnelDropOff(steps),
    completion: ratio(completed, count),
    certificates: Number(totals?.certificates ?? 0),
    revenue: {
      subscriptions: started.length,
      trials: started.filter((each) => each.trial).length,
      mrr: [...mrr.entries()]
        .map(([currency, amount]) => ({ currency, amount: Math.round(amount) }))
        .filter((entry) => entry.amount > 0)
        .sort((a, b) => b.amount - a.amount),
      cancelled: started.filter((each) => each.subscription?.cancelledAt)
        .length,
      renewed: started.filter((each) => each.subscription?.renewed).length,
      unlinked: started.filter((each) => !each.subscription).length,
      store: {
        orders: sold.length,
        refunded: sold.filter((sale) => sale.refunded > 0).length,
        amounts: [...amounts.values()].sort((a, b) => b.net - a.net),
      },
      students,
    },
  };
}

/** A row of the course's revenue CSV. */
export type CourseRevenueRow = {
  date: Date;
  kind: CourseRevenueRowKind;
  item: string;
  amount: number;
  currency: string;
  reached: string;
};

const kindOrder: Record<CourseRevenueRowKind, number> = {
  subscription: 0,
  trial: 0,
  sale: 0,
  cancellation: 1,
  refund: 1,
};

const planLabel = (plan: string | null) =>
  plan
    ? ((plans as Record<string, { name: string } | undefined>)[plan]?.name ??
      plan)
    : "";

/**
 * The course's revenue, a row per subscription started, store sale, refund
 * and cancellation: the subscriptions and sales started in the window, with
 * their cancellations and refunds. Who it was is only how far they got in
 * the course: no names or email addresses.
 */
export async function revenueRowsOf(
  db: Database,
  input: FunnelInput,
): Promise<CourseRevenueRow[]> {
  const since = windowStart(input.days, input.now);
  const inWindow = (at: Date) => !since || at >= since;
  const money = await moneyOf(db, input, { since, followed: false });
  const subscriptions = money.subscriptions.filter((each) => inWindow(each.at));
  const sales = money.sales.filter((sale) => inWindow(sale.paidAt));
  const buyers = [
    ...new Set(
      [...subscriptions, ...sales].flatMap((each) =>
        each.userId ? [each.userId] : [],
      ),
    ),
  ];
  // How far each buyer got, over every enrolment of theirs in the course.
  const reached = buyers.length
    ? await db.execute<{ user_id: string; step: string }>(sql`
        with people as (
          select e.id, e.user_id, e.last_lesson_id
          from course_enrolments e
          where e.course_id = ${input.courseId}
            and ${anyOf(sql`e.user_id`, buyers)}
        )
        ${reachedOf(
          input.courseId,
          input.lessons,
          finishedOf(input.courseId, input.lessons),
        )}`)
    : { rows: [] };
  const rank = (step: string) => {
    if (step === "completed") return input.lessons.length + 2;
    if (step === "started") return 1;
    if (step === "enrolled") return 0;
    const at = input.lessons.findIndex((each) => `lesson:${each.id}` === step);
    return at + 2;
  };
  const furthest = new Map<string, string>();
  for (const row of reached.rows) {
    const had = furthest.get(row.user_id);
    if (had === undefined || rank(row.step) > rank(had))
      furthest.set(row.user_id, row.step);
  }
  const label = (userId: string | null) => {
    if (!userId) return reachedLabels.unknown;
    const step = furthest.get(userId);
    if (!step) return reachedLabels.none;
    if (step === "completed") return "Completed";
    if (step === "started") return "Started";
    if (step === "enrolled") return "Enrolled";
    return (
      input.lessons.find((each) => `lesson:${each.id}` === step)?.title ??
      "Started"
    );
  };

  const rows: CourseRevenueRow[] = [];
  for (const each of subscriptions) {
    const base = {
      item: planLabel(each.plan),
      amount: Math.round(each.amount),
      currency: each.currency,
      reached: label(each.userId),
    };
    rows.push({
      ...base,
      date: each.at,
      kind: each.trial ? "trial" : "subscription",
    });
    if (each.subscription?.cancelledAt)
      rows.push({
        ...base,
        date: each.subscription.cancelledAt,
        kind: "cancellation",
      });
  }
  for (const sale of sales) {
    const base = {
      item: sale.title,
      currency: sale.currency,
      reached: label(sale.userId),
    };
    rows.push({ ...base, date: sale.paidAt, kind: "sale", amount: sale.paid });
    if (sale.refunded > 0)
      rows.push({
        ...base,
        date: sale.refundedAt ?? sale.paidAt,
        kind: "refund",
        amount: sale.refunded,
      });
  }
  return rows.sort(
    (a, b) =>
      a.date.getTime() - b.date.getTime() ||
      kindOrder[a.kind] - kindOrder[b.kind],
  );
}

/** The CSV's file name. */
export const revenueFileName = (slug: string, days: number | null) =>
  `course-revenue-${slug}${days ? `-${days}d` : ""}.csv`;
