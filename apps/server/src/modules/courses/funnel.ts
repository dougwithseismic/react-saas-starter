/*
 * A course's completion funnel and revenue (PRD 99, part B2), for its
 * Analytics tab and the course_funnel agent tool. Read only.
 *
 * The funnel follows the people who enrolled in the window (the team,
 * admins and viewers, left out): how many opened a lesson, how many
 * completed each published lesson (the first time counts, even if it was
 * unticked since), and how many finished: completed every lesson published
 * now, by the same rule, so a lesson added later counts against everyone
 * until they've done it (what earns a certificate, too). Each step says
 * how many fewer got that far than the step before; the lesson with the
 * biggest drop is where most people stop.
 *
 * Revenue is only what the product records about this course: the
 * subscriptions its offer started (the paywall's checkout on the course's
 * page or a lesson's sends paywall_converted, with the new monthly revenue,
 * from Stripe's webhook), and how the people enrolled got in (a plan that
 * includes it, free, the email list, an admin). A plan pays for everything
 * it includes, so none of it is put on one course; the course's own store
 * sales (part C1) aren't counted here yet: they're in the store's orders.
 * Windows start at the window's first UTC day, as Admin → Analytics counts
 * them.
 */
import {
  type CourseFunnel,
  type CourseFunnelStep,
  coursePath,
  funnelDropOff,
  planCurrency,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { windowDays } from "../analytics/metrics.js";

const ratio = (part: number, whole: number) => (whole ? part / whole : 0);
const like = (value: string) => value.replace(/[\\%_]/g, "\\$&");

export async function funnelOf(
  db: Database,
  input: {
    courseId: string;
    slug: string;
    // The published lessons, in order.
    lessons: readonly { id: string; title: string }[];
    days: number | null;
    now: Date;
  },
): Promise<CourseFunnel> {
  const since = input.days
    ? new Date(`${windowDays(input.days, input.now)[0]}T00:00:00Z`)
    : null;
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
  const path = coursePath(input.slug);
  // Finished: a first completion of every lesson published now.
  const lessonIds = input.lessons.map((lesson) => lesson.id);
  const finished = lessonIds.length
    ? sql`(
        select count(distinct cp.lesson_id) from course_progress cp
        where cp.course_id = ${input.courseId} and cp.user_id = p.user_id
          and cp.first_completed_at is not null
          and cp.lesson_id in (${sql.join(
            lessonIds.map((id) => sql`${id}`),
            sql`, `,
          )})
      ) = ${lessonIds.length}`
    : sql`false`;
  const [people, lessons, sources, revenue] = await Promise.all([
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
    db.execute<{
      currency: string | null;
      trial: boolean;
      n: unknown;
      amount: unknown;
    }>(sql`
      select properties ->> 'currency' as currency,
        coalesce(properties ->> 'trial' = 'true', false) as trial,
        count(*) as n,
        coalesce(sum(case when jsonb_typeof(properties -> 'amount') = 'number'
          then (properties ->> 'amount')::numeric else 0 end), 0) as amount
      from analytics_events
      where name = 'paywall_converted'
        -- Subscriptions only: a paywall's store sale (plan "product") isn't.
        and properties ->> 'plan' is distinct from 'product'
        and (coalesce(path, properties ->> 'path') = ${path}
          or coalesce(path, properties ->> 'path') like ${`${like(path)}/%`})
        ${since ? sql`and occurred_at >= ${since}` : sql``}
      group by 1, 2`),
  ]);
  const totals = people.rows[0];
  const count = Number(totals?.enrolled ?? 0);
  const done = new Map(
    lessons.rows.map((row) => [row.lesson_id, Number(row.n ?? 0)]),
  );
  const steps: CourseFunnelStep[] = [];
  const step = (
    kind: CourseFunnelStep["kind"],
    label: string,
    n: number,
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
    });
  };
  step("enrolled", "Enrolled", count);
  step("started", "Started", Number(totals?.started ?? 0));
  for (const lesson of input.lessons)
    step("lesson", lesson.title, done.get(lesson.id) ?? 0, lesson.id);
  const completed = Number(totals?.completed ?? 0);
  step("completed", "Completed", completed);

  const students = { plan: 0, free: 0, email: 0, admin: 0, purchase: 0 };
  for (const row of sources.rows) {
    const source = row.source === "bundle" ? "purchase" : row.source;
    if (source in students)
      students[source as keyof typeof students] += Number(row.n ?? 0);
  }
  let subscriptions = 0;
  let trials = 0;
  const mrr = new Map<string, number>();
  for (const row of revenue.rows) {
    const n = Number(row.n ?? 0);
    subscriptions += n;
    if (row.trial) trials += n;
    const currency = row.currency ?? planCurrency.toLowerCase();
    mrr.set(currency, (mrr.get(currency) ?? 0) + Number(row.amount ?? 0));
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
      subscriptions,
      trials,
      mrr: [...mrr.entries()]
        .map(([currency, amount]) => ({ currency, amount: Math.round(amount) }))
        .filter((entry) => entry.amount > 0)
        .sort((a, b) => b.amount - a.amount),
      students,
    },
  };
}
