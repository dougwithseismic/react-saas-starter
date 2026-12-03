import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Agent tools (PRD 29). The tools themselves are defined in code; a row here
// is an admin's override. Without one, a read-only tool is enabled and a tool
// that writes is not.
export const agentToolSettings = pgTable("agent_tool_settings", {
  name: text("name").primaryKey(),
  enabled: boolean("enabled").notNull(),
  // An enabled tool that writes queues each call for an admin (PRD 51).
  requiresApproval: boolean("requires_approval").default(false).notNull(),
  // Replaces the description in code when set.
  description: text("description"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// One row per call, including calls to a tool that doesn't exist. Only the
// input's key names are kept; the input itself (it may hold personal data)
// only with full capture on (PRD 113), redacted. Rows older than 30 days are
// pruned; the daily rollups below keep the trend.
export const agentToolCalls = pgTable(
  "agent_tool_calls",
  {
    id: text("id").primaryKey(),
    tool: text("tool").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // The caller's audience: public, user or admin.
    audience: text("audience").notNull(),
    // api or mcp.
    source: text("source").notNull(),
    ok: boolean("ok").notNull(),
    durationMs: integer("duration_ms").notNull(),
    errorCode: text("error_code"),
    // The client as it named itself (MCP metadata, else its user agent),
    // the harness that matched (packages/contracts/src/mcp-analytics.ts)
    // and the protocol revision it spoke.
    clientName: text("client_name"),
    clientVersion: text("client_version"),
    harness: text("harness"),
    protocolVersion: text("protocol_version"),
    // A failed call's type (unknown_tool, forbidden, timeout…) and its
    // message, redacted, at most 500 characters.
    errorType: text("error_type"),
    errorMessage: text("error_message"),
    // Who called: u:<user id>, or n:<hashed network key> for a visitor.
    // Null once the user deletes their account.
    callerKey: text("caller_key"),
    // The agent session: the client's conversation id, else calls by one
    // caller from one harness less than 30 minutes apart.
    sessionKey: text("session_key"),
    argKeys: text("arg_keys").array(),
    // Full capture only: redacted, at most 2 KB each.
    arguments: text("arguments"),
    response: text("response"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("agent_tool_calls_created_idx").on(t.createdAt),
    index("agent_tool_calls_tool_created_idx").on(t.tool, t.createdAt),
    index("agent_tool_calls_caller_idx").on(
      t.callerKey,
      t.harness,
      t.createdAt,
    ),
    index("agent_tool_calls_session_idx").on(t.sessionKey, t.createdAt),
    // Sample agent activity (PRD 113, part A2): its calls are the ids that
    // start sample_mcp_, as `sampleCalls` in the server's
    // mcp-analytics/samples.ts writes the same pattern out, so reports and
    // the removal read only them.
    index("agent_tool_calls_sample_idx")
      .on(t.createdAt)
      .where(sql`${t.id} like 'sample\\_mcp\\_%'`),
  ],
);

// MCP analytics' daily rollups (PRD 113), one row per UTC day, tool,
// harness and client version, written from the call log for each finished
// day and kept 13 months. `latency` counts calls per duration bucket
// (apps/server/src/modules/mcp-analytics/histogram.ts), so days add up.
export const mcpUsageDaily = pgTable(
  "mcp_usage_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    tool: text("tool").notNull(),
    harness: text("harness").notNull(),
    // Empty when the client gave none.
    clientVersion: text("client_version").notNull().default(""),
    calls: integer("calls").notNull(),
    errors: integer("errors").notNull(),
    p50Ms: integer("p50_ms").notNull(),
    p95Ms: integer("p95_ms").notNull(),
    latency: integer("latency").array().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.tool, t.harness, t.clientVersion] })],
);

// How many callers and agent sessions each day had, per harness, and with
// harness "" across them all. Counts only: who called stays in the call log
// and goes with it after 30 days.
export const mcpCallersDaily = pgTable(
  "mcp_callers_daily",
  {
    day: date("day", { mode: "string" }).notNull(),
    harness: text("harness").notNull(),
    callers: integer("callers").notNull(),
    sessions: integer("sessions").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.harness] })],
);

// tools/list, server/discover and initialize requests, counted per day,
// harness and client version as they come in; kept 13 months.
export const mcpListCounts = pgTable(
  "mcp_list_counts",
  {
    day: date("day", { mode: "string" }).notNull(),
    harness: text("harness").notNull(),
    clientVersion: text("client_version").notNull().default(""),
    method: text("method").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.day, t.harness, t.clientVersion, t.method],
    }),
  ],
);

// MCP analytics' settings, one row ("mcp"). Without it, nothing is captured
// beyond key names and sending to PostHog is on (when a key is set).
export const mcpAnalyticsSettings = pgTable("mcp_analytics_settings", {
  id: text("id").primaryKey(),
  captureArguments: boolean("capture_arguments").notNull().default(false),
  sendToPostHog: boolean("send_to_posthog").notNull().default(true),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A call to a tool in approval mode (PRD 51), stored with its input until an
// admin approves or declines it. A starter tool then runs as the admin; a
// buyer's own tool (PRD 105, part C1) runs as the person who asked. Pending
// rows older than 7 days read as expired.
export const agentToolProposals = pgTable(
  "agent_tool_proposals",
  {
    id: text("id").primaryKey(),
    tool: text("tool").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(),
    // Where a buyer's tool was asked from, as it runs as the person who
    // asked: the organisation they acted in (none when they had none) and
    // their address and browser, for the audit entry. Empty for the
    // starter's tools. No foreign key, as in the audit log: an organisation
    // deleted before approval refuses the run rather than reading as none.
    organizationId: text("organization_id"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    // pending, approved, declined, failed or unknown (ran past its limit).
    status: text("status").notNull(),
    result: jsonb("result"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    reason: text("reason"),
    decidedBy: text("decided_by").references(() => user.id, {
      onDelete: "set null",
    }),
    decidedAt: at("decided_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("agent_tool_proposals_status_created_idx").on(t.status, t.createdAt),
  ],
);
