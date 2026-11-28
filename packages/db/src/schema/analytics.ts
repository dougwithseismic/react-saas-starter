import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

// Every product event, first-party (PRD 31). Append-only; names come from the
// registry in @repo/contracts, properties are filtered against it.
export const analyticsEvents = pgTable(
  "analytics_events",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    // client or server.
    source: text("source").notNull(),
    // The first-party exp_vid cookie; null for server events.
    visitorId: text("visitor_id"),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // The browser's session; null for server events.
    sessionId: text("session_id"),
    // The page, ids replaced, no query or hash.
    path: text("path"),
    // The referring site's host only.
    referrer: text("referrer"),
    properties: jsonb("properties")
      .$type<Record<string, string | number | boolean | null>>()
      .default({})
      .notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("analytics_events_name_idx").on(t.name, t.occurredAt),
    index("analytics_events_time_idx").on(t.occurredAt),
    index("analytics_events_path_idx").on(t.path, t.occurredAt),
    index("analytics_events_visitor_idx").on(t.visitorId, t.occurredAt),
    index("analytics_events_user_idx").on(t.userId, t.occurredAt),
    index("analytics_events_session_idx").on(t.sessionId, t.occurredAt),
  ],
);

// Where each visitor first came from (PRD 38). Kept past the events' retention
// window; copied to the account at sign-up and to the organisation at its first
// payment. One account and one organisation per row, so each is credited once.
export const firstTouches = pgTable(
  "first_touches",
  {
    visitorId: text("visitor_id").primaryKey(),
    landingPath: text("landing_path").notNull(),
    referrer: text("referrer"),
    utm: jsonb("utm").$type<Record<string, string>>().default({}).notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    userId: text("user_id")
      .unique()
      .references(() => user.id, { onDelete: "set null" }),
    signedUpAt: timestamp("signed_up_at", { withTimezone: true }),
    organizationId: text("organization_id")
      .unique()
      .references(() => organization.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [
    index("first_touches_seen_idx").on(t.firstSeenAt),
    index("first_touches_landing_idx").on(t.landingPath, t.firstSeenAt),
  ],
);
