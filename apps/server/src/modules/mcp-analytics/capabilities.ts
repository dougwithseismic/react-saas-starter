/*
 * Missing capabilities (PRD 113, part B): what agents asked for with
 * request_capability, and tool names they called that no tool has, for
 * Agents → Analytics → Missing. A request joins the group of earlier ones
 * worded alike when it's stored (wording.ts), so the groups never move
 * once made; an admin marks a group planned, built (with the tool it
 * became) or won't do. Requests are kept 90 days. Agents' ratings and notes
 * about the server come with the same tool and are read here too.
 */
import {
  type McpCapabilityMark,
  type McpCapabilityStatus,
  type McpCapabilityUpdate,
  type McpMissingGroup,
  type McpMissingList,
  type McpUsageQuery,
  mcpAnalyticsLimits,
  mcpInvalidName,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  schema,
  sql,
} from "@repo/db";
import { kept, windowOf } from "./report.js";
import { busiest, dayMs, inRange } from "./rollups.js";
import { sampleRequests } from "./samples.js";
import { alike, commonest, likeness, wordsOf } from "./wording.js";

const {
  agentCapabilityRequests: requests,
  agentCapabilityGroups: groups,
  agentToolCalls: calls,
} = schema;

/** The group key of a request that only rated the server. */
const feedbackOnly = "feedback";
// Groups a new request is compared with: the newest this many.
const groupsCompared = 500;
// Requests read for a Missing list, newest first.
const requestsRead = 5000;
const examplesShown = 3;
const notesShown = 20;

type CapabilityRow = typeof requests.$inferInsert;

export function createCapabilities(
  db: Database,
  options: {
    now: () => Date;
    isTool: (name: string) => boolean;
  },
) {
  const { now } = options;
  const since = (at: Date) =>
    new Date(at.getTime() - mcpAnalyticsLimits.capabilityDays * dayMs);

  /**
   * The group a request worded like `text` joins: the most alike of the
   * newest groups' first requests, if alike enough. Null starts one. Never
   * the sample activity's, which the demo login reads whole.
   */
  async function groupFor(text: string, at: Date) {
    const words = wordsOf(text);
    if (words.size === 0) return null;
    const firsts = await db.execute<{ key: string; text: string }>(sql`
      select key, text from (
        select distinct on (${requests.groupKey}) ${requests.groupKey} as key,
          coalesce(${requests.wanted}, ${requests.goal}) as text,
          ${requests.createdAt} as at
        from ${requests}
        where ${requests.groupKey} <> ${feedbackOnly}
          and ${requests.createdAt} >= ${since(at)}
          and not (${sampleRequests})
        order by ${requests.groupKey}, ${requests.createdAt}
      ) firsts
      order by at desc
      limit ${groupsCompared}`);
    let best: { key: string; score: number } | null = null;
    for (const row of firsts.rows) {
      const score = likeness(words, wordsOf(row.text ?? ""));
      if (score >= alike && (!best || score > best.score))
        best = { key: row.key, score };
    }
    return best?.key ?? null;
  }

  /** How many requests this caller made in the last hour. */
  async function recentFrom(callerKey: string, at: Date) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(requests)
      .where(
        and(
          eq(requests.callerKey, callerKey),
          gte(requests.createdAt, new Date(at.getTime() - 3_600_000)),
        ),
      );
    return Number(row?.count ?? 0);
  }

  /** Stores a request in its group (a new one if none is alike). */
  async function store(row: Omit<CapabilityRow, "groupKey">, at: Date) {
    const text = row.wanted ?? row.goal;
    const groupKey = text
      ? ((await groupFor(text, at)) ?? `r:${row.id}`)
      : feedbackOnly;
    await db.insert(requests).values({ ...row, groupKey, createdAt: at });
    return groupKey;
  }

  /** Each group's status, by key. */
  async function statusesOf(keys: string[]) {
    if (keys.length === 0) return new Map<string, typeof groups.$inferSelect>();
    const rows = await db
      .select()
      .from(groups)
      .where(inArray(groups.key, keys));
    return new Map(rows.map((row) => [row.key, row]));
  }

  return {
    recentFrom,
    store,

    /**
     * Requests and unknown tools in the range, most asked first, with each
     * group's status, and agents' ratings and notes. Unknown tools are read
     * from each call, so 90 days shows the 30 the log keeps.
     */
    async missing(query: McpUsageQuery): Promise<McpMissingList> {
      const at = now();
      const window = windowOf(query.range, at);
      const { from, to } = window.current;
      const inWindow = and(
        gte(requests.createdAt, from),
        lt(requests.createdAt, to),
        query.harness ? eq(requests.harness, query.harness) : undefined,
      );
      // Names no tool has that agents called, read from each call.
      const unknownIn = sql`${inRange(kept(from, at), to, query.harness)}
        and ${calls.errorType} = 'unknown_tool' and ${calls.tool} <> ${mcpInvalidName}`;
      const [rows, unknownTotals, unknownExamples] = await Promise.all([
        db
          .select()
          .from(requests)
          .where(inWindow)
          .orderBy(desc(requests.createdAt))
          .limit(requestsRead),
        db.execute<{
          tool: string;
          count: number;
          callers: number;
          last_at: string;
        }>(sql`
          select ${calls.tool} as tool, count(*)::int as count,
            count(distinct ${calls.callerKey})::int as callers,
            max(${calls.createdAt}) as last_at
          from ${calls} where ${unknownIn}
          group by 1`),
        db.execute<{
          tool: string;
          intent: string | null;
          harness: string | null;
          session_key: string | null;
          at: string;
        }>(sql`
          select tool, intent, harness, session_key, at from (
            select ${calls.tool} as tool, ${calls.intent} as intent,
              ${calls.harness} as harness, ${calls.sessionKey} as session_key,
              ${calls.createdAt} as at,
              row_number() over (partition by ${calls.tool} order by ${calls.createdAt} desc) as rank
            from ${calls} where ${unknownIn}
          ) c
          where rank <= ${examplesShown}
          order by at desc`),
      ]);

      const byGroup = new Map<string, (typeof rows)[number][]>();
      for (const row of rows) {
        if (row.groupKey === feedbackOnly) continue;
        const list = byGroup.get(row.groupKey) ?? [];
        list.push(row);
        byGroup.set(row.groupKey, list);
      }
      // A tool made since is no longer missing.
      const unknown = unknownTotals.rows.filter(
        (row) => !options.isTool(row.tool),
      );
      const examplesOf = new Map<string, McpMissingGroup["examples"]>();
      for (const row of unknownExamples.rows)
        examplesOf.set(row.tool, [
          ...(examplesOf.get(row.tool) ?? []),
          {
            goal: row.intent,
            wanted: null,
            harness: row.harness,
            sessionKey: row.session_key,
            at: new Date(row.at).toISOString(),
          },
        ]);
      const keys = [
        ...byGroup.keys(),
        ...unknown.map((row) => `tool:${row.tool}`),
      ];
      const statuses = await statusesOf(keys);
      const statusOf = (key: string) => {
        const row = statuses.get(key);
        return {
          status: (row?.status ?? "open") as McpCapabilityStatus,
          builtTool: row?.builtTool ?? null,
          updatedAt: row?.updatedAt.toISOString() ?? null,
        };
      };

      const requested: McpMissingGroup[] = [...byGroup].map(([key, list]) => {
        const suggested = new Map<string, number>();
        for (const row of list)
          for (const tool of row.suggested)
            suggested.set(tool, (suggested.get(tool) ?? 0) + 1);
        return {
          key,
          kind: "request",
          label: commonest(list.flatMap((row) => row.wanted ?? row.goal ?? [])),
          count: list.length,
          callers: new Set(list.map((row) => row.callerKey ?? row.id)).size,
          lastAt: (list[0]?.createdAt ?? at).toISOString(),
          examples: list.slice(0, examplesShown).map((row) => ({
            goal: row.goal,
            wanted: row.wanted,
            harness: row.harness,
            sessionKey: row.sessionKey,
            at: row.createdAt.toISOString(),
          })),
          suggested: [...suggested]
            .sort(busiest)
            .slice(0, mcpAnalyticsLimits.closestTools)
            .map(([tool]) => tool),
          ...statusOf(key),
        };
      });
      const called: McpMissingGroup[] = unknown.map((row) => ({
        key: `tool:${row.tool}`,
        kind: "unknown_tool",
        label: row.tool,
        count: Number(row.count),
        callers: Number(row.callers),
        lastAt: new Date(row.last_at).toISOString(),
        // What the agent said it was doing when it tried the name.
        examples: examplesOf.get(row.tool) ?? [],
        suggested: [],
        ...statusOf(`tool:${row.tool}`),
      }));

      const rated = rows.filter((row) => row.rating !== null);
      return {
        range: query.range,
        groups: [...requested, ...called]
          .sort(
            (a, b) =>
              b.count - a.count ||
              b.callers - a.callers ||
              b.lastAt.localeCompare(a.lastAt),
          )
          .slice(0, mcpAnalyticsLimits.missingGroups),
        feedback: {
          ratings: rated.length,
          average: rated.length
            ? Math.round(
                (rated.reduce((sum, row) => sum + (row.rating ?? 0), 0) /
                  rated.length) *
                  10,
              ) / 10
            : null,
          notes: rows
            .flatMap((row) =>
              row.feedback
                ? [
                    {
                      rating: row.rating,
                      note: row.feedback,
                      harness: row.harness,
                      sessionKey: row.sessionKey,
                      at: row.createdAt.toISOString(),
                    },
                  ]
                : [],
            )
            .slice(0, notesShown),
        },
      };
    },

    /**
     * Marks a group: open takes its mark away. Null when there's no such
     * group (no request in the last 90 days, or a name no call used).
     */
    async update(
      key: string,
      change: McpCapabilityUpdate,
      adminId: string,
    ): Promise<McpCapabilityMark | null> {
      const tool = key.startsWith("tool:") ? key.slice(5) : null;
      const [found] = tool
        ? await db
            .select({ id: calls.id })
            .from(calls)
            .where(
              and(eq(calls.tool, tool), eq(calls.errorType, "unknown_tool")),
            )
            .limit(1)
        : await db
            .select({ id: requests.id })
            .from(requests)
            .where(
              and(
                eq(requests.groupKey, key),
                ne(requests.groupKey, feedbackOnly),
              ),
            )
            .limit(1);
      if (!found) return null;
      if (change.status === "open") {
        await db.delete(groups).where(eq(groups.key, key));
        return { status: "open", builtTool: null, updatedAt: null };
      }
      const values = {
        status: change.status,
        builtTool:
          change.status === "built" ? (change.builtTool ?? null) : null,
        updatedBy: adminId,
        updatedAt: now(),
      };
      await db
        .insert(groups)
        .values({ key, ...values })
        .onConflictDoUpdate({ target: groups.key, set: values });
      return {
        status: values.status,
        builtTool: values.builtTool,
        updatedAt: values.updatedAt.toISOString(),
      };
    },

    /**
     * Requests older than 90 days, then the marks on groups with no request
     * left. Marks on unknown tools stay: a name may be called again.
     */
    async prune(at: Date) {
      await db.delete(requests).where(lt(requests.createdAt, since(at)));
      await db
        .delete(groups)
        .where(
          and(
            sql`${groups.key} like 'r:%'`,
            sql`not exists (select 1 from ${requests} where ${requests.groupKey} = ${groups.key})`,
          ),
        );
    },
  };
}
