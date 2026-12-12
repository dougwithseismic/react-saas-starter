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

// Singleton API & MCP security policy row (`id = 'default'`, PRD 175):
// controls master kill switches per surface, destructive MCP approval routing,
// and default rate/expiry guardrails.
export const apiSecurityPolicies = pgTable("api_security_policies", {
  id: text("id").primaryKey(),
  customerApiEnabled: boolean("customer_api_enabled").default(true).notNull(),
  customerMcpEnabled: boolean("customer_mcp_enabled").default(true).notNull(),
  adminApiKeysEnabled: boolean("admin_api_keys_enabled")
    .default(true)
    .notNull(),
  adminMcpKeysEnabled: boolean("admin_mcp_keys_enabled")
    .default(true)
    .notNull(),
  requireApprovalForDestructiveMcp: boolean(
    "require_approval_for_destructive_mcp",
  )
    .default(true)
    .notNull(),
  maxKeyExpiryDays: integer("max_key_expiry_days"),
  defaultRateLimitPerMinute: integer("default_rate_limit_per_minute")
    .default(120)
    .notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Privacy-preserving security event log for API & MCP surfaces (PRD 175):
// captures blocked auth, scope denials, IP rejections, rate limits, and
// kill-switch activations without ever persisting plaintext tokens or raw IPs.
export const apiSecurityEvents = pgTable(
  "api_security_events",
  {
    id: text("id").primaryKey(),
    surface: text("surface").notNull(),
    eventType: text("event_type").notNull(),
    keyPrefix: text("key_prefix"),
    organizationId: text("organization_id"),
    ipHash: text("ip_hash"),
    method: text("method"),
    pathOrTool: text("path_or_tool").notNull(),
    detail: text("detail").default("").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("api_security_events_created_idx").on(t.createdAt),
    index("api_security_events_surface_type_idx").on(
      t.surface,
      t.eventType,
      t.createdAt,
    ),
  ],
);
