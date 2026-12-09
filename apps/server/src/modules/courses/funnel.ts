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
 *   whatever its address becomes. One from before that, with neither, is
 *   matched by the address it started on, in any language, while the
 *   course had that address (its current one since it last moved, its
 *   former ones from its lessons' old addresses), so a course that has or
 *   had the same address at another time doesn't share it. Of those,
 *   billing says which were cancelled and which renewed at least once, and
 *   which trials have been paid since (counted at their price now).
 * - the course sold alone in the store (PRD 99, part C1), by its order
 *   lines: its share of each paid order, less what came back of it, shared
 *   out of what `orderSplit` gives the order's courses for Admin →
 *   Analytics → Revenue, so the courses in an order add up to it.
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
} from "@repo/contracts";
import { type Database, type SQL, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";
import { orderSplit } from "../analytics/mrr.js";
import { planName } from "../analytics/revenue.js";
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
  // Its billing period: `intervalCount` of `interval` (1 when unknown).
  interval: string | null;
  intervalCount: number;
  // Its latest switch of billing period (monthly to yearly, say), which
  // starts a new period without a renewal: when, and the period it left.
  switchedAt: Date | null;
  switchedFrom: {
    periodEnd: Date | null;
    interval: string | null;
    intervalCount: number;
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
      facts.switchedFrom.intervalCount,
    );
    if (before && before < switched && after(before, firstPaid)) return true;
  }
  let start = facts.currentPeriodStart;
  if (start && facts.paymentFailedAt && facts.paymentFailedAt >= start)
    start = periodBack(start, facts.interval, facts.intervalCount);
  return after(start, switched && switched > firstPaid ? switched : firstPaid);
}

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
 * One course's share of a paid order and what of it came back: what
 * `orderSplit` (Admin → Analytics → Revenue) says the order's courses were
 * paid and what of that came back, shared out so the courses add up to it.
 * The refund comes off the courses taken back first, then the others; each
 * by its share of their lines. Each course's part is its slice of the
 * running total, so the rounding adds up too.
 */
export function courseSplit(
  order: Parameters<typeof orderSplit>[0],
  courses: OrderCourses,
) {
  if (courses.mine <= 0) return { paid: 0, refunded: 0 };
  const all = orderSplit(order, {
    sold: courses.sold,
    revoked: courses.revokedSold >= courses.sold,
  });
  const slice = (amount: number, whole: number, from: number, to: number) =>
    whole > 0
      ? Math.round((amount * to) / whole) - Math.round((amount * from) / whole)
      : 0;
  const mine = (amount: number, whole: number, offset: number) =>
    slice(amount, whole, offset, offset + courses.mine);
  // The courses taken back first, then the others.
  const paid = mine(
    all.coursesPaid,
    courses.sold,
    (courses.mineRevoked ? 0 : courses.revokedSold) + courses.before,
  );
  const paidRevoked = slice(
    all.coursesPaid,
    courses.sold,
    0,
    courses.revokedSold,
  );
  const offRevoked = Math.min(paidRevoked, all.coursesRefunded);
  const refunded = courses.mineRevoked
    ? mine(offRevoked, courses.revokedSold, courses.before)
    : mine(
        all.coursesRefunded - offRevoked,
        courses.sold - courses.revokedSold,
        courses.before,
      );
  return { paid, refunded: Math.min(paid, Math.max(0, refunded)) };
}

/** An address the course had, and when it had it. */
type Address = { slug: string; from: Date; until: Date | null };

/**
 * The addresses a conversion from before PRD 135 (with neither `course`
 * nor `subscription`) is matched by, each with when the course had it: its
 * own since it last moved, and the ones it had before, from its lessons'
 * old addresses (a new address moves them and each keeps its old one, made
 * when it moved), one after the other from when the course was made. So
 * another course that has one of them now, or had it once, doesn't share
 * what was recorded there.
 */
async function legacyAddresses(db: Database, courseId: string, slug: string) {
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

/** Not the team's own: `u` is the person; admins and viewers are left out. */
const notTeam = sql`coalesce(u.role, '') not in ('admin', 'viewer')`;

/** Which subscriptions and sales a revenue query reads. */
type Scope = {
  courseId: string;
  since: Date | null;
  // The funnel's: also those of the people who enrolled in the window,
  // whenever they bought, for who left.
  followed: boolean;
};

/**
 * A query's rows for the window: those started in it (`at`) and, when
 * `followed`, those of the people who enrolled in it (`person`). Two
 * branches of a union, so each can use its own index.
 */
function scoped(
  scope: Scope,
  query: (window: SQL) => SQL,
  at: SQL,
  person: SQL,
) {
  if (!scope.since) return query(sql``);
  const started = query(sql`and ${at} >= ${scope.since}`);
  if (!scope.followed) return started;
  return sql`${started}
    union
    ${query(sql`and ${person} in (
      select ce.user_id from course_enrolments ce
      where ce.course_id = ${scope.courseId}
        and ce.created_at >= ${scope.since}
    )`)}`;
}

/**
 * Every subscription the course's offer started, oldest first, the team's
 * left out, and what billing says became of it.
 */
async function conversionsOf(
  db: Database,
  input: FunnelInput,
  scope: Scope,
): Promise<Conversion[]> {
  const { courseId, now } = input;
  const byAddress = sql.join(
    (await legacyAddresses(db, courseId, input.slug)).map(
      (address) => sql`(coalesce(e.path, e.properties ->> 'path')
          ~* ${courseAddressPattern([address.slug])}
        and e.occurred_at >= ${address.from}
        ${address.until ? sql`and e.occurred_at <= ${address.until}` : sql``})`,
    ),
    sql` or `,
  );
  const matched = (window: SQL) => sql`
    select e.id, e.user_id, e.occurred_at,
      e.properties ->> 'plan' as plan,
      e.properties ->> 'currency' as currency,
      coalesce(e.properties ->> 'trial' = 'true', false) as trial,
      case when jsonb_typeof(e.properties -> 'amount') = 'number'
        then (e.properties ->> 'amount')::numeric else 0 end as amount,
      e.properties ->> 'subscription' as reference
    from analytics_events e
    left join "user" u on u.id = e.user_id
    where e.name = 'paywall_converted'
      -- Subscriptions only: a paywall's store sale (plan "product") isn't.
      and e.properties ->> 'plan' is distinct from 'product'
      -- The course's by its id or, from before the id was kept (no course
      -- and no subscription), by the address it started on while the
      -- course had it.
      and (e.properties ->> 'course' = ${courseId}
        or (e.properties ->> 'course' is null
          and e.properties ->> 'subscription' is null
          and (${byAddress})))
      and ${notTeam}
      ${window}`;
  // A switch of billing period, as billing records a change.
  const switched = sql`c.previous_interval is not null
    and (c.previous_interval, coalesce(c.previous_interval_count, 1))
      is distinct from (c.interval, coalesce(c.interval_count, 1))`;
  const latest = sql`order by c.at desc, c.recorded_at desc limit 1`;
  const rows = await db.execute<{
    user_id: string | null;
    occurred_at: unknown;
    plan: string | null;
    currency: string | null;
    trial: boolean;
    amount: unknown;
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
        ${scoped(scope, matched, sql`e.occurred_at`, sql`e.user_id`)}
      ),
      -- Billing's record of those subscriptions, read once.
      changes as (
        select c.* from subscription_changes c
        where c.subscription_id in (
          select m.reference from matched m where m.reference is not null
        )
      )
    select m.*,
      s.id as subscription, s.status, s.canceled_at, s.ended_at,
      s.cancel_at_period_end, s.cancel_at, s.updated_at, s.trial_end,
      s.current_period_start, s.payment_failed_at, s.price_interval,
      s.price_interval_count, s.price_amount, s.price_currency, s.quantity,
      coalesce(f.first_at, s.created_at) as first_at,
      l.status as last_status, l.at as last_at,
      w.at as switched_at, w.previous_period_end as switched_from_end,
      w.previous_interval as switched_from_interval,
      w.previous_interval_count as switched_from_count
    from matched m
    left join subscriptions s on s.id = m.reference
    -- When this site first heard of it.
    left join lateral (
      select min(c.at) as first_at from changes c
      where c.subscription_id = m.reference
    ) f on true
    -- Its latest change: for a workspace deleted since, whose row went
    -- with it, whether it was cancelled.
    left join lateral (
      select c.status, c.at from changes c
      where c.subscription_id = m.reference
      ${latest}
    ) l on true
    -- Its latest switch of billing period, and the period it left.
    left join lateral (
      select c.at, c.previous_period_end, c.previous_interval,
        c.previous_interval_count
      from changes c
      where c.subscription_id = m.reference and ${switched}
      ${latest}
    ) w on true
    order by m.occurred_at`);
  return rows.rows.map((row) => {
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
    const intervalCount = int(row.price_interval_count) || 1;
    // A trial that's been paid since: active at a price after its trial
    // ended, or ended well after it with no payment failing since.
    const paidSince =
      row.trial === true &&
      !!row.subscription &&
      int(row.price_amount) > 0 &&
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
            intervalCount,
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
                intervalCount,
                switchedAt: date(row.switched_at),
                switchedFrom: row.switched_at
                  ? {
                      periodEnd: date(row.switched_from_end),
                      interval: row.switched_from_interval,
                      intervalCount: int(row.switched_from_count) || 1,
                    }
                  : null,
              }),
          }
        : null,
    };
  });
}

/**
 * Every paid store order the course was sold alone in, oldest first, the
 * team's left out, with the course's share of it.
 */
async function salesOf(
  db: Database,
  input: FunnelInput,
  scope: Scope,
): Promise<Sale[]> {
  const { courseId } = input;
  // `m` is this course's lines in the order, `l` every course's.
  const orders = (window: SQL) => sql`
    select o.id, o.user_id, o.currency, o.total, o.subtotal, o.shipping,
      o.amount_refunded, o.paid_at, o.refunded_at,
      m.sold as mine, m.revoked as mine_revoked, m.title,
      sum(l.sold) as sold,
      coalesce(sum(l.sold) filter (where l.revoked), 0) as revoked_sold,
      coalesce(sum(l.sold) filter (
        where l.revoked = m.revoked and l.course_id < ${courseId}
      ), 0) as before
    from lines m
    join store_orders o on o.id = m.order_id
    join lines l on l.order_id = m.order_id
    left join "user" u on u.id = o.user_id
    where m.course_id = ${courseId}
      and o.status in ('paid', 'partially_refunded', 'refunded')
      and o.paid_at is not null
      and ${notTeam}
      ${window}
    group by o.id, m.sold, m.revoked, m.title`;
  const rows = await db.execute<{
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
    -- Each course sold alone in the orders this one was, totalled once.
    with lines as (
      select i.order_id, i.course_id,
        sum(i.unit_price * i.quantity) as sold,
        bool_and(i.revoked_at is not null) as revoked,
        min(i.title) as title
      from store_order_items i
      where i.kind = 'course' and i.bundle_line_id is null
        and i.order_id in (
          select x.order_id from store_order_items x
          where x.course_id = ${courseId} and x.kind = 'course'
            and x.bundle_line_id is null
        )
      group by 1, 2
    )
    select * from (
      ${scoped(scope, orders, sql`o.paid_at`, sql`o.user_id`)}
    ) o
    order by o.paid_at`);
  return rows.rows.map((row) => {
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
}

/** Who left: cancelled a subscription the course started, or got a refund. */
function leaversOf(subscriptions: Conversion[], sales: Sale[]) {
  const left = new Set<string>();
  for (const each of subscriptions)
    if (each.userId && each.subscription?.cancelledAt) left.add(each.userId);
  for (const sale of sales)
    if (sale.userId && sale.refunded > 0) left.add(sale.userId);
  return left;
}

/** A step of the funnel, and the key `reachedOf` gives the people at it. */
type Step = {
  key: string;
  kind: CourseFunnelStep["kind"];
  label: string;
  lessonId: string | null;
};

/** The funnel's steps in order: enrolled, started, each lesson, completed. */
function stepsOf(lessons: FunnelInput["lessons"]): Step[] {
  return [
    { key: "enrolled", kind: "enrolled", label: "Enrolled", lessonId: null },
    { key: "started", kind: "started", label: "Started", lessonId: null },
    ...lessons.map(
      (lesson): Step => ({
        key: `lesson:${lesson.id}`,
        kind: "lesson",
        label: lesson.title,
        lessonId: lesson.id,
      }),
    ),
    { key: "completed", kind: "completed", label: "Completed", lessonId: null },
  ];
}

/**
 * Each enrolment in `people` (id, user_id, last_lesson_id) and its furthest
 * step (`stepsOf`'s key): 'completed' (a first completion of every lesson
 * published now), 'lesson:<id>' (the last published lesson, in order,
 * they've completed), 'started' (opened a lesson) or 'enrolled'.
 */
function reachedOf(courseId: string, lessons: FunnelInput["lessons"]) {
  const ids = lessons.map((lesson) => lesson.id);
  const finished = ids.length
    ? sql`(
        select count(distinct cp.lesson_id) from course_progress cp
        where cp.course_id = ${courseId} and cp.user_id = p.user_id
          and cp.first_completed_at is not null
          and ${anyOf(sql`cp.lesson_id`, ids)}
      ) = ${ids.length}`
    : sql`false`;
  const lastLesson = ids.length
    ? sql`(
        select 'lesson:' || o.lesson_id
        from course_progress cp
        join (values ${sql.join(
          ids.map((id, index) => sql`(${id}, ${index}::int)`),
          sql`, `,
        )}) as o(lesson_id, position) on o.lesson_id = cp.lesson_id
        where cp.course_id = ${courseId} and cp.user_id = p.user_id
          and cp.first_completed_at is not null
        order by o.position desc
        limit 1
      )`
    : sql`null`;
  return sql`
    select p.id, p.user_id,
      case when ${finished} then 'completed'
        else coalesce(${lastLesson},
          case when p.last_lesson_id is not null or exists (
            select 1 from course_progress cp
            where cp.course_id = ${courseId} and cp.user_id = p.user_id
          ) then 'started' else 'enrolled' end)
      end as step
    from people p`;
}

export async function funnelOf(
  db: Database,
  input: FunnelInput,
): Promise<CourseFunnel> {
  const since = windowStart(input.days, input.now);
  const scope: Scope = { courseId: input.courseId, since, followed: true };
  // The people followed: enrolled in the window, not the team. An admin
  // or viewer who opens a free course is enrolled as free, so it's their
  // role that leaves them out, as well as a staff enrolment.
  const enrolled = (also: SQL = sql``) => sql`
    select e.id, e.user_id, e.last_lesson_id, e.source
    from course_enrolments e
    join "user" u on u.id = e.user_id
    where e.course_id = ${input.courseId}
      and e.source <> 'staff'
      and ${notTeam}
      ${since ? sql`and e.created_at >= ${since}` : sql``}
      ${also}`;
  const [subscriptions, sales, reached, lessons, sources] = await Promise.all([
    conversionsOf(db, input, scope),
    salesOf(db, input, scope),
    // How many stopped at each step, and the certificates they have.
    db.execute<{ step: string; stopped: unknown; certificates: unknown }>(sql`
      with people as (${enrolled()}),
        reached as (${reachedOf(input.courseId, input.lessons)})
      select r.step, count(*) as stopped, count(c.id) as certificates
      from reached r
      left join course_certificates c on c.enrolment_id = r.id
      group by 1`),
    db.execute<{ lesson_id: string; n: unknown }>(sql`
      with people as (${enrolled()})
      select cp.lesson_id, count(*) as n
      from course_progress cp
      join people p on p.user_id = cp.user_id
      where cp.course_id = ${input.courseId}
        and cp.first_completed_at is not null
      group by 1`),
    db.execute<{ source: string; n: unknown }>(sql`
      with people as (${enrolled()})
      select source, count(*) as n from people group by 1`),
  ]);
  // Where the people who left had stopped: few, so asked once they're known.
  const leavers = [...leaversOf(subscriptions, sales)];
  const gone = leavers.length
    ? await db.execute<{ step: string; n: unknown }>(sql`
        with people as (${enrolled(sql`and ${anyOf(sql`e.user_id`, leavers)}`)}),
          reached as (${reachedOf(input.courseId, input.lessons)})
        select step, count(*) as n from reached group by 1`)
    : { rows: [] };
  const stopped = new Map(
    reached.rows.map((row) => [row.step, int(row.stopped)]),
  );
  const left = new Map(gone.rows.map((row) => [row.step, int(row.n)]));
  const done = new Map(lessons.rows.map((row) => [row.lesson_id, int(row.n)]));
  const count = [...stopped.values()].reduce((sum, n) => sum + n, 0);
  const completed = stopped.get("completed") ?? 0;
  // How many got as far as each step: everyone but those who never
  // started, each lesson's completions, and those who finished.
  const reachedStep = (step: Step) => {
    if (step.kind === "enrolled") return count;
    if (step.kind === "started") return count - (stopped.get("enrolled") ?? 0);
    if (step.kind === "completed") return completed;
    return done.get(step.lessonId ?? "") ?? 0;
  };
  const steps: CourseFunnelStep[] = [];
  for (const step of stepsOf(input.lessons)) {
    const people = reachedStep(step);
    const before = steps.at(-1)?.people;
    steps.push({
      kind: step.kind,
      lessonId: step.lessonId,
      label: step.label,
      people,
      share: ratio(people, count),
      dropped: before === undefined ? 0 : Math.max(0, before - people),
      stopped: stopped.get(step.key) ?? 0,
      left: left.get(step.key) ?? 0,
    });
  }

  const students = { plan: 0, free: 0, email: 0, admin: 0, purchase: 0 };
  for (const row of sources.rows) {
    const source = row.source === "bundle" ? "purchase" : row.source;
    if (source in students)
      students[source as keyof typeof students] += int(row.n);
  }

  // Those started in the window: the rest are the people followed's.
  const inWindow = (at: Date) => !since || at >= since;
  const started = subscriptions.filter((each) => inWindow(each.at));
  const mrr = new Map<string, number>();
  for (const each of started)
    mrr.set(each.currency, (mrr.get(each.currency) ?? 0) + each.amount);
  const sold = sales.filter((sale) => inWindow(sale.paidAt));
  const amounts = new Map<string, { paid: number; refunded: number }>();
  for (const sale of sold) {
    const row = amounts.get(sale.currency) ?? { paid: 0, refunded: 0 };
    row.paid += sale.paid;
    row.refunded += sale.refunded;
    amounts.set(sale.currency, row);
  }
  return {
    courseId: input.courseId,
    days: input.days,
    since: since?.toISOString() ?? null,
    steps,
    dropOff: funnelDropOff(steps),
    completion: ratio(completed, count),
    certificates: [...reached.rows].reduce(
      (sum, row) => sum + int(row.certificates),
      0,
    ),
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
        amounts: [...amounts.entries()]
          .map(
            ([currency, row]): CourseSalesAmount => ({
              currency,
              ...row,
              net: row.paid - row.refunded,
            }),
          )
          .sort((a, b) => b.net - a.net),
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

/** What the CSV says for a buyer not enrolled, and for one not known. */
const reachedLabels = { none: "Not enrolled", unknown: "" } as const;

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
  const scope: Scope = {
    courseId: input.courseId,
    since: windowStart(input.days, input.now),
    followed: false,
  };
  const [subscriptions, sales] = await Promise.all([
    conversionsOf(db, input, scope),
    salesOf(db, input, scope),
  ]);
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
        ${reachedOf(input.courseId, input.lessons)}`)
    : { rows: [] };
  const steps = stepsOf(input.lessons);
  const rank = new Map(steps.map((step, index) => [step.key, index]));
  const furthest = new Map<string, number>();
  for (const row of reached.rows) {
    const at = rank.get(row.step) ?? 0;
    if (at >= (furthest.get(row.user_id) ?? -1)) furthest.set(row.user_id, at);
  }
  const label = (userId: string | null) => {
    if (!userId) return reachedLabels.unknown;
    const at = furthest.get(userId);
    return at === undefined ? reachedLabels.none : (steps[at]?.label ?? "");
  };

  const rows: CourseRevenueRow[] = [];
  for (const each of subscriptions) {
    const base = {
      item: each.plan ? planName(each.plan) : "",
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
