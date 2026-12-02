/*
 * The numbers behind Agents → Analytics and get_mcp_usage (PRD 113), so
 * both say the same. Ranges up to 30 days read each call, with exact
 * percentiles. 90 days, and a previous period older than the call log
 * keeps, read the daily rollups plus today's calls, with percentiles from
 * their latency buckets. Drawers and sessions read each call, so they
 * reach back 30 days at most.
 */
import {
  type McpCall,
  type McpClientUsage,
  type McpErrorType,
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
  unknownHarness,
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
  dayOf,
  rollUp,
  startOfDay,
  type UsageRow,
  usageRows,
} from "./rollups.js";

const hourMs = 3_600_000;
const dayMs = 86_400_000;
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

type Totals = {
  calls: number;
  errors: number;
  p50: number | null;
  p95: number | null;
};
type Stats = {
  totals: Totals & { sessions: number; callers: number };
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
      last: Date | null;
      toolErrors: Map<string, number>;
    }
  >;
};

const harnessOf = sql`coalesce(${calls.harness}, ${unknownHarness})`;
const rawWhere = (period: Period, harness?: string) =>
  and(
    gte(calls.createdAt, period.from),
    lt(calls.createdAt, period.to),
    harness ? sql`${harnessOf} = ${harness}` : undefined,
  );
const round = (value: unknown) =>
  value === null || value === undefined ? null : Math.round(Number(value));
const clientId = (harness: string, version: string) => `${harness}\n${version}`;

/** One period from each call: exact percentiles, by grouping sets. */
async function rawStats(
  db: Database,
  period: Period,
  size: number,
  harness?: string,
): Promise<Stats> {
  const result = await db.execute<{
    g: number;
    tool: string | null;
    harness: string | null;
    version: string | null;
    bucket: string | null;
    calls: number;
    errors: number;
    p50: number | null;
    p95: number | null;
    sessions: number;
    callers: number;
    last: Date | string | null;
  }>(sql`
    select grouping(tool, harness, version, bucket)::int as g, tool, harness,
      version, bucket, count(*)::int as calls,
      (count(*) filter (where not ok))::int as errors,
      percentile_cont(0.5) within group (order by duration_ms) as p50,
      percentile_cont(0.95) within group (order by duration_ms) as p95,
      count(distinct session_key)::int as sessions,
      count(distinct caller_key)::int as callers,
      max(created_at) as last
    from (
      select ${calls.tool} as tool, ${harnessOf} as harness,
        coalesce(${calls.clientVersion}, '') as version,
        (floor(extract(epoch from ${calls.createdAt}) * 1000 / ${sql.raw(String(size))}) * ${sql.raw(String(size))})::bigint as bucket,
        ${calls.ok} as ok, ${calls.durationMs} as duration_ms,
        ${calls.sessionKey} as session_key, ${calls.callerKey} as caller_key,
        ${calls.createdAt} as created_at
      from ${calls} where ${rawWhere(period, harness)}
    ) c
    group by grouping sets ((), (tool), (harness, version), (bucket),
      (tool, bucket), (tool, harness), (harness, version, tool))`);
  const stats = emptyStats();
  for (const row of result.rows) {
    const totals = {
      calls: Number(row.calls),
      errors: Number(row.errors),
      p50: round(row.p50),
      p95: round(row.p95),
    };
    const tool = row.tool ?? "";
    switch (Number(row.g)) {
      case 15:
        stats.totals = {
          ...totals,
          sessions: Number(row.sessions),
          callers: Number(row.callers),
        };
        break;
      case 7:
        Object.assign(toolOf(stats, tool), totals);
        break;
      case 9:
        Object.assign(clientOf(stats, row.harness ?? "", row.version ?? ""), {
          ...totals,
          last: row.last ? new Date(row.last) : null,
        });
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
      p50: null,
      p95: null,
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
      p50: null,
      p95: null,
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
      p50: null,
      p95: null,
      last: null,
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
  await rollUp(db, now);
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
      p50: null,
      p95: null,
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
  stats.totals.p50 = percentileOf(all, 0.5);
  stats.totals.p95 = percentileOf(all, 0.95);
  stats.totals.sessions = people.sessions;
  stats.totals.callers = people.callers;
  for (const [start, day] of stats.series) {
    const histogram = byDay.get(start) ?? [];
    day.p50 = percentileOf(histogram, 0.5);
    day.p95 = percentileOf(histogram, 0.95);
  }
  for (const [name, tool] of stats.tools) {
    const histogram = byTool.get(name) ?? [];
    tool.p50 = percentileOf(histogram, 0.5);
    tool.p95 = percentileOf(histogram, 0.95);
  }
  for (const [id, client] of stats.clients) {
    const histogram = byClient.get(id) ?? [];
    client.p50 = percentileOf(histogram, 0.5);
    client.p95 = percentileOf(histogram, 0.95);
  }
  return stats;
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
    ? sql` union all select ${calls.callerKey}, ${calls.sessionKey} from ${calls} where ${rawWhere(live, harness)}`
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

function totalsOf(stats: Stats): McpTotals {
  const { calls, errors, p50, p95, sessions, callers } = stats.totals;
  return {
    calls,
    errors,
    errorRate: calls ? errors / calls : 0,
    p50Ms: p50,
    p95Ms: p95,
    sessions,
    callers,
  };
}

export type ReportOptions = {
  now: () => Date;
  // Whether a tool by this name exists now.
  isTool: (name: string) => boolean;
};

export function createReport(db: Database, options: ReportOptions) {
  const { now } = options;

  async function statsFor(
    period: Period,
    size: number,
    at: Date,
    harness?: string,
  ) {
    return period.from >= rawFrom(at)
      ? { stats: await rawStats(db, period, size, harness), rollups: false }
      : { stats: await rollupStats(db, period, at, harness), rollups: true };
  }

  /** The last error of each tool in a period, from the calls still kept. */
  async function lastErrors(period: Period, at: Date, harness?: string) {
    const from = period.from > rawFrom(at) ? period.from : rawFrom(at);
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
        and(rawWhere({ from, to: period.to }, harness), eq(calls.ok, false)),
      )
      .orderBy(calls.tool, desc(calls.createdAt));
    return new Map(rows.map((row) => [row.tool, row]));
  }

  /** When each client was last seen, from the calls still kept. */
  async function lastSeen(period: Period, at: Date, harness?: string) {
    const from = period.from > rawFrom(at) ? period.from : rawFrom(at);
    const rows = await db
      .select({
        harness: sql<string>`${harnessOf}`,
        version: sql<string>`coalesce(${calls.clientVersion}, '')`,
        last: sql<Date>`max(${calls.createdAt})`,
      })
      .from(calls)
      .where(rawWhere({ from, to: period.to }, harness))
      .groupBy(sql`1`, sql`2`);
    return new Map(
      rows.map((row) => [clientId(row.harness, row.version), row.last]),
    );
  }

  /** tools/list, server/discover and initialize, per client, on the period's days. */
  async function lists(period: Period, harness?: string) {
    const rows = await db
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
    return new Map(
      rows.map((row) => [
        clientId(row.harness, row.version),
        Number(row.count),
      ]),
    );
  }

  async function harnessesIn(period: Period, rollups: boolean, at: Date) {
    const fromCalls = db
      .selectDistinct({ harness: sql<string>`${harnessOf}` })
      .from(calls)
      .where(
        rawWhere({
          from: rollups ? startOfDay(at) : period.from,
          to: period.to,
        }),
      );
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
          statsFor(window.previous, window.size, at, harness),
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
            errorRate: entry.calls ? entry.errors / entry.calls : 0,
            p50Ms: entry.p50,
            p95Ms: entry.p95,
            topHarness: top?.[0] ?? null,
            lastError: last
              ? {
                  type: mcpErrorTypeSchema
                    .catch("tool_error")
                    .parse(last.type ?? errorTypeFromCode(last.code)),
                  message: last.message,
                  at: last.at.toISOString(),
                }
              : null,
            series: window.starts.map((start) => entry.series.get(start) ?? 0),
          };
        });
      // Clients that only listed tools count too.
      for (const id of listed.keys()) {
        const [name = "", version = ""] = id.split("\n");
        clientOf(stats, name, version);
      }
      const clients: McpClientUsage[] = [...stats.clients.values()]
        .map((entry) => {
          const id = clientId(entry.harness, entry.version);
          const failing = [...entry.toolErrors.entries()].sort(
            ([a, x], [b, y]) => y - x || a.localeCompare(b),
          )[0];
          const last = seen.get(id) ?? entry.last;
          return {
            harness: entry.harness,
            clientVersion: entry.version || null,
            calls: entry.calls,
            errors: entry.errors,
            errorRate: entry.calls ? entry.errors / entry.calls : 0,
            p50Ms: entry.p50,
            p95Ms: entry.p95,
            lists: listed.get(id) ?? 0,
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
        totals: totalsOf(stats),
        previous: totalsOf(previous.stats),
        series: window.starts.map((start) => {
          const bucket = stats.series.get(start);
          return {
            at: new Date(start).toISOString(),
            calls: bucket?.calls ?? 0,
            errors: bucket?.errors ?? 0,
            p95Ms: bucket?.p95 ?? null,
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
      const period = {
        from:
          window.current.from > rawFrom(at) ? window.current.from : rawFrom(at),
        to: window.current.to,
      };
      const where = and(rawWhere(period, query.harness), eq(calls.tool, name));
      const [
        totals,
        errors,
        lastMessages,
        slowest,
        harnesses,
        parameters,
        samples,
      ] = await Promise.all([
        db
          .select({ calls: sql<number>`count(*)::int` })
          .from(calls)
          .where(where),
        db
          .select({
            type: sql<string>`coalesce(${calls.errorType}, 'tool_error')`,
            count: sql<number>`count(*)::int`,
            lastAt: sql<Date>`max(${calls.createdAt})`,
          })
          .from(calls)
          .where(and(where, eq(calls.ok, false)))
          .groupBy(sql`1`)
          .orderBy(sql`2 desc`),
        db
          .selectDistinctOn([calls.errorType], {
            type: calls.errorType,
            message: calls.errorMessage,
          })
          .from(calls)
          .where(and(where, eq(calls.ok, false)))
          .orderBy(calls.errorType, desc(calls.createdAt)),
        db
          .select()
          .from(calls)
          .where(where)
          .orderBy(desc(calls.durationMs), desc(calls.createdAt))
          .limit(mcpAnalyticsLimits.slowestCalls),
        db
          .select({
            harness: sql<string>`${harnessOf}`,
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
      const messages = new Map(
        lastMessages.map((row) => [row.type ?? "tool_error", row.message]),
      );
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
        errors: errors.map((row) => ({
          type: mcpErrorTypeSchema.catch("tool_error").parse(row.type),
          count: Number(row.count),
          lastMessage: messages.get(row.type) ?? null,
          lastAt: new Date(row.lastAt).toISOString(),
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
      const from =
        window.current.from > rawFrom(at) ? window.current.from : rawFrom(at);
      const rows = await sessionRows(
        and(
          rawWhere({ from, to: window.current.to }, query.harness),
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
      const [session] = await sessionRows(
        eq(calls.sessionKey, key),
        undefined,
        1,
      );
      if (!session) return null;
      const rows = await db
        .select()
        .from(calls)
        .where(eq(calls.sessionKey, key))
        .orderBy(asc(calls.createdAt), asc(calls.id))
        .limit(mcpAnalyticsLimits.sessionCallsMax);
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

/** A call before PRD 113 has an error code but no type. */
function errorTypeFromCode(code: string | null): McpErrorType {
  return code === "NOT_FOUND" ? "not_found" : "tool_error";
}

function callOf(row: typeof calls.$inferSelect): McpCall {
  return {
    id: row.id,
    tool: row.tool,
    at: row.createdAt.toISOString(),
    ok: row.ok,
    durationMs: row.durationMs,
    errorType: row.ok
      ? null
      : mcpErrorTypeSchema
          .catch("tool_error")
          .parse(row.errorType ?? errorTypeFromCode(row.errorCode)),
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

export type McpReport = ReturnType<typeof createReport>;
