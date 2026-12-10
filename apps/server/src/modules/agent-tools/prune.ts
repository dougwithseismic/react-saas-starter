/*
 * The agent tool log's upkeep (PRD 113), from the server's hourly schedule
 * (src/index.ts) and never in a request: finished days of calls roll up
 * into MCP analytics' daily rollups, a day at a time, then calls and
 * approval proposals older than 30 days go, and jobs for your agent
 * finished over 90 days ago (PRD 152); last, sample activity, where
 * it's installed, gets the calls made since the last hour (part A2), so a
 * failure there costs no rollup or prune (the schedule logs it). The hour
 * is claimed in job_runs, so one server does it each hour.
 */
import { agentToolLimits } from "@repo/contracts";
import { type Database, lt, schema, sql } from "@repo/db";
import { pruneAgentJobs } from "../agent-jobs/service.js";
import type { McpAnalytics } from "../mcp-analytics/index.js";
import { dayMs } from "../mcp-analytics/rollups.js";
import { topUpSampleActivity } from "../mcp-analytics/samples.js";

const hourMs = 3_600_000;
const agentToolsPruneJob = "agent-tools-prune";

/** Rolls up and prunes now, unclaimed. */
export async function pruneAgentTools(
  db: Database,
  analytics: McpAnalytics,
  at: Date,
) {
  await analytics.prune(at);
  // Proposals hold their input, so they go after the same 30 days.
  const cutoff = new Date(at.getTime() - agentToolLimits.days * dayMs);
  await db
    .delete(schema.agentToolProposals)
    .where(lt(schema.agentToolProposals.createdAt, cutoff));
  // Jobs for your agent (PRD 152) finished over 90 days ago.
  await pruneAgentJobs(db, at);
  await topUpSampleActivity(db, at);
}

/** Runs the upkeep if no server has this hour yet; false if one has. */
export async function pruneAgentToolsHourly(
  db: Database,
  analytics: McpAnalytics,
  at = new Date(),
) {
  const hour = new Date(Math.floor(at.getTime() / hourMs) * hourMs);
  const claimed = await db
    .insert(schema.jobRuns)
    .values({ name: agentToolsPruneJob, lastRunAt: at })
    .onConflictDoUpdate({
      target: schema.jobRuns.name,
      set: { lastRunAt: at },
      setWhere: sql`${schema.jobRuns.lastRunAt} < ${hour.toISOString()}`,
    })
    .returning({ name: schema.jobRuns.name });
  if (!claimed.length) return false;
  await pruneAgentTools(db, analytics, at);
  return true;
}
