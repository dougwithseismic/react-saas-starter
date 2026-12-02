/*
 * Daily rollups (PRD 113): each finished UTC day's calls per tool, harness
 * and client version (calls, errors, p50, p95 and a latency histogram), and
 * who called, kept 13 months so the trend outlives the call log's 30-day
 * prune. Rolling up is idempotent: a day is written whole, again if need
 * be, and the prune rolls up before it deletes. Days are UTC.
 */
import { mcpAnalyticsLimits, unknownHarness } from "@repo/contracts";
import { type Database, lt, min, schema, sql } from "@repo/db";
import { bucketSql, emptyHistogram } from "./histogram.js";

const dayMs = 86_400_000;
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

export type UsageRow = {
  day: string;
  tool: string;
  harness: string;
  clientVersion: string;
  calls: number;
  errors: number;
  p50Ms: number;
  p95Ms: number;
  latency: number[];
};
export type CallersRow = {
  day: string;
  harness: string;
  callers: string[];
  sessions: string[];
};

// Old rows (before PRD 113) have no harness or version.
const harnessOf = sql<string>`coalesce(${calls.harness}, ${unknownHarness})`;
const versionOf = sql<string>`coalesce(${calls.clientVersion}, '')`;
const dayColumn = sql<string>`to_char(${calls.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
const inRange = (from: Date, to: Date, harness?: string) =>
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

/** Who called each day between two times, per harness. */
export async function callersRows(
  db: Database,
  from: Date,
  to: Date,
  harness?: string,
): Promise<CallersRow[]> {
  const result = await db.execute<{
    day: string;
    harness: string;
    callers: string[] | null;
    sessions: string[] | null;
  }>(sql`
    select ${dayColumn} as day, ${harnessOf} as harness,
      array_agg(distinct ${calls.callerKey}) filter (where ${calls.callerKey} is not null) as callers,
      array_agg(distinct ${calls.sessionKey}) filter (where ${calls.sessionKey} is not null) as sessions
    from ${calls} where ${inRange(from, to, harness)}
    group by 1, 2`);
  return result.rows.map((row) => ({
    day: row.day,
    harness: row.harness,
    callers: row.callers ?? [],
    sessions: row.sessions ?? [],
  }));
}

/**
 * Writes the rollups of every finished day that has calls and no rollup
 * yet: usually just yesterday, but a day of calls written later (a seed, a
 * restored backup) is caught too. Each check is an index probe per day.
 */
export async function rollUp(db: Database, now: Date) {
  const today = startOfDay(now);
  const [oldest] = await db.select({ at: min(calls.createdAt) }).from(calls);
  if (!oldest?.at) return;
  const from = startOfDay(oldest.at);
  if (from >= today) return;
  // Days as UTC timestamps, whatever the connection's time zone.
  const pending = await db.execute<{ day: string }>(sql`
    select to_char(d, 'YYYY-MM-DD') as day
    from generate_series(${dayOf(from)}::date, ${dayOf(today.getTime() - dayMs)}::date, interval '1 day') as g(d)
    where exists (
      select 1 from ${calls}
      where ${calls.createdAt} >= d at time zone 'UTC'
        and ${calls.createdAt} < (d + interval '1 day') at time zone 'UTC'
    ) and not exists (
      select 1 from ${mcpUsageDaily} where ${mcpUsageDaily.day} = d::date
    )`);
  const days = new Set(pending.rows.map((row) => row.day));
  if (days.size === 0) return;
  const first = [...days].sort()[0] as string;
  const start = new Date(`${first}T00:00:00Z`);
  const [usage, callers] = await Promise.all([
    usageRows(db, start, today),
    callersRows(db, start, today),
  ]);
  const excluded = (column: string) => sql.raw(`excluded.${column}`);
  const newUsage = usage.filter((row) => days.has(row.day));
  const newCallers = callers.filter((row) => days.has(row.day));
  await db.transaction(async (tx) => {
    for (let at = 0; at < newUsage.length; at += 500)
      await tx
        .insert(mcpUsageDaily)
        .values(newUsage.slice(at, at + 500))
        .onConflictDoUpdate({
          target: [
            mcpUsageDaily.day,
            mcpUsageDaily.tool,
            mcpUsageDaily.harness,
            mcpUsageDaily.clientVersion,
          ],
          set: {
            calls: excluded("calls"),
            errors: excluded("errors"),
            p50Ms: excluded("p50_ms"),
            p95Ms: excluded("p95_ms"),
            latency: excluded("latency"),
          },
        });
    for (let at = 0; at < newCallers.length; at += 500)
      await tx
        .insert(mcpCallersDaily)
        .values(newCallers.slice(at, at + 500))
        .onConflictDoUpdate({
          target: [mcpCallersDaily.day, mcpCallersDaily.harness],
          set: {
            callers: excluded("callers"),
            sessions: excluded("sessions"),
          },
        });
  });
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
