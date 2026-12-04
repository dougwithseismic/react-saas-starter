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
import { storeCategories, storeOrders, storeProducts } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Product feeds and Meta's events (PRD 103, part A). Shapes are in
// packages/contracts/src/feeds.ts; the server parses them on the way in.
// Meta's ids and token are environment variables, never stored here.

// A feed: which products go in, how their titles read, and the last build,
// kept whole so a fetch only reads it. The token is the private part of its
// address; a new one retires the old address.
export const storeFeeds = pgTable("store_feeds", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  destination: text("destination").notNull().default("meta"),
  token: text("token").notNull().unique(),
  rules: jsonb("rules").$type<Record<string, unknown>>().notNull().default({}),
  titleTemplate: text("title_template").notNull().default("{product}"),
  descriptionTemplate: text("description_template")
    .notNull()
    .default("{description}"),
  labels: jsonb("labels").$type<unknown[]>().notNull().default([]),
  // Sends changed rows to Meta's catalogue; one feed at a time.
  push: boolean("push").notNull().default(false),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
  // The last build: the files, their counts, each product's place and the
  // hash of what was built (a build that changes nothing writes nothing).
  builtAt: at("built_at"),
  buildHash: text("build_hash"),
  xml: text("xml"),
  csv: text("csv"),
  rowCount: integer("row_count").notNull().default(0),
  heldCount: integer("held_count").notNull().default(0),
  excludedCount: integer("excluded_count").notNull().default(0),
  report: jsonb("report").$type<unknown[]>().notNull().default([]),
  // What Meta's catalogue was last sent, row id to the row's hash, so a
  // push sends only what changed.
  pushedRows: jsonb("pushed_rows")
    .$type<Record<string, string>>()
    .notNull()
    .default({}),
  pushedAt: at("pushed_at"),
  pushStatus: text("push_status"),
  // What the catalogue looked like at the last full build (the newest
  // change to each table it reads, and the feed's own), so the schedule
  // skips a build when nothing it reads has moved.
  sourceStamp: text("source_stamp"),
  // Pushes Meta was too busy for in a row, and when the next may go.
  pushFailures: integer("push_failures").notNull().default(0),
  pushRetryAt: at("push_retry_at"),
  // Pushing stopped until an admin acts: Meta refused it, or it would
  // archive a large part of the catalogue at once.
  pushHold: jsonb("push_hold").$type<Record<string, unknown>>(),
  // How many archives an admin agreed to after a hold, for the next push.
  pushArchiveOk: integer("push_archive_ok"),
  // items_batch handles waiting for Meta's results.
  pushBatches: jsonb("push_batches")
    .$type<{ handle: string; changes: number; at: string }[]>()
    .notNull()
    .default([]),
});

// When a feed was fetched, and by what; the newest are kept.
export const storeFeedFetches = pgTable(
  "store_feed_fetches",
  {
    id: text("id").primaryKey(),
    feedId: text("feed_id")
      .notNull()
      .references(() => storeFeeds.id, { onDelete: "cascade" }),
    format: text("format").notNull(),
    userAgent: text("user_agent").notNull().default(""),
    fetchedAt: at("fetched_at").defaultNow().notNull(),
  },
  (t) => [index("store_feed_fetches_feed_idx").on(t.feedId, t.fetchedAt)],
);

// What feeds need from a product that the store doesn't keep: brand,
// condition, identifiers, gender and age group, its Google category, a
// digital product's opt-in and its own templates.
export const storeFeedProducts = pgTable("store_feed_products", {
  productId: text("product_id")
    .primaryKey()
    .references(() => storeProducts.id, { onDelete: "cascade" }),
  brand: text("brand").notNull().default(""),
  condition: text("condition").notNull().default("new"),
  gender: text("gender").notNull().default(""),
  ageGroup: text("age_group").notNull().default(""),
  googleCategory: text("google_category").notNull().default(""),
  allowDigital: boolean("allow_digital").notNull().default(false),
  titleTemplate: text("title_template").notNull().default(""),
  descriptionTemplate: text("description_template").notNull().default(""),
  // Variant id to { gtin, mpn }.
  identifiers: jsonb("identifiers")
    .$type<Record<string, { gtin: string; mpn: string }>>()
    .notNull()
    .default({}),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A store category's Google product category, inherited by its products
// and the categories under it.
export const storeFeedCategories = pgTable("store_feed_categories", {
  categoryId: text("category_id")
    .primaryKey()
    .references(() => storeCategories.id, { onDelete: "cascade" }),
  googleCategory: text("google_category").notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Server events waiting to go to an ad platform, sent, or given up on:
// Meta's Conversions API (part A), and Pinterest's Conversions API and
// TikTok's Events API (part C2), by `platform`. One per platform, event
// name and id, so a retried webhook queues its Purchase once. The event
// name is Meta's (Purchase, ...) whatever the platform calls it. The
// visitor's details go once it's sent.
export const metaEvents = pgTable(
  "meta_events",
  {
    id: text("id").primaryKey(),
    // meta, pinterest or tiktok.
    platform: text("platform").notNull().default("meta"),
    eventName: text("event_name").notNull(),
    eventId: text("event_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    // queued, sent or failed.
    status: text("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: at("next_attempt_at").defaultNow().notNull(),
    lastError: text("last_error"),
    testCode: text("test_code"),
    orderId: text("order_id").references(() => storeOrders.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    sentAt: at("sent_at"),
  },
  (t) => [
    uniqueIndex("meta_events_event_idx").on(t.platform, t.eventName, t.eventId),
    index("meta_events_due_idx").on(t.platform, t.status, t.nextAttemptAt),
    index("meta_events_created_idx").on(t.createdAt),
    index("meta_events_order_idx").on(t.orderId),
  ],
);

// Each platform's event settings, by its name as the id (meta, pinterest,
// tiktok): the test-event code ("test" for Pinterest's test mode), and
// Limited Data Use (Meta's row; it stands for the store). Plus a pause:
// when a platform refuses the token, nothing is sent (and nothing lost)
// until it's fixed or the pause runs out. The pause belongs to the token it
// was refused with, by a short hash, so a new token sends at once.
export const metaSettings = pgTable("meta_settings", {
  id: text("id").primaryKey(),
  testEventCode: text("test_event_code").notNull().default(""),
  limitedDataUse: boolean("limited_data_use").notNull().default(true),
  pausedUntil: at("paused_until"),
  pauseReason: text("pause_reason"),
  pausedToken: text("paused_token"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
