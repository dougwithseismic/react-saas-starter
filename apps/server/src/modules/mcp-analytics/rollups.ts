/*
 * Daily rollups (PRD 113): each finished UTC day's calls per tool, harness
 * and client version (calls, errors, p50, p95 and a latency histogram), and
 * how many callers and sessions each harness had, kept 13 months so the
 * trend outlives the call log's 30-day prune. They hold counts, never who
 * called. The hourly upkeep (modules/agent-tools/prune.ts) rolls up before
 * it deletes; nothing in a request does. Days are UTC.
 */
import {
  mcpAnalyticsLimits,
  mcpOtherName,
  unknownHarness,
} from "@repo/contracts";
import { type Database, eq, lt, min, schema, sql } from "@repo/db";
import {
  addHistogram,
  bucketSql,
  emptyHistogram,
  percentileOf,
} from "./histogram.js";

export const dayMs = 86_400_000;
const {
  agentToolCalls: calls,
  mcpUsageDaily,
  mcpCallersDaily,
  mcpListCounts,
} = schema;

/** "2026-12-02" for the UTC day `at` falls on. */
export const dayOf = (at: Date | number) =>
  new Date(at).toISOString().slice(0, 10);
export const startOfDay = (at: Date | number) =>
  new Date(Math.floor(new Date(at).getTime() / dayMs) * dayMs);

export type UsageRow = typeof mcpUsageDaily.$inferSelect;
export type CallersRow = typeof mcpCallersDaily.$inferSelect;
/** The callers row that counts every harness at once. */
export const allHarnesses = "";

// Old rows (before PRD 113) have no harness or version.
export const harnessOf = sql<string>`coalesce(${calls.harness}, ${unknownHarness})`;
export const versionOf = sql<string>`coalesce(${calls.clientVersion}, '')`;
const dayColumn = sql<string>`to_char(${calls.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
/** Calls from `from` up to `to`, from one harness if given. */
export const inRange = (from: Date, to: Date, harness?: string) =>
  sql`${calls.createdAt} >= ${from} and ${calls.createdAt} < ${to}${
    harness ? sql` and ${harnessOf} = ${harness}` : sql``
  }`;

/** The call log between two times, shaped as daily rollup rows. */
export async function usageRows(
  db: Database,
  from: Date,
  to: Date,
  harness?: string,
): Promise<UsageRow[]> {
  const where = inRange(from, to, harness);
  const [totals, buckets] = await Promise.all([
    db.execute<{
      day: string;
      tool: string;
      harness: string;
      version: string;
      calls: number;
      errors: number;
      p50: number;
      p95: number;
    }>(sql`
      select ${dayColumn} as day, ${calls.tool} as tool, ${harnessOf} as harness,
        ${versionOf} as version, count(*)::int as calls,
        (count(*) filter (where not ${calls.ok}))::int as errors,
        percentile_cont(0.5) within group (order by ${calls.durationMs}) as p50,
        percentile_cont(0.95) within group (order by ${calls.durationMs}) as p95
      from ${calls} where ${where}
      group by 1, 2, 3, 4`),
    db.execute<{
      day: string;
      tool: string;
      harness: string;
      version: string;
      bucket: number;
      count: number;
    }>(sql`
      select ${dayColumn} as day, ${calls.tool} as tool, ${harnessOf} as harness,
        ${versionOf} as version, ${bucketSql(sql`${calls.durationMs}`)} as bucket,
        count(*)::int as count
      from ${calls} where ${where}
      group by 1, 2, 3, 4, 5`),
  ]);
  const key = (row: {
    day: string;
    tool: string;
    harness: string;
    version: string;
  }) => `${row.day}\n${row.tool}\n${row.harness}\n${row.version}`;
  const histograms = new Map<string, number[]>();
  for (const row of buckets.rows) {
    const id = key(row);
    const histogram = histograms.get(id) ?? emptyHistogram();
    histogram[Number(row.bucket)] = Number(row.count);
    histograms.set(id, histogram);
  }
  return totals.rows.map((row) => ({
    day: row.day,
    tool: row.tool,
    harness: row.harness,
    clientVersion: row.version,
    calls: Number(row.calls),
    errors: Number(row.errors),
    p50Ms: Math.round(Number(row.p50)),
    p95Ms: Math.round(Number(row.p95)),
    latency: histograms.get(key(row)) ?? emptyHistogram(),
  }));
}

/**
 * How many callers and agent sessions each day had between two times, per
 * harness and (harness "") across them all.
 */
export async function callersRows(
  db: Database,
  from: Date,
  to: Date,
  harness?: string,
): Promise<CallersRow[]> {
  const result = await db.execute<{
    day: string;
    harness: string | null;
    callers: number;
    sessions: number;
  }>(sql`
    select day, case when grouping(harness) = 1 then ${allHarnesses} else harness end as harness,
      count(distinct caller)::int as callers, count(distinct session)::int as sessions
    from (
      select ${dayColumn} as day, ${harnessOf} as harness,
        ${calls.callerKey} as caller, ${calls.sessionKey} as session
      from ${calls} where ${inRange(from, to, harness)}
    ) c
    group by grouping sets ((day, harness), (day))`);
  return result.rows.map((row) => ({
    day: row.day,
    harness: row.harness ?? allHarnesses,
    callers: Number(row.callers),
    sessions: Number(row.sessions),
  }));
}

/** Names agents chose, ranked by `weight`: the busiest are kept. */
function keptOf<T>(
  items: T[],
  name: (item: T) => string,
  weight: (item: T) => number,
) {
  const totals = new Map<string, number>();
  for (const item of items)
    totals.set(name(item), (totals.get(name(item)) ?? 0) + weight(item));
  if (totals.size <= mcpAnalyticsLimits.namesKept) return null;
  return new Set(
    [...totals.entries()]
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .slice(0, mcpAnalyticsLimits.namesKept)
      .map(([key]) => key),
  );
}

/**
 * A day's usage rows with its names capped: tool names no tool has, and
 * clients, past the day's busiest 100 roll into "(other)". Rows that merge
 * take their percentiles from the merged latency buckets.
 */
export function capUsage(
  rows: UsageRow[],
  isTool: (name: string) => boolean,
): UsageRow[] {
  const unknown = rows.filter((row) => !isTool(row.tool));
  const tools = keptOf(
    unknown,
    (row) => row.tool,
    (row) => row.calls,
  );
  const pair = (row: UsageRow) => `${row.harness}\n${row.clientVersion}`;
  const clients = keptOf(rows, pair, (row) => row.calls);
  if (!tools && !clients) return rows;
  const harnesses = new Set(
    rows
      .filter((row) => clients?.has(pair(row)) ?? true)
      .map((row) => row.harness),
  );
  const merged = new Map<string, UsageRow>();
  for (const row of rows) {
    const tool =
      tools && !isTool(row.tool) && !tools.has(row.tool)
        ? mcpOtherName
        : row.tool;
    const [harness, clientVersion] =
      !clients || clients.has(pair(row))
        ? [row.harness, row.clientVersion]
        : harnesses.has(row.harness)
          ? [row.harness, mcpOtherName]
          : [mcpOtherName, ""];
    const id = `${tool}\n${harness}\n${clientVersion}`;
    const known = merged.get(id);
    if (!known) {
      merged.set(id, { ...row, tool, harness, clientVersion });
      continue;
    }
    const latency = addHistogram([...known.latency], row.latency);
    merged.set(id, {
      ...known,
      calls: known.calls + row.calls,
      errors: known.errors + row.errors,
      p50Ms: percentileOf(latency, 0.5) ?? 0,
      p95Ms: percentileOf(latency, 0.95) ?? 0,
      latency,
    });
  }
  return [...merged.values()];
}

/** A day's callers rows with harnesses past the day's busiest 100 summed. */
function capCallers(rows: CallersRow[]): CallersRow[] {
  const named = rows.filter((row) => row.harness !== allHarnesses);
  const kept = keptOf(
    named,
    (row) => row.harness,
    (row) => row.callers,
  );
  if (!kept) return rows;
  const other = {
    day: rows[0]?.day ?? "",
    harness: mcpOtherName,
    callers: 0,
    sessions: 0,
  };
  const result = rows.filter(
    (row) => row.harness === allHarnesses || kept.has(row.harness),
  );
  for (const row of named)
    if (!kept.has(row.harness)) {
      other.callers += row.callers;
      other.sessions += row.sessions;
    }
  return [...result, other];
}

type ListRow = typeof mcpListCounts.$inferSelect;
/** A day's list counts with clients past the day's busiest 100 summed. */
function capLists(rows: ListRow[]): ListRow[] | null {
  const pair = (row: ListRow) => `${row.harness}\n${row.clientVersion}`;
  const kept = keptOf(rows, pair, (row) => row.count);
  if (!kept) return null;
  const merged = new Map<string, ListRow>();
  for (const row of rows) {
    const named = kept.has(pair(row));
    const harness = named ? row.harness : mcpOtherName;
    const clientVersion = named ? row.clientVersion : "";
    const id = `${harness}\n${clientVersion}\n${row.method}`;
    const known = merged.get(id);
    merged.set(id, {
      ...row,
      harness,
      clientVersion,
      count: (known?.count ?? 0) + row.count,
    });
  }
  return [...merged.values()];
}

/** Writes one finished day's rollups whole, in one transaction. */
async function rollDay(
  db: Database,
  day: string,
  isTool: (name: string) => boolean,
) {
  const from = new Date(`${day}T00:00:00Z`);
  const to = new Date(from.getTime() + dayMs);
  const [usage, people, lists] = await Promise.all([
    usageRows(db, from, to),
    callersRows(db, from, to),
    db.select().from(mcpListCounts).where(eq(mcpListCounts.day, day)),
  ]);
  const usageCapped = capUsage(usage, isTool);
  const listsCapped = capLists(lists);
  await db.transaction(async (tx) => {
    await tx.delete(mcpUsageDaily).where(eq(mcpUsageDaily.day, day));
    for (let at = 0; at < usageCapped.length; at += 500)
      await tx.insert(mcpUsageDaily).values(usageCapped.slice(at, at + 500));
    await tx.delete(mcpCallersDaily).where(eq(mcpCallersDaily.day, day));
    if (people.length)
      await tx.insert(mcpCallersDaily).values(capCallers(people));
    if (listsCapped) {
      await tx.delete(mcpListCounts).where(eq(mcpListCounts.day, day));
      await tx.insert(mcpListCounts).values(listsCapped);
    }
  });
}

export type RollUpOptions = {
  // Rolls every finished day from here up again, not just the last two (a
  // seed or a restore). Days the prune has started on are never redone.
  from?: Date;
  // Whether a tool has this name; other names are capped a day.
  isTool?: (name: string) => boolean;
};

/**
 * Writes the rollups of every finished day that has calls and none yet,
 * and again of the last two finished days, which may have had calls land
 * late (one in flight at midnight, or from a server whose clock runs
 * behind). A day at a time, oldest first, each in its own transaction, so
 * the first run after a deploy never holds one long. Returns the days.
 */
export async function rollUp(
  db: Database,
  now: Date,
  options: RollUpOptions = {},
) {
  const today = startOfDay(now);
  const [oldest] = await db.select({ at: min(calls.createdAt) }).from(calls);
  if (!oldest?.at) return [];
  const from = startOfDay(oldest.at);
  if (from >= today) return [];
  // The oldest day still whole in the log.
  const whole = new Date(
    startOfDay(now.getTime() - mcpAnalyticsLimits.rawDays * dayMs).getTime() +
      dayMs,
  );
  const asked = options.from ?? new Date(today.getTime() - 2 * dayMs);
  const again = startOfDay(asked > whole ? asked : whole);
  // Days as UTC timestamps, whatever the connection's time zone.
  const due = await db.execute<{ day: string }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day
    from generate_series(${dayOf(from)}::date, ${dayOf(today.getTime() - dayMs)}::date, interval '1 day') as g(d)
    where exists (
      select 1 from ${calls}
      where ${calls.createdAt} >= d at time zone 'UTC'
        and ${calls.createdAt} < (d + interval '1 day') at time zone 'UTC'
    ) and (
      d >= ${dayOf(again)}::date
      or not exists (select 1 from ${mcpUsageDaily} where ${mcpUsageDaily.day} = d::date)
    )
    order by 1`);
  const days = due.rows.map((row) => row.day);
  for (const day of days)
    await rollDay(db, day, options.isTool ?? (() => true));
  return days;
}

/** The last day rolled up, or null when none is. */
export async function rolledThrough(db: Database) {
  const [row] = await db
    .select({ day: sql<string | null>`max(${mcpUsageDaily.day})::text` })
    .from(mcpUsageDaily);
  return row?.day ?? null;
}

/** Rollups and list counts older than 13 months go. */
export async function pruneRollups(db: Database, now: Date) {
  const cutoff = new Date(now);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - mcpAnalyticsLimits.rollupMonths);
  const day = dayOf(cutoff);
  await db.delete(mcpUsageDaily).where(lt(mcpUsageDaily.day, day));
  await db.delete(mcpCallersDaily).where(lt(mcpCallersDaily.day, day));
  await db.delete(mcpListCounts).where(lt(mcpListCounts.day, day));
}
