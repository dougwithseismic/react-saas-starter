/*
 * The numbers behind Agents → Analytics and get_mcp_usage (PRD 113), so
 * both say the same. Ranges up to 30 days read each call, with exact
 * percentiles. 90 days, and a previous period older than the call log
 * keeps, read the daily rollups plus today's calls, with percentiles from
 * their latency buckets. Drawers and sessions read each call, so they
 * reach back 30 days at most.
 */
import {
  errorTypeOf,
  type McpCall,
  type McpClientUsage,
  type McpRange,
  type McpSession,
  type McpSessionDetail,
  type McpSessionList,
  type McpSessionQuery,
  type McpToolDetail,
  type McpTotals,
  type McpUsage,
  type McpUsageQuery,
  mcpAnalyticsLimits,
  mcpErrorTypeSchema,
  mcpRangeInfo,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { addHistogram, emptyHistogram, percentileOf } from "./histogram.js";
import {
  dayMs,
  dayOf,
  harnessOf,
  inRange,
  rollUp,
  startOfDay,
  type UsageRow,
  usageRows,
  versionOf,
} from "./rollups.js";

const hourMs = 3_600_000;
const {
  agentToolCalls: calls,
  mcpUsageDaily,
  mcpCallersDaily,
  mcpListCounts,
} = schema;

type Period = { from: Date; to: Date };
type Window = {
  bucket: "hour" | "day";
  size: number;
  starts: number[];
  current: Period;
  previous: Period;
};

/** A range's buckets, its period (to now) and the one before. */
export function windowOf(range: McpRange, now: Date): Window {
  const info = mcpRangeInfo[range];
  const size = info.bucket === "hour" ? hourMs : dayMs;
  const first =
    Math.floor(now.getTime() / size) * size - (info.buckets - 1) * size;
  return {
    bucket: info.bucket,
    size,
    starts: Array.from({ length: info.buckets }, (_, i) => first + i * size),
    current: { from: new Date(first), to: now },
    previous: {
      from: new Date(first - info.buckets * size),
      to: new Date(first),
    },
  };
}

const rawFrom = (now: Date) =>
  new Date(now.getTime() - mcpAnalyticsLimits.rawDays * dayMs);
/** `from`, or the oldest call the log still keeps if that's later. */
const kept = (from: Date, at: Date) =>
  from > rawFrom(at) ? from : rawFrom(at);

type Totals = {
  calls: number;
  errors: number;
  p50Ms: number | null;
  p95Ms: number | null;
};
type PeriodTotals = Totals & { sessions: number; callers: number };
type Stats = {
  totals: PeriodTotals;
  series: Map<number, Totals>;
  tools: Map<
    string,
    Totals & { series: Map<number, number>; harnesses: Map<string, number> }
  >;
  clients: Map<
    string,
    Totals & {
      harness: string;
      version: string;
      toolErrors: Map<string, number>;
    }
  >;
};

const round = (value: unknown) =>
  value === null || value === undefined ? null : Math.round(Number(value));
const clientId = (harness: string, version: string) => `${harness}\n${version}`;
const rateOf = (entry: { calls: number; errors: number }) =>
  entry.calls ? entry.errors / entry.calls : 0;

/** A period's totals from each call: exact percentiles, distinct people. */
async function rawTotals(
  db: Database,
  period: Period,
  harness?: string,
): Promise<PeriodTotals> {
  const result = await db.execute<{
    calls: number;
    errors: number;
    p50: number | null;
    p95: number | null;
    sessions: number;
    callers: number;
  }>(sql`
    select count(*)::int as calls,
      (count(*) filter (where not ${calls.ok}))::int as errors,
      percentile_cont(0.5) within group (order by ${calls.durationMs}) as p50,
      percentile_cont(0.95) within group (order by ${calls.durationMs}) as p95,
      count(distinct ${calls.sessionKey})::int as sessions,
      count(distinct ${calls.callerKey})::int as callers
    from ${calls} where ${inRange(period.from, period.to, harness)}`);
  const row = result.rows[0];
  return {
    calls: Number(row?.calls ?? 0),
    errors: Number(row?.errors ?? 0),
    p50Ms: round(row?.p50),
    p95Ms: round(row?.p95),
    sessions: Number(row?.sessions ?? 0),
    callers: Number(row?.callers ?? 0),
  };
}

/** One period from each call: exact percentiles, by grouping sets. */
async function rawStats(
  db: Database,
  period: Period,
  size: number,
  harness?: string,
): Promise<Stats> {
  const [result, periodTotals] = await Promise.all([
    db.execute<{
      g: number;
      tool: string | null;
      harness: string | null;
      version: string | null;
      bucket: string | null;
      calls: number;
      errors: number;
      p50: number | null;
      p95: number | null;
    }>(sql`
      select grouping(tool, harness, version, bucket)::int as g, tool, harness,
        version, bucket, count(*)::int as calls,
        (count(*) filter (where not ok))::int as errors,
        percentile_cont(0.5) within group (order by duration_ms) as p50,
        percentile_cont(0.95) within group (order by duration_ms) as p95
      from (
        select ${calls.tool} as tool, ${harnessOf} as harness,
          ${versionOf} as version,
          (floor(extract(epoch from ${calls.createdAt}) * 1000 / ${sql.raw(String(size))}) * ${sql.raw(String(size))})::bigint as bucket,
          ${calls.ok} as ok, ${calls.durationMs} as duration_ms
        from ${calls} where ${inRange(period.from, period.to, harness)}
      ) c
      group by grouping sets ((tool), (harness, version), (bucket),
        (tool, bucket), (tool, harness), (harness, version, tool))`),
    rawTotals(db, period, harness),
  ]);
  const stats = emptyStats();
  stats.totals = periodTotals;
  for (const row of result.rows) {
    const totals = {
      calls: Number(row.calls),
      errors: Number(row.errors),
      p50Ms: round(row.p50),
      p95Ms: round(row.p95),
    };
    const tool = row.tool ?? "";
    switch (Number(row.g)) {
      case 7:
        Object.assign(toolOf(stats, tool), totals);
        break;
      case 9:
        Object.assign(
          clientOf(stats, row.harness ?? "", row.version ?? ""),
          totals,
        );
        break;
      case 14:
        stats.series.set(Number(row.bucket), totals);
        break;
      case 6:
        toolOf(stats, tool).series.set(Number(row.bucket), totals.calls);
        break;
      case 3:
        toolOf(stats, tool).harnesses.set(row.harness ?? "", totals.calls);
        break;
      case 1:
        if (totals.errors)
          clientOf(stats, row.harness ?? "", row.version ?? "").toolErrors.set(
            tool,
            totals.errors,
          );
        break;
    }
  }
  return stats;
}

function emptyStats(): Stats {
  return {
    totals: {
      calls: 0,
      errors: 0,
      p50Ms: null,
      p95Ms: null,
      sessions: 0,
      callers: 0,
    },
    series: new Map(),
    tools: new Map(),
    clients: new Map(),
  };
}
function toolOf(stats: Stats, tool: string) {
  let entry = stats.tools.get(tool);
  if (!entry) {
    entry = {
      calls: 0,
      errors: 0,
      p50Ms: null,
      p95Ms: null,
      series: new Map(),
      harnesses: new Map(),
    };
    stats.tools.set(tool, entry);
  }
  return entry;
}
function clientOf(stats: Stats, harness: string, version: string) {
  const id = clientId(harness, version);
  let entry = stats.clients.get(id);
  if (!entry) {
    entry = {
      harness,
      version,
      calls: 0,
      errors: 0,
      p50Ms: null,
      p95Ms: null,
      toolErrors: new Map(),
    };
    stats.clients.set(id, entry);
  }
  return entry;
}

/** One period from the daily rollups, plus today's calls. */
async function rollupStats(
  db: Database,
  period: Period,
  now: Date,
  harness?: string,
): Promise<Stats> {
  const today = startOfDay(now);
  const storedTo = period.to < today ? period.to : today;
  const live: Period | null =
    period.to > today
      ? { from: period.from > today ? period.from : today, to: period.to }
      : null;
  const storedDays = and(
    gte(mcpUsageDaily.day, dayOf(period.from)),
    lt(mcpUsageDaily.day, dayOf(storedTo)),
    harness ? eq(mcpUsageDaily.harness, harness) : undefined,
  );
  const [stored, fresh, people] = await Promise.all([
    period.from < storedTo
      ? db.select().from(mcpUsageDaily).where(storedDays)
      : Promise.resolve([] as UsageRow[]),
    live ? usageRows(db, live.from, live.to, harness) : Promise.resolve([]),
    distinctPeople(db, period, storedTo, live, harness),
  ]);
  const stats = emptyStats();
  const all = emptyHistogram();
  const byDay = new Map<number, number[]>();
  const byTool = new Map<string, number[]>();
  const byClient = new Map<string, number[]>();
  for (const row of [...stored, ...fresh]) {
    const start = Date.parse(`${row.day}T00:00:00Z`);
    stats.totals.calls += row.calls;
    stats.totals.errors += row.errors;
    addHistogram(all, row.latency);
    const day = stats.series.get(start) ?? {
      calls: 0,
      errors: 0,
      p50Ms: null,
      p95Ms: null,
    };
    day.calls += row.calls;
    day.errors += row.errors;
    stats.series.set(start, day);
    addHistogram(histogramIn(byDay, start), row.latency);
    const tool = toolOf(stats, row.tool);
    tool.calls += row.calls;
    tool.errors += row.errors;
    tool.series.set(start, (tool.series.get(start) ?? 0) + row.calls);
    tool.harnesses.set(
      row.harness,
      (tool.harnesses.get(row.harness) ?? 0) + row.calls,
    );
    addHistogram(histogramIn(byTool, row.tool), row.latency);
    const client = clientOf(stats, row.harness, row.clientVersion);
    client.calls += row.calls;
    client.errors += row.errors;
    if (row.errors)
      client.toolErrors.set(
        row.tool,
        (client.toolErrors.get(row.tool) ?? 0) + row.errors,
      );
    addHistogram(
      histogramIn(byClient, clientId(row.harness, row.clientVersion)),
      row.latency,
    );
  }
  percentilesOf(stats.totals, all);
  stats.totals.sessions = people.sessions;
  stats.totals.callers = people.callers;
  for (const [start, day] of stats.series) percentilesOf(day, byDay.get(start));
  for (const [name, tool] of stats.tools) percentilesOf(tool, byTool.get(name));
  for (const [id, client] of stats.clients)
    percentilesOf(client, byClient.get(id));
  return stats;
}

function percentilesOf(entry: Totals, histogram: readonly number[] = []) {
  entry.p50Ms = percentileOf(histogram, 0.5);
  entry.p95Ms = percentileOf(histogram, 0.95);
}

function histogramIn<K>(map: Map<K, number[]>, key: K) {
  let histogram = map.get(key);
  if (!histogram) {
    histogram = emptyHistogram();
    map.set(key, histogram);
  }
  return histogram;
}

/** Distinct callers and sessions over stored days and today's calls. */
async function distinctPeople(
  db: Database,
  period: Period,
  storedTo: Date,
  live: Period | null,
  harness?: string,
) {
  const stored = sql`select unnest(${mcpCallersDaily.callers}) as caller, null::text as session
      from ${mcpCallersDaily}
      where ${mcpCallersDaily.day} >= ${dayOf(period.from)} and ${mcpCallersDaily.day} < ${dayOf(storedTo)}
      ${harness ? sql`and ${mcpCallersDaily.harness} = ${harness}` : sql``}
    union all
    select null::text, unnest(${mcpCallersDaily.sessions})
      from ${mcpCallersDaily}
      where ${mcpCallersDaily.day} >= ${dayOf(period.from)} and ${mcpCallersDaily.day} < ${dayOf(storedTo)}
      ${harness ? sql`and ${mcpCallersDaily.harness} = ${harness}` : sql``}`;
  const fresh = live
    ? sql` union all select ${calls.callerKey}, ${calls.sessionKey} from ${calls} where ${inRange(live.from, live.to, harness)}`
    : sql``;
  const result = await db.execute<{ callers: number; sessions: number }>(sql`
    select count(distinct caller)::int as callers, count(distinct session)::int as sessions
    from (${stored}${fresh}) people`);
  const row = result.rows[0];
  return {
    callers: Number(row?.callers ?? 0),
    sessions: Number(row?.sessions ?? 0),
  };
}

const totalsOf = (totals: PeriodTotals): McpTotals => ({
  ...totals,
  errorRate: rateOf(totals),
});

/** A logged call's error type; one from before PRD 113 has only its code. */
const errorTypeOfRow = (type: string | null, code: string | null) =>
  mcpErrorTypeSchema
    .catch("tool_error")
    .parse(type ?? errorTypeOf({ code: code ?? "" }));

type ReportOptions = {
  now: () => Date;
  // Whether a tool by this name exists now.
  isTool: (name: string) => boolean;
};

export function createReport(db: Database, options: ReportOptions) {
  const { now } = options;

  // Reports at once (a 90-day range and the range before it) share one
  // roll-up of the finished days.
  let rolling: Promise<void> | null = null;
  function rolledUp(at: Date) {
    rolling ??= rollUp(db, at).finally(() => {
      rolling = null;
    });
    return rolling;
  }

  async function statsFor(
    period: Period,
    size: number,
    at: Date,
    harness?: string,
  ) {
    if (period.from >= rawFrom(at))
      return {
        stats: await rawStats(db, period, size, harness),
        rollups: false,
      };
    await rolledUp(at);
    return { stats: await rollupStats(db, period, at, harness), rollups: true };
  }

  /** A period's totals alone, for the range before. */
  async function totalsFor(period: Period, at: Date, harness?: string) {
    if (period.from >= rawFrom(at)) return rawTotals(db, period, harness);
    await rolledUp(at);
    return (await rollupStats(db, period, at, harness)).totals;
  }

  /** The last error of each tool in a period, from the calls still kept. */
  async function lastErrors(period: Period, at: Date, harness?: string) {
    const rows = await db
      .selectDistinctOn([calls.tool], {
        tool: calls.tool,
        type: calls.errorType,
        code: calls.errorCode,
        message: calls.errorMessage,
        at: calls.createdAt,
      })
      .from(calls)
      .where(
        and(
          inRange(kept(period.from, at), period.to, harness),
          eq(calls.ok, false),
        ),
      )
      .orderBy(calls.tool, desc(calls.createdAt));
    return new Map(rows.map((row) => [row.tool, row]));
  }

  /** When each client was last seen, from the calls still kept. */
  async function lastSeen(period: Period, at: Date, harness?: string) {
    const rows = await db
      .select({
        harness: harnessOf,
        version: versionOf,
        last: sql<Date>`max(${calls.createdAt})`,
      })
      .from(calls)
      .where(inRange(kept(period.from, at), period.to, harness))
      .groupBy(sql`1`, sql`2`);
    return new Map(
      rows.map((row) => [clientId(row.harness, row.version), row.last]),
    );
  }

  /** tools/list, server/discover and initialize, per client, on the period's days. */
  function lists(period: Period, harness?: string) {
    return db
      .select({
        harness: mcpListCounts.harness,
        version: mcpListCounts.clientVersion,
        count: sql<number>`sum(${mcpListCounts.count})::int`,
      })
      .from(mcpListCounts)
      .where(
        and(
          gte(mcpListCounts.day, dayOf(period.from)),
          sql`${mcpListCounts.day} <= ${dayOf(period.to)}`,
          harness ? eq(mcpListCounts.harness, harness) : undefined,
        ),
      )
      .groupBy(mcpListCounts.harness, mcpListCounts.clientVersion);
  }

  async function harnessesIn(period: Period, rollups: boolean, at: Date) {
    const fromCalls = db
      .selectDistinct({ harness: harnessOf })
      .from(calls)
      .where(inRange(rollups ? startOfDay(at) : period.from, period.to));
    const [live, stored] = await Promise.all([
      fromCalls,
      rollups
        ? db
            .selectDistinct({ harness: mcpUsageDaily.harness })
            .from(mcpUsageDaily)
            .where(gte(mcpUsageDaily.day, dayOf(period.from)))
        : Promise.resolve([]),
    ]);
    return [...new Set([...live, ...stored].map((row) => row.harness))].sort(
      (a, b) => a.localeCompare(b),
    );
  }

  return {
    async usage(query: McpUsageQuery): Promise<McpUsage> {
      const at = now();
      const window = windowOf(query.range, at);
      const harness = query.harness;
      const [current, previous, errors, seen, listed, harnesses] =
        await Promise.all([
          statsFor(window.current, window.size, at, harness),
          totalsFor(window.previous, at, harness),
          lastErrors(window.current, at, harness),
          lastSeen(window.current, at, harness),
          lists(window.current, harness),
          harnessesIn(window.current, window.current.from < rawFrom(at), at),
        ]);
      const { stats } = current;
      const tools = [...stats.tools.entries()]
        .sort(([a, x], [b, y]) => y.calls - x.calls || a.localeCompare(b))
        .map(([tool, entry]) => {
          const last = errors.get(tool);
          const top = [...entry.harnesses.entries()].sort(
            ([a, x], [b, y]) => y - x || a.localeCompare(b),
          )[0];
          return {
            tool,
            known: options.isTool(tool),
            calls: entry.calls,
            errors: entry.errors,
            errorRate: rateOf(entry),
            p50Ms: entry.p50Ms,
            p95Ms: entry.p95Ms,
            topHarness: top?.[0] ?? null,
            lastError: last
              ? {
                  type: errorTypeOfRow(last.type, last.code),
                  message: last.message,
                  at: last.at.toISOString(),
                }
              : null,
            series: window.starts.map((start) => entry.series.get(start) ?? 0),
          };
        });
      // Clients that only listed tools count too.
      const listCounts = new Map<string, number>();
      for (const row of listed) {
        clientOf(stats, row.harness, row.version);
        listCounts.set(clientId(row.harness, row.version), Number(row.count));
      }
      const clients: McpClientUsage[] = [...stats.clients.values()]
        .map((entry) => {
          const id = clientId(entry.harness, entry.version);
          const failing = [...entry.toolErrors.entries()].sort(
            ([a, x], [b, y]) => y - x || a.localeCompare(b),
          )[0];
          const last = seen.get(id);
          return {
            harness: entry.harness,
            clientVersion: entry.version || null,
            calls: entry.calls,
            errors: entry.errors,
            errorRate: rateOf(entry),
            p50Ms: entry.p50Ms,
            p95Ms: entry.p95Ms,
            lists: listCounts.get(id) ?? 0,
            failingTool: failing
              ? { tool: failing[0], errors: failing[1] }
              : null,
            lastSeen: last ? new Date(last).toISOString() : null,
          };
        })
        .sort(
          (a, b) =>
            b.calls - a.calls ||
            b.lists - a.lists ||
            a.harness.localeCompare(b.harness) ||
            (a.clientVersion ?? "").localeCompare(b.clientVersion ?? ""),
        );
      return {
        range: query.range,
        harness: harness ?? null,
        from: window.current.from.toISOString(),
        to: window.current.to.toISOString(),
        bucket: window.bucket,
        fromRollups: current.rollups,
        totals: totalsOf(stats.totals),
        previous: totalsOf(previous),
        series: window.starts.map((start) => {
          const bucket = stats.series.get(start);
          return {
            at: new Date(start).toISOString(),
            calls: bucket?.calls ?? 0,
            errors: bucket?.errors ?? 0,
            p95Ms: bucket?.p95Ms ?? null,
          };
        }),
        tools,
        clients,
        harnesses,
      };
    },

    /** One tool's drawer: its errors, slowest calls, harnesses and parameters. */
    async tool(name: string, query: McpUsageQuery): Promise<McpToolDetail> {
      const at = now();
      const window = windowOf(query.range, at);
      const where = and(
        inRange(
          kept(window.current.from, at),
          window.current.to,
          query.harness,
        ),
        eq(calls.tool, name),
      );
      const [totals, failures, slowest, harnesses, parameters, samples] =
        await Promise.all([
          db
            .select({ calls: sql<number>`count(*)::int` })
            .from(calls)
            .where(where),
          db
            .select({
              type: calls.errorType,
              code: calls.errorCode,
              count: sql<number>`count(*)::int`,
              lastAt: sql<Date>`max(${calls.createdAt})`,
              lastMessage: sql<
                string | null
              >`(array_agg(${calls.errorMessage} order by ${calls.createdAt} desc))[1]`,
            })
            .from(calls)
            .where(and(where, eq(calls.ok, false)))
            .groupBy(calls.errorType, calls.errorCode),
          db
            .select()
            .from(calls)
            .where(where)
            .orderBy(desc(calls.durationMs), desc(calls.createdAt))
            .limit(mcpAnalyticsLimits.slowestCalls),
          db
            .select({
              harness: harnessOf,
              calls: sql<number>`count(*)::int`,
            })
            .from(calls)
            .where(where)
            .groupBy(sql`1`)
            .orderBy(sql`2 desc`, sql`1`),
          db.execute<{ key: string; calls: number }>(sql`
            select key, count(*)::int as calls
            from ${calls}, unnest(${calls.argKeys}) as key
            where ${where}
            group by key order by 2 desc, 1 limit 30`),
          db
            .select()
            .from(calls)
            .where(and(where, isNotNull(calls.arguments)))
            .orderBy(desc(calls.createdAt))
            .limit(10),
        ]);
      // Old calls (a code, no type) join the type their code gives.
      const errors = new Map<
        string,
        { count: number; lastAt: Date; lastMessage: string | null }
      >();
      for (const row of failures) {
        const type = errorTypeOfRow(row.type, row.code);
        const lastAt = new Date(row.lastAt);
        const known = errors.get(type);
        errors.set(type, {
          count: (known?.count ?? 0) + Number(row.count),
          ...(known && known.lastAt > lastAt
            ? { lastAt: known.lastAt, lastMessage: known.lastMessage }
            : { lastAt, lastMessage: row.lastMessage }),
        });
      }
      return {
        tool: name,
        known: options.isTool(name),
        range: query.range,
        days: Math.min(
          mcpRangeInfo[query.range].bucket === "hour"
            ? 1
            : mcpRangeInfo[query.range].buckets,
          mcpAnalyticsLimits.rawDays,
        ),
        calls: Number(totals[0]?.calls ?? 0),
        errors: [...errors.entries()]
          .sort(([, a], [, b]) => b.count - a.count)
          .map(([type, error]) => ({
            type: errorTypeOfRow(type, null),
            count: error.count,
            lastMessage: error.lastMessage,
            lastAt: error.lastAt.toISOString(),
          })),
        slowest: slowest.map(callOf),
        harnesses: harnesses.map((row) => ({
          harness: row.harness,
          calls: Number(row.calls),
        })),
        parameters: parameters.rows.map((row) => ({
          key: row.key,
          calls: Number(row.calls),
        })),
        samples: samples.map(callOf),
      };
    },

    /** Recent agent sessions in a range, newest first. */
    async sessions(query: McpSessionQuery): Promise<McpSessionList> {
      const at = now();
      const window = windowOf(query.range, at);
      const from = kept(window.current.from, at);
      const rows = await sessionRows(
        and(
          inRange(from, window.current.to, query.harness),
          isNotNull(calls.sessionKey),
        ),
        query.tool ? sql`bool_or(${calls.tool} = ${query.tool})` : undefined,
        mcpAnalyticsLimits.sessionsPageSize,
      );
      return {
        days: Math.min(
          Math.ceil((window.current.to.getTime() - from.getTime()) / dayMs),
          mcpAnalyticsLimits.rawDays,
        ),
        sessions: rows,
      };
    },

    /** One session's calls, in order. */
    async session(key: string): Promise<McpSessionDetail | null> {
      const [[session], rows] = await Promise.all([
        sessionRows(eq(calls.sessionKey, key), undefined, 1),
        db
          .select()
          .from(calls)
          .where(eq(calls.sessionKey, key))
          .orderBy(asc(calls.createdAt), asc(calls.id))
          .limit(mcpAnalyticsLimits.sessionCallsMax),
      ]);
      if (!session) return null;
      return { session, calls: rows.map(callOf) };
    },
  };

  async function sessionRows(
    where: SQL | undefined,
    having: SQL | undefined,
    limit: number,
  ): Promise<McpSession[]> {
    const rows = await db
      .select({
        key: sql<string>`${calls.sessionKey}`,
        startedAt: sql<Date>`min(${calls.createdAt})`,
        endedAt: sql<Date>`max(${calls.createdAt})`,
        calls: sql<number>`count(*)::int`,
        errors: sql<number>`(count(*) filter (where not ${calls.ok}))::int`,
        tools: sql<string[]>`array_agg(distinct ${calls.tool})`,
        harness: sql<
          string | null
        >`(array_agg(${calls.harness} order by ${calls.createdAt} desc))[1]`,
        version: sql<
          string | null
        >`(array_agg(${calls.clientVersion} order by ${calls.createdAt} desc))[1]`,
        userId: sql<
          string | null
        >`(array_agg(${calls.userId} order by ${calls.createdAt} desc))[1]`,
      })
      .from(calls)
      .where(where)
      .groupBy(calls.sessionKey)
      .having(having)
      .orderBy(sql`max(${calls.createdAt}) desc`)
      .limit(limit);
    const ids = [
      ...new Set(rows.flatMap((row) => (row.userId ? [row.userId] : []))),
    ];
    const users = ids.length
      ? await db
          .select({
            id: schema.user.id,
            name: schema.user.name,
            email: schema.user.email,
          })
          .from(schema.user)
          .where(inArray(schema.user.id, ids))
      : [];
    const byId = new Map(users.map((user) => [user.id, user]));
    return rows.map((row) => ({
      key: row.key,
      harness: row.harness,
      clientVersion: row.version,
      user: (row.userId && byId.get(row.userId)) || null,
      explicit: row.key.startsWith("c:"),
      startedAt: new Date(row.startedAt).toISOString(),
      endedAt: new Date(row.endedAt).toISOString(),
      calls: Number(row.calls),
      errors: Number(row.errors),
      tools: [...(row.tools ?? [])].sort(),
    }));
  }
}

function callOf(row: typeof calls.$inferSelect): McpCall {
  return {
    id: row.id,
    tool: row.tool,
    at: row.createdAt.toISOString(),
    ok: row.ok,
    durationMs: row.durationMs,
    errorType: row.ok ? null : errorTypeOfRow(row.errorType, row.errorCode),
    errorMessage: row.errorMessage,
    harness: row.harness,
    clientVersion: row.clientVersion,
    source: row.source,
    sessionKey: row.sessionKey,
    argKeys: row.argKeys ?? [],
    arguments: row.arguments,
    response: row.response,
  };
}
