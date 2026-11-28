import {
  type AnalyticsConversion,
  type AnalyticsOverview,
  type AnalyticsWindow,
  analyticsEventDefinition,
  analyticsEvents,
  analyticsLimits,
  type EventGoal,
  type GoalStep,
} from "@repo/contracts";
import { type Database, type SQL, sql } from "@repo/db";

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
    const column = field === "path" ? sql`e.path` : sql`e.properties->>'href'`;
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

export function createMetrics(
  db: Database,
  now: () => Date = () => new Date(),
) {
  async function rows<T extends Row>(query: SQL) {
    const result = await db.execute<T>(query);
    return result.rows;
  }

  return {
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
          rows<{
            name: string;
            count: unknown;
            visitors: unknown;
            last_seen_at: Date | string | null;
          }>(sql`
            select name, count(*) as count,
              count(distinct coalesce(visitor_id, 'user:' || user_id)) as visitors,
              max(occurred_at) as last_seen_at
            from analytics_events
            where occurred_at >= ${since}
            group by name`),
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
