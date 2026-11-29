import {
  type AgentToolCallResult,
  adminAgentToolListSchema,
  agentProposalListSchema,
  agentToolCallLogSchema,
  agentToolCallResultSchema,
  agentToolListSchema,
  agentToolStatsSchema,
} from "@repo/contracts";
import { queryOptions } from "@tanstack/react-query";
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
export const agentToolStatsOptions = queryOptions({
  queryKey: [...agentToolsKey, "stats"],
  queryFn: ({ signal }) =>
    api("/api/admin/agent-tools/stats", agentToolStatsSchema, signal),
});

/**
 * Calls a tool on the server as the signed-in user. Failures come back as
 * { ok: false, error } rather than throwing, so agents can read them.
 */
export async function callAgentTool(
  name: string,
  input: Record<string, unknown>,
  signal?: AbortSignal,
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
