import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Organisation-scoped customer API keys (PRD 164 + PRD 173): scoped Bearer tokens
// (`org_live_...` / `org_test_...`) that authenticate `/api/app/*` and `/api/v1/*`
// requests on behalf of an organisation. Only the 12-character prefix and SHA-256
// hash are stored; the plaintext token is returned once on creation.
export const orgApiKeys = pgTable(
  "org_api_keys",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull().unique(),
    scopes: text("scopes").array().default(["read"]).notNull(),
    allowedIps: text("allowed_ips").array().default([]).notNull(),
    rateLimitPerMinute: integer("rate_limit_per_minute").default(120).notNull(),
    lastUsedIp: text("last_used_ip"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    lastUsedAt: at("last_used_at"),
    expiresAt: at("expires_at"),
    revokedAt: at("revoked_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("org_api_keys_org_idx").on(t.organizationId, t.createdAt)],
);

// Idempotency replay store for mutating Customer API v1 requests (PRD 173).
// Caches the canonical request hash + response body per (org, key, method, path)
// until `expires_at` so safe client retries replay without duplicating side effects.
export const apiIdempotencyKeys = pgTable(
  "api_idempotency_keys",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: jsonb("response_body").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("api_idempotency_keys_org_key_idx").on(
      t.organizationId,
      t.idempotencyKey,
      t.method,
      t.path,
    ),
    index("api_idempotency_keys_expires_idx").on(t.expiresAt),
  ],
);

// Self-serve organisation outbound webhook endpoints (PRD 164): owners and
// admins subscribe an HTTPS endpoint to organisation-scoped events. Deliveries
// are signed with HMAC-SHA256 using `secret` (`whsec_org_...`).
export const orgWebhookEndpoints = pgTable(
  "org_webhook_endpoints",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    description: text("description").default("").notNull(),
    secret: text("secret").notNull(),
    events: text("events").array().default([]).notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("org_webhook_endpoints_org_idx").on(t.organizationId, t.createdAt),
  ],
);

// Delivery records for organisation webhooks (PRD 164): queued on dispatch,
// attempted immediately on a best-effort basis, and retried with exponential
// backoff by the background worker until delivered or failed.
export const orgWebhookDeliveries = pgTable(
  "org_webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => orgWebhookEndpoints.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    event: text("event").notNull(),
    eventId: text("event_id").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    responseStatus: integer("response_status"),
    responseBody: text("response_body"),
    error: text("error"),
    nextAttemptAt: at("next_attempt_at"),
    deliveredAt: at("delivered_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("org_webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("org_webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
    index("org_webhook_deliveries_org_idx").on(t.organizationId, t.createdAt),
  ],
);
