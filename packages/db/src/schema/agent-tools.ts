import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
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

// One row per call, without the input (it may hold personal data). Rows
// older than 30 days are pruned.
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
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("agent_tool_calls_created_idx").on(t.createdAt),
    index("agent_tool_calls_tool_created_idx").on(t.tool, t.createdAt),
  ],
);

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
