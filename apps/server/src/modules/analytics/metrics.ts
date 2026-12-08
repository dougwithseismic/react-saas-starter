import {
  type AnalyticsContent,
  type AnalyticsConversion,
  type AnalyticsOverview,
  type AnalyticsWindow,
  analyticsEventDefinition,
  analyticsEvents,
  analyticsLimits,
  type ContentPage,
  contentLimits,
  type EventGoal,
  funnelStepEvents,
  type GoalStep,
  nextStepEvents,
  notFoundSlug,
  pagePath,
  reservedPaths,
  sitePartSlugs,
} from "@repo/contracts";
import { type Database, not, type SQL, sql } from "@repo/db";
import { overlayPages } from "../overlays/site.js";
import { type LiveInput, liveReport } from "./live.js";
import { type RevenueInput, revenueReport } from "./revenue.js";
import { storeFunnel } from "./store-funnel.js";

// Traffic, sessions, bounces and conversions, computed in SQL over UTC days
// (PRD 31). A session is engaged with two or more page views, a page_engaged
// or any other event; a bounce is a session that isn't (GA4's rule).

const dayMs = 24 * 60 * 60 * 1000;

/** The UTC days of a window ending today, oldest first. */
export function windowDays(days: number, now = new Date()) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return Array.from({ length: days }, (_, index) =>
    new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
  );
}

const ratio = (part: number, whole: number) => (whole ? part / whole : 0);
const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

/**
 * The SQL test that event alias `e` satisfies a goal step: the event's name,
 * and its path or address when the step narrows it.
 */
export function stepCondition(step: GoalStep): SQL {
  const parts: SQL[] = [sql`e.name = ${step.name}`];
  const field = analyticsEventDefinition(step.name)?.goalFilter;
  if (step.filter && field) {
    // "path" narrows by the page; any other filter names the property.
    const column =
      field === "path" ? sql`e.path` : sql`e.properties->>${field}`;
    parts.push(
      step.filter.op === "equals"
        ? sql`${column} = ${step.filter.value}`
        : sql`${column} like ${`${escapeLike(step.filter.value)}%`}`,
    );
  }
  return sql.join(parts, sql` and `);
}

type Row = Record<string, unknown>;
const int = (value: unknown) => Number(value ?? 0);

/** The events `eventCounts` counts: since `since`, before `until`, by name. */
function eventsWhere(since: Date, names?: readonly string[], until?: Date) {
  const only = names?.length
    ? sql`and name in (${sql.join(
        names.map((name) => sql`${name}`),
        sql`, `,
      )})`
    : sql``;
  const before = until ? sql`and occurred_at < ${until}` : sql``;
  return sql`occurred_at >= ${since} ${before} ${only}`;
}

/**
 * Each event's count, distinct visitors and last time since `since` (and
 * before `until`), for every name or only `names`: the events table in
 * Admin → Analytics, and Admin → Overview's sign-ups today (PRD 141), so
 * the two always agree.
 */
export async function eventCounts(
  db: Database,
  since: Date,
  names?: readonly string[],
  until?: Date,
) {
  const result = await db.execute<{
    name: string;
    count: unknown;
    visitors: unknown;
    last_seen_at: Date | string | null;
  }>(sql`
    select name, count(*) as count,
      count(distinct coalesce(visitor_id, 'user:' || user_id)) as visitors,
      max(occurred_at) as last_seen_at
    from analytics_events
    where ${eventsWhere(since, names, until)}
    group by name`);
  return result.rows;
}

/**
 * `eventCounts`' count of `names` hour by hour from `since`: hour 0 starts
 * at `since`. Hours with none are left out.
 */
export async function eventCountsByHour(
  db: Database,
  since: Date,
  names: readonly string[],
) {
  const result = await db.execute<{ hour: unknown; count: unknown }>(sql`
    select floor(extract(epoch from (occurred_at - ${since}::timestamptz))
        / 3600)::int as hour,
      count(*) as count
    from analytics_events
    where ${eventsWhere(since, names)}
    group by 1`);
  return result.rows.map((row) => ({
    hour: int(row.hour),
    count: int(row.count),
  }));
}

export function createMetrics(
  db: Database,
  now: () => Date = () => new Date(),
  // Whether Stripe's keys are set: Revenue says so when they aren't.
  billing: () => boolean = () => false,
) {
  async function rows<T extends Row>(query: SQL) {
    const result = await db.execute<T>(query);
    return result.rows;
  }

  return {
    /** The content report and funnel (PRD 38). */
    content: (input: { days: AnalyticsWindow; page?: string | null }) =>
      contentReport(db, input, now()),
    /** The store's funnel (PRD 93, part C). */
    store: (days: AnalyticsWindow) => storeFunnel(db, days, now()),
    /** Who's on the site now, and today so far (PRD 141). */
    live: (input: Omit<LiveInput, "now">) =>
      liveReport(db, { ...input, now: now() }),
    /** MRR, its movements and what else was paid (PRD 127). */
    revenue: (input: Omit<RevenueInput, "now" | "billing">) =>
      revenueReport(db, { ...input, now: now(), billing: billing() }),
    async overview(days: AnalyticsWindow): Promise<AnalyticsOverview> {
      const range = windowDays(days, now());
      const since = new Date(`${range[0]}T00:00:00Z`);
      const sessions = sql`
        select
          session_id,
          min(visitor_id) as visitor_id,
          count(*) filter (where name = 'page_viewed') as views,
          count(*) filter (where name <> 'page_viewed') as others,
          to_char(min(occurred_at) at time zone 'UTC', 'YYYY-MM-DD') as day,
          (array_agg(path order by occurred_at)
            filter (where name = 'page_viewed'))[1] as entry,
          (array_agg(referrer order by occurred_at)
            filter (where name = 'page_viewed'))[1] as referrer
        from analytics_events
        where source = 'client' and session_id is not null
          and occurred_at >= ${since}
        group by session_id`;
      const bounced = sql`(s.views <= 1 and s.others = 0)`;
      const [totals, sessionDays, viewDays, pages, referrers, events] =
        await Promise.all([
          rows<{
            visitors: unknown;
            page_views: unknown;
            events: unknown;
          }>(sql`
            select
              count(distinct visitor_id) filter (where name = 'page_viewed')
                as visitors,
              count(*) filter (where name = 'page_viewed') as page_views,
              count(*) as events
            from analytics_events
            where occurred_at >= ${since}`),
          rows<{ day: string; sessions: unknown; bounces: unknown }>(sql`
            select s.day, count(*) as sessions,
              count(*) filter (where ${bounced}) as bounces
            from (${sessions}) s
            where s.views > 0
            group by s.day`),
          rows<{ day: string; visitors: unknown; page_views: unknown }>(sql`
            select to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD') as day,
              count(distinct visitor_id) as visitors, count(*) as page_views
            from analytics_events
            where name = 'page_viewed' and occurred_at >= ${since}
            group by 1`),
          rows<{
            path: string;
            views: unknown;
            visitors: unknown;
            entrances: unknown;
            bounces: unknown;
          }>(sql`
            with s as (${sessions}),
            entries as (
              select s.entry as path, count(*) as entrances,
                count(*) filter (where ${bounced}) as bounces
              from s where s.views > 0 and s.entry is not null
              group by s.entry
            )
            select v.path, v.views, v.visitors,
              coalesce(entries.entrances, 0) as entrances,
              coalesce(entries.bounces, 0) as bounces
            from (
              select path, count(*) as views,
                count(distinct visitor_id) as visitors
              from analytics_events
              where name = 'page_viewed' and path is not null
                and occurred_at >= ${since}
              group by path
            ) v
            left join entries on entries.path = v.path
            order by v.views desc, v.path
            limit 25`),
          rows<{ host: string; sessions: unknown }>(sql`
            select s.referrer as host, count(*) as sessions
            from (${sessions}) s
            where s.views > 0 and s.referrer is not null
            group by s.referrer
            order by 2 desc, 1
            limit 10`),
          eventCounts(db, since),
        ]);

      const byDay = new Map(
        range.map((day) => [
          day,
          {
            day,
            visitors: 0,
            sessions: 0,
            pageViews: 0,
            bounces: 0,
          },
        ]),
      );
      for (const row of sessionDays) {
        const entry = byDay.get(row.day);
        if (!entry) continue;
        entry.sessions = int(row.sessions);
        entry.bounces = int(row.bounces);
      }
      for (const row of viewDays) {
        const entry = byDay.get(row.day);
        if (!entry) continue;
        entry.visitors = int(row.visitors);
        entry.pageViews = int(row.page_views);
      }
      const sessionCount = sessionDays.reduce(
        (sum, row) => sum + int(row.sessions),
        0,
      );
      const bounceCount = sessionDays.reduce(
        (sum, row) => sum + int(row.bounces),
        0,
      );
      const total = totals[0];
      const pageViews = int(total?.page_views);
      const seen = new Map(events.map((row) => [row.name, row]));
      return {
        days,
        totals: {
          visitors: int(total?.visitors),
          sessions: sessionCount,
          pageViews,
          bounces: bounceCount,
          bounceRate: ratio(bounceCount, sessionCount),
          pagesPerSession: ratio(pageViews, sessionCount),
          events: int(total?.events),
        },
        daily: [...byDay.values()],
        pages: pages.map((row) => ({
          path: row.path,
          views: int(row.views),
          visitors: int(row.visitors),
          entrances: int(row.entrances),
          bounceRate: ratio(int(row.bounces), int(row.entrances)),
        })),
        referrers: referrers.map((row) => ({
          host: row.host,
          sessions: int(row.sessions),
        })),
        events: Object.keys(analyticsEvents)
          .map((name) => {
            const row = seen.get(name);
            return {
              name,
              count: int(row?.count),
              visitors: int(row?.visitors),
              lastSeenAt: row?.last_seen_at
                ? new Date(row.last_seen_at).toISOString()
                : null,
            };
          })
          .sort((a, b) => b.count - a.count),
      };
    },

    /**
     * Of the visitors who viewed `path` in the window, how many reached the
     * goal at or after their first view. A visitor's own events count, and
     * so do server events of the accounts that visitor signed in as.
     */
    async conversion(input: {
      path: string;
      goal: EventGoal;
      days: number;
    }): Promise<AnalyticsConversion> {
      const range = windowDays(input.days, now());
      const since = new Date(`${range[0]}T00:00:00Z`);
      const reached = input.goal.events.map(
        (step) => sql`exists (
          select 1 from analytics_events e
          where ${stepCondition(step)}
            and e.occurred_at >= v.first_at
            and (e.visitor_id = v.visitor_id or e.user_id in (
              select l.user_id from linked l where l.visitor_id = v.visitor_id
            ))
        )`,
      );
      const goal = sql.join(
        reached,
        input.goal.match === "all" ? sql` and ` : sql` or `,
      );
      const [row] = await rows<{ visitors: unknown; converted: unknown }>(sql`
        with viewers as (
          select visitor_id, min(occurred_at) as first_at
          from analytics_events
          where name = 'page_viewed' and path = ${input.path}
            and visitor_id is not null and occurred_at >= ${since}
          group by visitor_id
        ),
        linked as (
          select distinct a.visitor_id, a.user_id
          from analytics_events a
          join viewers on viewers.visitor_id = a.visitor_id
          where a.user_id is not null
        )
        select count(*) as visitors,
          count(*) filter (where ${goal}) as converted
        from viewers v`);
      const visitors = int(row?.visitors);
      const converted = int(row?.converted);
      return {
        path: input.path,
        days: input.days,
        visitors,
        converted,
        rate: ratio(converted, visitors),
        visitorsPerDay: visitors / input.days,
        reliable: visitors >= analyticsLimits.baselineMinVisitors,
      };
    },
  };
}
export type Metrics = ReturnType<typeof createMetrics>;

// The app's own addresses: signed-in screens and auth steps, not content.
// The tools, the answers library and its authors and topics are content,
// and so are the store's products and categories (PRD 93) and the
// glossary (PRD 96).
const appSegments = new Set<string>(
  reservedPaths.filter(
    (segment) =>
      ![
        "tools",
        "answers",
        "authors",
        "topics",
        "products",
        "shop",
        "glossary",
      ].includes(segment),
  ),
);
/** Whether a path is one of the app's own screens rather than content. */
export function isAppPath(path: string) {
  return appSegments.has(path.split("/")[1] ?? "");
}

const list = (names: readonly string[]) =>
  sql.join(
    names.map((name) => sql`${name}`),
    sql`, `,
  );
const iso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/**
 * The content report (PRD 38): for each page, the strangers who first landed
 * on it, the sessions that viewed it, went on from it or left from it, and the
 * sign-ups and paying organisations it brought in. Published pages and answers
 * are listed even without visits, so stale and unread content shows too.
 */
export async function contentReport(
  db: Database,
  input: { days: AnalyticsWindow; page?: string | null },
  now = new Date(),
): Promise<AnalyticsContent> {
  const range = windowDays(input.days, now);
  const since = new Date(`${range[0]}T00:00:00Z`);
  // The window before this one, for pages whose arrivals are falling.
  const earlier = new Date(since.getTime() - input.days * dayMs);
  const page = input.page ?? null;
  const run = async <T extends Row>(query: SQL) =>
    (await db.execute<T>(query)).rows;
  const tookStep = sql`exists (
    select 1 from analytics_events e
    where e.visitor_id = f.visitor_id and e.occurred_at >= f.first_seen_at
      and e.name in (${list(funnelStepEvents)})
  )`;
  const [funnel, touches, sessions, inventory] = await Promise.all([
    run<{
      landed: unknown;
      took_step: unknown;
      signed_up: unknown;
      paid: unknown;
      after_step: unknown;
      without_step: unknown;
    }>(sql`
      select count(*) as landed,
        count(*) filter (where s.took) as took_step,
        count(*) filter (where s.user_id is not null) as signed_up,
        count(*) filter (where s.organization_id is not null) as paid,
        count(*) filter (where s.took and s.user_id is not null) as after_step,
        count(*) filter (where not s.took and s.user_id is not null)
          as without_step
      from (
        select f.user_id, f.organization_id, ${tookStep} as took
        from first_touches f
        where f.first_seen_at >= ${since}
          ${page ? sql`and f.landing_path = ${page}` : sql``}
      ) s`),
    run<{
      path: string;
      new_visitors: unknown;
      earlier_visitors: unknown;
      sign_ups: unknown;
      paid: unknown;
    }>(sql`
      select landing_path as path,
        count(*) filter (where first_seen_at >= ${since}) as new_visitors,
        count(*) filter (where first_seen_at >= ${earlier}
          and first_seen_at < ${since}) as earlier_visitors,
        count(*) filter (where signed_up_at >= ${since}) as sign_ups,
        count(*) filter (where paid_at >= ${since}) as paid
      from first_touches
      where first_seen_at >= ${earlier} or signed_up_at >= ${since}
        or paid_at >= ${since}
      group by landing_path`),
    run<{
      path: string;
      sessions: unknown;
      next_steps: unknown;
      exits: unknown;
    }>(sql`
      with e as (
        select session_id, name, path, properties, occurred_at
        from analytics_events
        where source = 'client' and session_id is not null
          and path is not null and occurred_at >= ${since}
      ),
      last_views as (
        select distinct on (session_id) session_id, path
        from e where name = 'page_viewed'
        order by session_id, occurred_at desc
      ),
      views as (
        select path, count(distinct session_id) as sessions
        from e where name = 'page_viewed' group by path
      ),
      steps as (
        select path, count(distinct session_id) as next_steps
        from e
        where name in (${list(nextStepEvents)})
          or (name = 'link_clicked' and properties->>'external' = 'false')
        group by path
      ),
      exits as (
        select path, count(*) as exits from last_views group by path
      )
      select views.path, views.sessions,
        coalesce(steps.next_steps, 0) as next_steps,
        coalesce(exits.exits, 0) as exits
      from views
      left join steps on steps.path = views.path
      left join exits on exits.path = views.path`),
    run<{
      kind: "page" | "answer";
      slug: string;
      title: string;
      updated_at: Date | string | null;
    }>(sql`
      select 'page' as kind, slug, title, published_at as updated_at
      from pages
      where published is not null
        and slug not in (${list([...sitePartSlugs, notFoundSlug])})
        and ${not(overlayPages)}
      union all
      select 'answer' as kind, slug, question as title,
        greatest(published_at, updated_at) as updated_at
      from answers where status = 'published'`),
  ]);

  const rows = new Map<string, ContentPage>();
  const row = (path: string) => {
    let entry = rows.get(path);
    if (!entry) {
      entry = {
        path,
        title: null,
        kind: "other",
        newVisitors: 0,
        earlierVisitors: 0,
        falling: false,
        sessions: 0,
        nextSteps: 0,
        exits: 0,
        signUps: 0,
        paid: 0,
        updatedAt: null,
        staleDays: null,
      };
      rows.set(path, entry);
    }
    return entry;
  };
  for (const item of inventory) {
    const path =
      item.kind === "answer" ? `/answers/${item.slug}` : pagePath(item.slug);
    const entry = row(path);
    entry.title = item.title;
    entry.kind = item.kind;
    entry.updatedAt = iso(item.updated_at);
    const age = item.updated_at
      ? Math.floor(
          (now.getTime() - new Date(item.updated_at).getTime()) / dayMs,
        )
      : null;
    entry.staleDays =
      age !== null && age > contentLimits.staleAfterDays ? age : null;
  }
  for (const item of touches) {
    if (isAppPath(item.path)) continue;
    const entry = row(item.path);
    entry.newVisitors = int(item.new_visitors);
    entry.earlierVisitors = int(item.earlier_visitors);
    entry.falling =
      entry.earlierVisitors >= contentLimits.fallingFrom &&
      entry.newVisitors <= entry.earlierVisitors * contentLimits.fallingShare;
    entry.signUps = int(item.sign_ups);
    entry.paid = int(item.paid);
  }
  for (const item of sessions) {
    if (isAppPath(item.path)) continue;
    const entry = row(item.path);
    entry.sessions = int(item.sessions);
    entry.nextSteps = int(item.next_steps);
    entry.exits = int(item.exits);
  }
  const pages = [...rows.values()]
    .sort(
      (a, b) =>
        b.paid - a.paid ||
        b.signUps - a.signUps ||
        b.newVisitors - a.newVisitors ||
        b.sessions - a.sessions ||
        a.path.localeCompare(b.path),
    )
    .slice(0, contentLimits.pages);
  const totals = funnel[0];
  return {
    days: input.days,
    page,
    staleAfterDays: contentLimits.staleAfterDays,
    funnel: {
      landed: int(totals?.landed),
      tookStep: int(totals?.took_step),
      signedUp: int(totals?.signed_up),
      paid: int(totals?.paid),
      signedUpAfterStep: int(totals?.after_step),
      signedUpWithoutStep: int(totals?.without_step),
    },
    pages,
  };
}

/**
 * Of these addresses, the ones whose new visitors fell to half the window
 * before or less (the content report's "Falling", PRD 41), over the last
 * `days`. The answers admin flags them beside stale answers (PRD 59).
 */
export async function fallingPaths(
  db: Database,
  paths: readonly string[],
  now = new Date(),
  days = 30,
) {
  if (paths.length === 0) return new Set<string>();
  const since = new Date(now.getTime() - days * dayMs);
  const earlier = new Date(since.getTime() - days * dayMs);
  const { rows } = await db.execute<{
    path: string;
    recent: unknown;
    before: unknown;
  }>(sql`
    select landing_path as path,
      count(*) filter (where first_seen_at >= ${since}) as recent,
      count(*) filter (where first_seen_at < ${since}) as before
    from first_touches
    where first_seen_at >= ${earlier} and first_seen_at <= ${now}
      and landing_path in (${list(paths)})
    group by landing_path`);
  return new Set(
    rows
      .filter(
        (row) =>
          int(row.before) >= contentLimits.fallingFrom &&
          int(row.recent) <= int(row.before) * contentLimits.fallingShare,
      )
      .map((row) => row.path),
  );
}
