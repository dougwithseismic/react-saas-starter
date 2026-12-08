/*
 * Who's on the site now (PRD 141, part A), for Admin → Live and the Right
 * now strip on Admin → Overview.
 *
 * - Listed: every visitor with a stored browser event in the last
 *   `liveLimits.nowMinutes`, so only those analytics may count (the cookie
 *   banner's yes, where it asks). The analytics client's `engagement` beat
 *   keeps a reader on one page among them.
 * - Unlisted: tabs whose visitor hasn't answered the opt-in banner. They
 *   say so with a random id the page holds in memory; `createPresence`
 *   counts the ids here, in this server's memory, for the same 5 minutes,
 *   and stores nothing. A tab isn't a person, so they're counted apart
 *   from the visitors, never added to them.
 * - Country and device aren't stored with events: ingest notes them here,
 *   in memory, for the visitors it hears from (`seen`).
 * - Today's sign-ups and orders are Admin → Analytics' own queries
 *   (`eventCounts`, `paidOrders`) over today's UTC day.
 */

import { createHmac, randomBytes } from "node:crypto";
import {
  type AdminLive,
  type CountryCode,
  entitledStatuses,
  type LiveDevice,
  type LiveHelloState,
  liveLimits,
  liveVisitorSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  gt,
  isNotNull,
  isNull,
  lte,
  ne,
  schema,
  sql,
} from "@repo/db";
import type { Context } from "hono";
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import { eventCounts, eventCountsByHour, windowDays } from "./metrics.js";
import { paidOrders, paidOrdersByHour } from "./store-funnel.js";

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;
const nowMs = liveLimits.nowMinutes * minuteMs;
const trendMs = liveLimits.trendMinutes * minuteMs;

export type VisitorFacts = {
  country: CountryCode | null;
  device: LiveDevice | null;
};

/**
 * An unlisted tab: when this stay began, last heard, when it closed, and
 * the address block it was heard from.
 */
type Tab = { first: number; last: number; gone: number | null; block: string };

/**
 * What only this server's memory holds about who's here: unlisted tabs,
 * and the country and device of visitors it took events from, each for
 * `liveLimits.nowMinutes`. Tabs are kept for the chart's half hour too,
 * so it can say how many were here a minute at a time. One address block
 * keeps `perBlock` tabs at most, so made-up tabs from one source can't
 * push everyone else's out. With several replicas each holds its own.
 */
export function createPresence(
  now: () => number = () => Date.now(),
  limit: number = liveLimits.tabs,
  perBlock: number = liveLimits.tabsPerBlock,
) {
  const tabs = new Map<string, Tab>();
  // Each block's tabs, in the order last heard.
  const blocks = new Map<string, Set<string>>();
  const visitors = new Map<string, VisitorFacts & { at: number }>();
  function dropTab(id: string) {
    const tab = tabs.get(id);
    if (!tab) return;
    tabs.delete(id);
    const block = blocks.get(tab.block);
    block?.delete(id);
    if (block?.size === 0) blocks.delete(tab.block);
  }
  // Each map is in the order last heard: re-adding moves a key to the end,
  // so the stale ones are at the front, and past the limit the longest
  // unheard go first.
  function keep<T>(
    map: Map<string, T>,
    key: string,
    value: T,
    drop: (key: string) => void = (key) => map.delete(key),
  ) {
    map.delete(key);
    map.set(key, value);
    while (map.size > limit) {
      const first = map.keys().next();
      if (first.done) break;
      drop(first.value);
    }
  }
  function prune() {
    const since = now() - nowMs;
    for (const [key, tab] of tabs) {
      if (tab.last >= since - trendMs) break;
      dropTab(key);
    }
    for (const [key, facts] of visitors) {
      if (facts.at >= since) break;
      visitors.delete(key);
    }
  }
  // Here at `at`: open by then, not yet closed, heard from in the 5 minutes
  // before (between beats a visible tab is taken to have stayed).
  const here = (tab: Tab, at: number) =>
    tab.first <= at && tab.last >= at - nowMs && (tab.gone ?? at + 1) > at;
  function unlistedAt(times: number[]) {
    prune();
    const counts = times.map(() => 0);
    for (const tab of tabs.values())
      times.forEach((at, index) => {
        if (here(tab, at)) counts[index] = (counts[index] ?? 0) + 1;
      });
    return counts;
  }
  return {
    /** An unlisted tab is open, heard from this address block. */
    here(id: string, from = "unknown") {
      const at = now();
      const known = tabs.get(id);
      // Back after closing or going quiet: a new stay.
      const stays = known && known.gone === null && known.last >= at - nowMs;
      const block = known?.block ?? from;
      const mine = blocks.get(block) ?? new Set<string>();
      mine.delete(id);
      mine.add(id);
      blocks.set(block, mine);
      keep(
        tabs,
        id,
        { first: stays ? known.first : at, last: at, gone: null, block },
        dropTab,
      );
      // Past the block's share, its closed tabs go first (they only kept
      // the half hour's history), then its longest unheard.
      for (const other of mine) {
        if (mine.size <= perBlock) break;
        if (tabs.get(other)?.gone != null) dropTab(other);
      }
      for (const oldest of mine) {
        if (mine.size <= perBlock) break;
        dropTab(oldest);
      }
    },
    /** An unlisted tab closed, or its visitor said yes. */
    left(id: string) {
      const known = tabs.get(id);
      if (known && known.gone === null) known.gone = now();
    },
    /** Ingest took events from this visitor. */
    seen(visitor: string, facts: VisitorFacts) {
      // A request without the country header doesn't forget the country.
      const country = facts.country ?? visitors.get(visitor)?.country ?? null;
      keep(visitors, visitor, { ...facts, country, at: now() });
    },
    /** Unlisted tabs here now: heard from in the last 5 minutes. */
    unlisted() {
      return unlistedAt([now()])[0] ?? 0;
    },
    /** Unlisted tabs here at each of these times (none after now). */
    unlistedAt,
    facts(visitor: string): VisitorFacts | null {
      prune();
      const found = visitors.get(visitor);
      return found ? { country: found.country, device: found.device } : null;
    },
  };
}
export type LivePresence = ReturnType<typeof createPresence>;

type Row = {
  visitor_id: string;
  session_id: string | null;
  path: string | null;
  user_id: string | null;
  last_seen_at: Date | string;
  total: unknown;
  started_at: Date | string | null;
  pages: unknown;
  referrer: string | null;
  utm_source: string | null;
  utm_campaign: string | null;
  user_name: string | null;
  organisation_id: string | null;
  organisation_name: string | null;
  plan: string | null;
};

const iso = (value: Date | string) => new Date(value).toISOString();
const int = (value: unknown) => Number(value ?? 0);

/** A row of Live as support sees it: who, and the page they're on. */
export type LiveChatRow = {
  id: string;
  visitorId: string;
  userId: string | null;
  path: string | null;
};

/**
 * Support's part of Live (PRD 141, part B), given by the support module so
 * analytics doesn't reach into it: the open chats for the strip, Say hi on
 * each row, and whether a hello waits for a beat's browser.
 */
export type LiveChat = {
  /** Conversations waiting for a reply. */
  openChats(): Promise<number>;
  /** Say hi on each row, and its open chat: asked once a report. */
  hellos(rows: LiveChatRow[]): Promise<(row: LiveChatRow) => LiveHelloState>;
  /**
   * A beat from this browser (its visitor cookie, its account): support
   * notes the chats it has, and answers whether a hello waits for it.
   */
  beat(c: Context, visitorId: string, userId: string | null): Promise<boolean>;
};

export type LiveInput = {
  presence: LivePresence;
  privacy?: Privacy;
  now?: Date;
  /** Support's part: open chats and Say hi. Without it, neither. */
  chat?: LiveChat;
};

/**
 * Who a row of Live is while they're on the site: their visitor id, their
 * account and their page, from their latest event in the last 5 minutes.
 * `id` is the row's (their visit, else their visitor id). Null once
 * they've gone.
 */
export async function liveVisitorOf(
  db: Database,
  id: string,
  now = new Date(),
): Promise<Omit<LiveChatRow, "id"> | null> {
  const since = new Date(now.getTime() - nowMs);
  const result = await db.execute<{
    visitor_id: string;
    user_id: string | null;
    path: string | null;
  }>(sql`
    select visitor_id, user_id, path
    from analytics_events
    where source = 'client' and visitor_id is not null
      and occurred_at >= ${since}
      and (session_id = ${id} or visitor_id = ${id})
    order by occurred_at desc
    limit 1`);
  const row = result.rows[0];
  return row
    ? { visitorId: row.visitor_id, userId: row.user_id, path: row.path }
    : null;
}

// Per server: a masked row keeps its stand-in while the server runs.
const rowMask = randomBytes(32);
const maskedRow = (id: string) =>
  createHmac("sha256", rowMask).update(id).digest("hex").slice(0, 32);

export async function liveReport(
  db: Database,
  { presence, privacy = fullView, now = new Date(), chat }: LiveInput,
): Promise<AdminLive> {
  const since = new Date(now.getTime() - nowMs);
  const today = new Date(`${windowDays(1, now)[0]}T00:00:00Z`);
  // Yesterday up to this time of day.
  const yesterday = new Date(today.getTime() - 24 * hourMs);
  const dayAgo = new Date(now.getTime() - 24 * hourMs);
  // The chart's minutes end on each minute of the clock, the last one now.
  // On the very millisecond a minute turns, that minute is the one before,
  // so no two end at once.
  const span = liveLimits.trendMinutes;
  const minute = Math.floor((now.getTime() - 1) / minuteMs) * minuteMs;
  const ends = Array.from({ length: span }, (_, index) =>
    Math.min(minute + (index - span + 2) * minuteMs, now.getTime()),
  );
  const hours = Math.floor((now.getTime() - today.getTime()) / hourMs) + 1;
  const entitled = sql.join(
    entitledStatuses.map((status) => sql`${status}`),
    sql`, `,
  );
  const [
    visitors,
    signUps,
    orders,
    events,
    incidents,
    chats,
    minutes,
    signUpsByHour,
    ordersByHour,
    signUpsBefore,
    ordersBefore,
  ] = await Promise.all([
    db.execute<Row>(sql`
        with recent as (
          -- Who: their latest event's visit, page and account (none once
          -- they've signed out).
          select visitor_id,
            max(occurred_at) as last_seen_at,
            (array_agg(session_id order by occurred_at desc))[1] as session_id,
            (array_agg(path order by occurred_at desc))[1] as path,
            (array_agg(user_id order by occurred_at desc))[1] as user_id
          from analytics_events
          where source = 'client' and visitor_id is not null
            and occurred_at >= ${since}
          group by visitor_id
        ),
        people as (
          -- One visit seen under two visitor ids (a no, then a yes, in one
          -- tab) is one person: the latest of them.
          select distinct on (coalesce(session_id, visitor_id)) *
          from recent
          order by coalesce(session_id, visitor_id), last_seen_at desc
        ),
        listed as (
          select people.*, count(*) over () as total
          from people
          order by last_seen_at desc, visitor_id
          limit ${liveLimits.rows}
        )
        select l.visitor_id, l.session_id, l.path, l.user_id, l.last_seen_at,
          l.total, v.started_at, v.pages, v.referrer, v.utm_source,
          v.utm_campaign, u.name as user_name, o.id as organisation_id,
          o.name as organisation_name, o.plan
        from listed l
        left join lateral (
          select min(e.occurred_at) as started_at,
            count(*) filter (where e.name = 'page_viewed') as pages,
            (array_agg(e.referrer order by e.occurred_at) filter (
              where e.name = 'page_viewed' and e.referrer is not null))[1]
              as referrer,
            (array_agg(e.properties->>'utm_source' order by e.occurred_at)
              filter (where e.properties ? 'utm_source'))[1] as utm_source,
            (array_agg(e.properties->>'utm_campaign' order by e.occurred_at)
              filter (where e.properties ? 'utm_campaign'))[1] as utm_campaign
          from analytics_events e
          where e.session_id = l.session_id and e.visitor_id = l.visitor_id
        ) v on true
        left join "user" u on u.id = l.user_id
        left join lateral (
          select org.id, org.name,
            (select s.plan from subscriptions s
              where s.organization_id = org.id and s.status in (${entitled})
              order by s.created_at desc limit 1) as plan
          from member m
          join organization org on org.id = m.organization_id
          where m.user_id = l.user_id
          order by exists (
              select 1 from subscriptions s
              where s.organization_id = org.id and s.status in (${entitled})
            ) desc, m.created_at, org.id
          limit 1
        ) o on true
        order by l.last_seen_at desc, l.visitor_id`),
    eventCounts(db, today, ["account.created"]),
    paidOrders(db, today),
    db
      .select({
        id: schema.communityEvents.id,
        title: schema.communityEvents.title,
        endsAt: schema.communityEvents.endsAt,
      })
      .from(schema.communityEvents)
      .where(
        and(
          isNotNull(schema.communityEvents.publishedAt),
          isNull(schema.communityEvents.cancelledAt),
          lte(schema.communityEvents.startsAt, now),
          gt(schema.communityEvents.endsAt, now),
        ),
      )
      .orderBy(
        asc(schema.communityEvents.startsAt),
        asc(schema.communityEvents.id),
      )
      .limit(1),
    // Open as /status shows it: anything not resolved.
    db
      .select({
        id: schema.statusIncidents.id,
        title: schema.statusIncidents.title,
        impact: schema.statusIncidents.impact,
        status: schema.statusIncidents.status,
      })
      .from(schema.statusIncidents)
      .where(ne(schema.statusIncidents.status, "resolved"))
      .orderBy(desc(schema.statusIncidents.createdAt))
      .limit(1),
    // Support's figures never hold Live up: without them, nothing shows.
    chat ? chat.openChats().catch(() => null) : null,
    // Visitors at the end of each minute, counted as now is: an event in
    // the 5 minutes before, one person per visit.
    db.execute<{ i: unknown; visitors: unknown }>(sql`
        select e.i,
          count(distinct coalesce(v.session_id, v.visitor_id)) as visitors
        from generate_series(0, ${span - 1}::int) as e(i)
        cross join lateral (
          select least(
            ${new Date(minute)}::timestamptz
              + (e.i - ${span - 2}::int) * interval '1 minute',
            ${now}::timestamptz) as t
        ) b
        left join lateral (
          select a.visitor_id,
            (array_agg(a.session_id order by a.occurred_at desc))[1]
              as session_id
          from analytics_events a
          where a.source = 'client' and a.visitor_id is not null
            and a.occurred_at >= b.t - ${liveLimits.nowMinutes}::int
              * interval '1 minute'
            and a.occurred_at <= b.t
          group by a.visitor_id
        ) v on true
        group by e.i
        order by e.i`),
    eventCountsByHour(db, today, ["account.created"]),
    paidOrdersByHour(db, today),
    eventCounts(db, yesterday, ["account.created"], dayAgo),
    paidOrders(db, yesterday, dayAgo),
  ]);
  const chatRows = visitors.rows.map(
    (row): LiveChatRow => ({
      // One row per visit (see `people`), so the id is unique.
      id: row.session_id ?? row.visitor_id,
      visitorId: row.visitor_id,
      userId: row.user_id,
      path: row.path,
    }),
  );
  const hellos = chat ? await chat.hellos(chatRows).catch(() => null) : null;
  const rows = visitors.rows.map((row, index) => {
    const facts = presence.facts(row.visitor_id);
    const chatRow = chatRows[index] as LiveChatRow;
    const campaign = [row.utm_source, row.utm_campaign]
      .filter(Boolean)
      .join(" · ");
    return liveVisitorSchema.parse({
      // A read-only account gets a stand-in: a row's id can be a visitor's
      // own analytics cookie.
      id: privacy.masks ? maskedRow(chatRow.id) : chatRow.id,
      path: row.path,
      pages: int(row.pages),
      campaign: campaign || null,
      referrer: row.referrer,
      country: facts?.country ?? null,
      device: facts?.device ?? null,
      startedAt: iso(row.started_at ?? row.last_seen_at),
      lastSeenAt: iso(row.last_seen_at),
      hello: hellos?.(chatRow),
      user: row.user_id
        ? {
            id: row.user_id,
            // A read-only account sees initials (PRD 114).
            name: privacy.name(row.user_name ?? "", row.user_id),
            plan: row.plan,
            organisation: row.organisation_id
              ? {
                  id: row.organisation_id,
                  name: privacy.name(
                    row.organisation_name ?? "",
                    row.organisation_id,
                  ),
                }
              : null,
          }
        : null,
    });
  });
  const listed = int(visitors.rows[0]?.total);
  const unlistedTabs = presence.unlisted();
  const event = events[0];
  const listedAt = new Map(
    minutes.rows.map((row) => [int(row.i), int(row.visitors)]),
  );
  const unlistedAt = presence.unlistedAt(ends);
  const trendHours = Array.from({ length: hours }, (_, hour) => {
    const revenue = new Map<string, number>();
    let paid = 0;
    for (const row of ordersByHour) {
      if (row.hour !== hour) continue;
      paid += row.orders;
      revenue.set(row.currency, (revenue.get(row.currency) ?? 0) + row.amount);
    }
    return {
      at: new Date(today.getTime() + hour * hourMs).toISOString(),
      signUps: signUpsByHour.find((row) => row.hour === hour)?.count ?? 0,
      orders: paid,
      revenue: [...revenue].map(([currency, amount]) => ({
        currency,
        amount,
      })),
    };
  });
  return {
    at: now.toISOString(),
    visitors: listed,
    unlistedTabs,
    rows,
    today: {
      signUps: int(signUps[0]?.count),
      orders: orders.orders,
      revenue: orders.revenue,
    },
    yesterday: {
      signUps: int(signUpsBefore[0]?.count),
      orders: ordersBefore.orders,
      revenue: ordersBefore.revenue,
    },
    trend: {
      minutes: ends.map((end, index) => ({
        at: new Date(end).toISOString(),
        // The last minute is now: the same count as above, whatever the
        // 200-row limit.
        visitors: index === span - 1 ? listed : (listedAt.get(index) ?? 0),
        unlistedTabs: unlistedAt[index] ?? 0,
      })),
      hours: trendHours,
    },
    event: event
      ? { id: event.id, title: event.title, endsAt: iso(event.endsAt) }
      : null,
    incident: incidents[0] ?? null,
    openChats: chats,
  };
}
