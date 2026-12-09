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
 *   it started on, in any language and under the course's former slugs
 *   (its lessons' old addresses). Of those, billing says which were
 *   cancelled and which renewed at least once.
 * - the course sold alone in the store (PRD 99, part C1): its share of
 *   each paid order, less what came back of it, as Admin → Analytics →
 *   Revenue splits an order (`orderSplit`).
 * - how the people enrolled got in (a plan that includes it, free, the
 *   email list, an admin, a purchase).
 * A plan pays for everything it includes, so none of it is put on one
 * course. Windows start at the window's first UTC day, as Admin →
 * Analytics counts them; subscriptions and sales are those started in the
 * window, with their cancellations and refunds whenever they came.
 */
import {
  type CourseFunnel,
  type CourseFunnelStep,
  type CourseRevenueRowKind,
  type CourseSalesAmount,
  funnelDropOff,
  lessonAddress,
  planCurrency,
  plans,
  reachedLabels,
} from "@repo/contracts";
import { type Database, type SQL, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";
import { orderSplit } from "../analytics/mrr.js";
import { courseAddressPattern } from "../paywalls/attribution.js";

const ratio = (part: number, whole: number) => (whole ? part / whole : 0);
const int = (value: unknown) => Math.round(Number(value ?? 0)) || 0;
const date = (value: unknown) =>
  value === null || value === undefined
    ? null
    : new Date(value as string | Date);
const hour = 3_600_000;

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
  amount: number;
  trial: boolean;
  // Null when the event doesn't say which subscription (before PRD 135),
  // or billing doesn't have it.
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

/**
 * Whether a subscription renewed at least once: its current period, if
 * paid (or else the one before), started after its first paid one, which
 * starts when it was first heard of or, after a trial, when that ended.
 */
function renewedOf(row: {
  first_at: unknown;
  trial_end: unknown;
  current_period_start: unknown;
  payment_failed_at: unknown;
  price_interval: string | null;
  price_interval_count: unknown;
}) {
  const first = date(row.first_at);
  let start = date(row.current_period_start);
  if (!first || !start) return false;
  const trialEnd = date(row.trial_end);
  const firstPaid = trialEnd && trialEnd > first ? trialEnd : first;
  const failed = date(row.payment_failed_at);
  if (failed && failed >= start)
    start = periodBack(
      start,
      row.price_interval,
      Math.max(1, int(row.price_interval_count)),
    );
  return !!start && start.getTime() > firstPaid.getTime() + hour;
}

/**
 * The slugs a course's revenue may be recorded under: its own, and the
 * ones it had before, from its lessons' old addresses (a new address
 * moves them and each keeps its old one), unless another course has it.
 */
async function slugsOf(db: Database, courseId: string, slug: string) {
  const rows = await db.execute<{ from_path: string; taken: boolean }>(sql`
    select distinct r.from_path,
      exists (
        select 1 from courses c
        where c.slug = split_part(r.from_path, '/', 3)
      ) as taken
    from page_redirects r
    join course_lessons l on l.page_id = r.page_id
    where l.course_id = ${courseId}`);
  const slugs = new Set([slug]);
  for (const row of rows.rows) {
    const old = lessonAddress(row.from_path.slice(1))?.course;
    if (old && !row.taken) slugs.add(old);
  }
  return [...slugs];
}

/**
 * Every subscription the course's offer started and every paid store order
 * the course was sold alone in, oldest first, the team's left out.
 */
async function moneyOf(db: Database, courseId: string, slug: string) {
  const pattern = courseAddressPattern(await slugsOf(db, courseId, slug));
  const [conversions, orders] = await Promise.all([
    db.execute<{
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
      first_at: unknown;
    }>(sql`
      select e.user_id, e.occurred_at,
        e.properties ->> 'plan' as plan,
        e.properties ->> 'currency' as currency,
        coalesce(e.properties ->> 'trial' = 'true', false) as trial,
        case when jsonb_typeof(e.properties -> 'amount') = 'number'
          then (e.properties ->> 'amount')::numeric else 0 end as amount,
        s.id as subscription, s.status, s.canceled_at, s.ended_at,
        s.cancel_at_period_end, s.cancel_at, s.updated_at, s.trial_end,
        s.current_period_start, s.payment_failed_at, s.price_interval,
        s.price_interval_count,
        coalesce((
          select min(c.at) from subscription_changes c
          where c.subscription_id = s.id
        ), s.created_at) as first_at
      from analytics_events e
      left join "user" u on u.id = e.user_id
      left join subscriptions s on s.id = e.properties ->> 'subscription'
      where e.name = 'paywall_converted'
        -- Subscriptions only: a paywall's store sale (plan "product") isn't.
        and e.properties ->> 'plan' is distinct from 'product'
        -- The course's by its id or, recorded before the id was kept, by
        -- the address it started on.
        and (e.properties ->> 'course' = ${courseId}
          or (e.properties ->> 'course' is null
            and coalesce(e.path, e.properties ->> 'path') ~* ${pattern}))
        and coalesce(u.role, '') not in ('admin', 'viewer')
      order by e.occurred_at`),
    db.execute<{
      user_id: string | null;
      currency: string;
      total: unknown;
      subtotal: unknown;
      shipping: unknown;
      amount_refunded: unknown;
      paid_at: unknown;
      refunded_at: unknown;
      sold: unknown;
      revoked: boolean | null;
      title: string | null;
    }>(sql`
      select o.user_id, o.currency, o.total, o.subtotal, o.shipping,
        o.amount_refunded, o.paid_at, o.refunded_at,
        c.sold, c.revoked, c.title
      from store_orders o
      left join "user" u on u.id = o.user_id
      join lateral (
        select sum(i.unit_price * i.quantity) as sold,
          bool_and(i.revoked_at is not null) as revoked,
          min(i.title) as title
        from store_order_items i
        where i.order_id = o.id and i.kind = 'course'
          and i.course_id = ${courseId} and i.bundle_line_id is null
      ) c on c.sold is not null
      where o.status in ('paid', 'partially_refunded', 'refunded')
        and o.paid_at is not null
        and coalesce(u.role, '') not in ('admin', 'viewer')
      order by o.paid_at`),
  ]);
  const subscriptions: Conversion[] = conversions.rows.map((row) => {
    const ends = row.cancel_at_period_end || row.cancel_at !== null;
    const cancelledAt = row.subscription
      ? (date(row.canceled_at) ??
        date(row.ended_at) ??
        (row.status === "canceled" || ends ? date(row.updated_at) : null))
      : null;
    return {
      at: date(row.occurred_at) ?? new Date(0),
      userId: row.user_id,
      plan: row.plan,
      currency: (row.currency ?? planCurrency).toLowerCase(),
      amount: Number(row.amount ?? 0),
      trial: row.trial === true,
      subscription: row.subscription
        ? { cancelledAt, renewed: renewedOf(row) }
        : null,
    };
  });
  const sales: Sale[] = orders.rows.map((row) => {
    const order = {
      total: int(row.total),
      subtotal: int(row.subtotal),
      shipping: int(row.shipping),
      amountRefunded: int(row.amount_refunded),
    };
    const course = { sold: int(row.sold), revoked: row.revoked === true };
    // The course's share of what was paid, and of that what's kept:
    // refunds come off the rest of the order first, unless the course
    // itself was taken back.
    const paid = orderSplit({ ...order, amountRefunded: 0 }, course).courses;
    const kept = orderSplit(order, course).courses;
    return {
      paidAt: date(row.paid_at) ?? new Date(0),
      refundedAt: date(row.refunded_at),
      userId: row.user_id,
      title: row.title ?? "",
      currency: row.currency.toLowerCase(),
      paid,
      refunded: Math.max(0, paid - kept),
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

const inList = (column: SQL, ids: readonly string[]) =>
  ids.length
    ? sql`${column} in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql`false`;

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
  const money = await moneyOf(db, input.courseId, input.slug);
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
        count(*) filter (where ${inList(sql`user_id`, leavers)}) as gone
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
  const money = await moneyOf(db, input.courseId, input.slug);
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
            and ${inList(sql`e.user_id`, buyers)}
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
