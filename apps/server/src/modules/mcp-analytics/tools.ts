/*
 * MCP usage for agents (PRD 113): the numbers on Admin → Agents → Analytics,
 * so an admin can ask their agent which tools fail, which are slow and
 * which clients call. Read-only and admin-only, like the tab.
 */
import { mcpUsageQuerySchema } from "@repo/contracts";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
} from "../agent-tools/registry.js";
import type { McpAnalytics } from "./index.js";

const { range, harness } = mcpUsageQuerySchema.shape;
const usageInputSchema = mcpUsageQuerySchema
  .extend({
    range: range.describe(
      "How far back: 24h, 7d or 30d read each call; 90d reads the daily rollups. Compared with the range before it.",
    ),
    harness: harness.describe(
      'Only calls from one harness, as named in the result\'s `harnesses` (for example "Claude Code" or "Cursor").',
    ),
  })
  .strict();

export function mcpAnalyticsTools({
  mcpAnalytics,
}: {
  mcpAnalytics?: McpAnalytics;
}): AgentTool[] {
  return [
    defineTool({
      name: "get_mcp_usage",
      title: "Get MCP usage",
      description:
        "How agents use this app's MCP server over a range, against the range before: calls, error rate, p50 and p95 latency, agent sessions and callers; each tool's calls, errors, latency, top harness and last error; each client (harness and version) with its tools/list calls and failing tool. The same numbers as Admin → Agents → Analytics.",
      audience: "admin",
      input: usageInputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async handler(input) {
        if (!mcpAnalytics)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "MCP analytics aren't available here",
            503,
          );
        return mcpAnalytics.report.usage(input);
      },
    }),
  ];
}
