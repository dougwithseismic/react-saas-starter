import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Scoped Admin API keys (PRD 172): SHA-256 hashed Bearer tokens
// (`adm_live_...` / `adm_test_...`) that authenticate programmatic `/api/admin/*`
// REST requests and scoped `/api/mcp` agent calls. Only the 12-character prefix
// and SHA-256 hash are persisted; plaintext is returned once on creation.
export const adminApiKeys = pgTable(
  "admin_api_keys",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().default(["admin:read"]).notNull(),
    allowedIps: text("allowed_ips").array().default([]).notNull(),
    rateLimitPerMinute: integer("rate_limit_per_minute").default(120).notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    lastUsedAt: at("last_used_at"),
    lastUsedIp: text("last_used_ip"),
    expiresAt: at("expires_at"),
    revokedAt: at("revoked_at"),
    revokedBy: text("revoked_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("admin_api_keys_created_idx").on(t.createdAt)],
);
