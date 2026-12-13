import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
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

// Core Web Vitals from a sample of site visits (PRD 69), one row per metric
// per page load. No visitor id is kept: the variants are copied from the
// visitor's stored assignments when the sample arrives.
export const webVitals = pgTable(
  "web_vitals",
  {
    id: text("id").primaryKey(),
    // LCP, CLS, INP or TTFB.
    metric: text("metric").notNull(),
    // Milliseconds; CLS has no unit.
    value: doublePrecision("value").notNull(),
    // The page the visit landed on, ids replaced, no query or hash.
    path: text("path").notNull(),
    // mobile or desktop, from the user agent.
    device: text("device").notNull(),
    // Experiment id to variant id, for the tests the page load was in.
    experiments: jsonb("experiments")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("web_vitals_time_idx").on(t.occurredAt),
    index("web_vitals_path_idx").on(t.path, t.occurredAt),
    index("web_vitals_experiments_idx").using("gin", t.experiments),
  ],
);

// Server-side AI crawler and live assistant fetch visits (PRD 185).
// Kept completely separate from human analytics_events and stores zero PII.
export const aiCrawlerVisits = pgTable(
  "ai_crawler_visits",
  {
    id: text("id").primaryKey(),
    botId: text("bot_id").notNull(),
    botName: text("bot_name").notNull(),
    provider: text("provider").notNull(),
    // user_fetch, search, or training.
    intent: text("intent").notNull(),
    // Normalized public path (no query or hash).
    path: text("path").notNull(),
    // page, llms_txt, sitemap, robots, feed, or other.
    resourceKind: text("resource_kind").notNull(),
    statusCode: integer("status_code").notNull(),
    userAgent: text("user_agent").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("ai_crawler_visits_time_idx").on(t.occurredAt),
    index("ai_crawler_visits_bot_idx").on(t.botId, t.occurredAt),
    index("ai_crawler_visits_provider_idx").on(t.provider, t.occurredAt),
    index("ai_crawler_visits_intent_idx").on(t.intent, t.occurredAt),
    index("ai_crawler_visits_path_idx").on(t.path, t.occurredAt),
  ],
);
