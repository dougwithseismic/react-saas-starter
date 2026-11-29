import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// One row per admin or workspace change: who did what to which record, from where. Rows
// are append-only (a trigger in migration 0013 refuses UPDATE and DELETE).
// Actor and target are snapshots without foreign keys, so the history
// survives the people and records it mentions being deleted.
export const auditLog = pgTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    // The admin who acted. While impersonating, the admin, not the user.
    actorId: text("actor_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    // The user an admin was impersonating when they made the change.
    impersonatedUserId: text("impersonated_user_id"),
    // A name from `auditActions` in the contracts, like "user.banned".
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    // A readable name for the target when it was changed (an email, a slug).
    targetLabel: text("target_label"),
    details: jsonb("details")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
    // The workspace the change belongs to, for its own audit log (PRD 68).
    // Null for platform changes and personal ones.
    organizationId: text("organization_id"),
  },
  (t) => [
    index("audit_log_created_idx").on(t.createdAt),
    index("audit_log_actor_idx").on(t.actorId),
    index("audit_log_target_idx").on(t.targetType, t.targetId),
    index("audit_log_organization_idx").on(t.organizationId, t.createdAt),
  ],
);
