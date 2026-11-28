import {
  boolean,
  index,
  integer,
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
