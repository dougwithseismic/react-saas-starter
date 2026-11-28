import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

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
