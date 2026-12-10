import {
  type AgentJobStatus,
  type AgentToolCallResult,
  adminAgentToolListSchema,
  agentJobListSchema,
  agentJobScheduleListSchema,
  agentJobSchema,
  agentProposalListSchema,
  agentToolCallLogSchema,
  agentToolCallResultSchema,
  agentToolListSchema,
  agentToolStatsSchema,
  type McpSessionQuery,
  type McpUsageQuery,
  mcpAnalyticsSettingsSchema,
  mcpIntentListSchema,
  mcpMissingListSchema,
  mcpSessionDetailSchema,
  mcpSessionListSchema,
  mcpToolDetailSchema,
  mcpUsageSchema,
} from "@repo/contracts";
import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
} from "@tanstack/react-query";
import { api } from "../../lib/api";

export const agentToolsKey = ["agent-tools"] as const;

/** The tools this visitor may use, keyed by who is signed in. */
export const agentToolsOptions = (userId: string | null) =>
  queryOptions({
    queryKey: [...agentToolsKey, "list", userId ?? "signed-out"],
    queryFn: ({ signal }) =>
      api("/api/agent/tools", agentToolListSchema, signal),
    // An admin's change reaches open pages within a minute, or on focus.
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

export const adminAgentToolsOptions = queryOptions({
  queryKey: [...agentToolsKey, "admin"],
  queryFn: ({ signal }) =>
    api("/api/admin/agent-tools", adminAgentToolListSchema, signal),
});
export const agentToolCallsOptions = queryOptions({
  queryKey: [...agentToolsKey, "calls"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/agent-tools/calls?limit=50",
      agentToolCallLogSchema,
      signal,
    ),
});
export const agentProposalsOptions = queryOptions({
  queryKey: [...agentToolsKey, "proposals"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/agent-tools/proposals?limit=30",
      agentProposalListSchema,
      signal,
    ),
});
// Agents → Jobs (PRD 152): the run log, a status at a time, and the
// schedules. An open job changes as agents claim it, so the log looks again
// each half minute while the page is open.
export const agentJobsKey = [...agentToolsKey, "jobs"] as const;
export const agentJobsOptions = (status: AgentJobStatus | undefined) =>
  infiniteQueryOptions({
    queryKey: [...agentJobsKey, "list", status ?? "all"],
    queryFn: ({ signal, pageParam }) =>
      api(
        `/api/admin/agent-jobs?${queryString({ status, after: pageParam })}`,
        agentJobListSchema,
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
export const agentJobOptions = (jobId: string) =>
  queryOptions({
    queryKey: [...agentJobsKey, "job", jobId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/agent-jobs/${encodeURIComponent(jobId)}`,
        agentJobSchema,
        signal,
      ),
  });
export const agentJobSchedulesOptions = queryOptions({
  queryKey: [...agentJobsKey, "schedules"],
  queryFn: ({ signal }) =>
    api("/api/admin/agent-jobs/schedules", agentJobScheduleListSchema, signal),
});

export const agentToolStatsOptions = queryOptions({
  queryKey: [...agentToolsKey, "stats"],
  queryFn: ({ signal }) =>
    api("/api/admin/agent-tools/stats", agentToolStatsSchema, signal),
});

// Agents → Analytics (PRD 113). A new range or filter keeps the last
// numbers on screen until the new ones arrive, so nothing jumps.
const mcpAnalyticsKey = [...agentToolsKey, "analytics"] as const;
const queryString = (query: Record<string, string | undefined>) =>
  new URLSearchParams(
    Object.entries(query).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  ).toString();
export const mcpUsageOptions = (query: McpUsageQuery) =>
  queryOptions({
    queryKey: [...mcpAnalyticsKey, "usage", query.range, query.harness ?? null],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/usage?${queryString(query)}`,
        mcpUsageSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
export const mcpToolOptions = (name: string, query: McpUsageQuery) =>
  queryOptions({
    queryKey: [
      ...mcpAnalyticsKey,
      "tool",
      name,
      query.range,
      query.harness ?? null,
    ],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/tools/${encodeURIComponent(name)}?${queryString(query)}`,
        mcpToolDetailSchema,
        signal,
      ),
  });
export const mcpSessionsOptions = (query: McpSessionQuery) =>
  queryOptions({
    queryKey: [
      ...mcpAnalyticsKey,
      "sessions",
      query.range,
      query.harness ?? null,
      query.tool ?? null,
    ],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/sessions?${queryString(query)}`,
        mcpSessionListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
export const mcpSessionOptions = (key: string) =>
  queryOptions({
    queryKey: [...mcpAnalyticsKey, "session", key],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/sessions/${encodeURIComponent(key)}`,
        mcpSessionDetailSchema,
        signal,
      ),
  });
// What agents said they were doing, and what they didn't find (part B).
export const mcpIntentsOptions = (query: McpUsageQuery) =>
  queryOptions({
    queryKey: [
      ...mcpAnalyticsKey,
      "intents",
      query.range,
      query.harness ?? null,
    ],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/intents?${queryString(query)}`,
        mcpIntentListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
export const mcpMissingKey = [...mcpAnalyticsKey, "missing"] as const;
export const mcpMissingOptions = (query: McpUsageQuery) =>
  queryOptions({
    queryKey: [...mcpMissingKey, query.range, query.harness ?? null],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/mcp-analytics/missing?${queryString(query)}`,
        mcpMissingListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });
export const mcpAnalyticsSettingsOptions = queryOptions({
  queryKey: [...mcpAnalyticsKey, "settings"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/mcp-analytics/settings",
      mcpAnalyticsSettingsSchema,
      signal,
    ),
});

/**
 * Calls a tool on the server as the signed-in user. Failures come back as
 * { ok: false, error } rather than throwing, so agents can read them. The
 * call log names the client: the site's WebMCP tools, or Admin → Agents.
 */
export async function callAgentTool(
  name: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
  client: "webmcp" | "admin" = "webmcp",
): Promise<AgentToolCallResult> {
  try {
    const response = await fetch(
      `/api/agent/tools/${encodeURIComponent(name)}`,
      {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Agent-Client": client,
        },
        body: JSON.stringify({ input }),
        signal,
      },
    );
    const parsed = agentToolCallResultSchema.safeParse(await response.json());
    if (parsed.success) return parsed.data;
  } catch (error) {
    if (signal?.aborted) throw error;
  }
  return {
    ok: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "The tool could not be reached",
    },
  };
}
