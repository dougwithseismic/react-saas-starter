import {
  bigint,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Ad spend (PRD 103, part B): one row per ad and day from Meta's Insights
// API. Each import replaces the days it re-fetched (the last 28, which
// Meta still revises), so a row is never edited. Money is in the smallest
// unit of the ad account's currency.
export const adSpend = pgTable(
  "ad_spend",
  {
    platform: text("platform").notNull(),
    accountId: text("account_id").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    campaignId: text("campaign_id").notNull(),
    campaignName: text("campaign_name").notNull(),
    adSetId: text("ad_set_id").notNull(),
    adSetName: text("ad_set_name").notNull(),
    adId: text("ad_id").notNull(),
    adName: text("ad_name").notNull(),
    currency: text("currency").notNull(),
    spend: bigint("spend", { mode: "number" }).notNull(),
    impressions: integer("impressions").notNull(),
    clicks: integer("clicks").notNull(),
    // What Meta's pixel and Conversions API reported, for comparison only.
    purchases: integer("purchases").notNull().default(0),
    purchaseValue: bigint("purchase_value", { mode: "number" })
      .notNull()
      .default(0),
    importedAt: at("imported_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.platform, t.accountId, t.adId, t.day] }),
    index("ad_spend_day_idx").on(t.day),
  ],
);

// Each connected ad account: its currency and how the last import went.
export const adAccounts = pgTable(
  "ad_accounts",
  {
    platform: text("platform").notNull(),
    accountId: text("account_id").notNull(),
    currency: text("currency"),
    importedAt: at("imported_at"),
    // Why the latest import failed; cleared by the next one that works.
    error: text("error"),
    errorAt: at("error_at"),
  },
  (t) => [primaryKey({ columns: [t.platform, t.accountId] })],
);

// Visits from an ad (a Meta utm_source, or Meta's click id), kept from the
// event store as they're recorded, so revenue can be credited to the visit
// nearest before it. The campaign and content tags are as the address had
// them: an ad's URL parameters put its campaign and ad ids there.
export const adVisits = pgTable(
  "ad_visits",
  {
    id: text("id").primaryKey(),
    platform: text("platform").notNull(),
    visitorId: text("visitor_id").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    campaign: text("campaign"),
    content: text("content"),
    at: at("at").notNull(),
  },
  (t) => [
    index("ad_visits_visitor_idx").on(t.visitorId, t.at),
    index("ad_visits_user_idx").on(t.userId, t.at),
    index("ad_visits_at_idx").on(t.at),
  ],
);

// Daily exchange rates, as euros' worth of each currency (the European
// Central Bank's reference rates), for spend and revenue in other
// currencies than the store's. Days without a fixing (weekends, holidays)
// use the latest before them.
export const exchangeRates = pgTable(
  "exchange_rates",
  {
    day: date("day", { mode: "string" }).notNull(),
    currency: text("currency").notNull(),
    perEuro: doublePrecision("per_euro").notNull(),
  },
  (t) => [primaryKey({ columns: [t.currency, t.day] })],
);
