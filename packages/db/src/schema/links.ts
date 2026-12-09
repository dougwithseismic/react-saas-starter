import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Short links (PRD 148): /go/<key> on the site's own domain, sent on to a
// page of the site or an https:// address that can change at any time while
// the printed QR code stays the same. Keys are unique across these and the
// affiliates' /r/ links. A link is archived, never deleted, so a code in
// print keeps working.
export const shortLinks = pgTable(
  "short_links",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull().unique(),
    title: text("title").default("").notNull(),
    // A path on this site ("/pricing?x=1#top") or an https:// address.
    destination: text("destination").notNull(),
    // UTM tags added on the way: source, medium, campaign, term, content.
    utm: jsonb("utm").$type<Record<string, string>>().default({}).notNull(),
    tags: text("tags").array().default([]).notNull(),
    // After this time, or this many clicks and scans, the link goes to its
    // fallback (the home page when null).
    expiresAt: at("expires_at"),
    maxClicks: integer("max_clicks"),
    fallback: text("fallback"),
    // How its QR code looks (contracts' qrDesignSchema).
    qr: jsonb("qr").$type<Record<string, unknown>>().default({}).notNull(),
    // Part B. The page, post, product, course or event the Share button
    // made it for: while it follows one, a new address for the thing is
    // followed on the next visit.
    subjectKind: text("subject_kind"),
    subjectId: text("subject_id"),
    // Its share card for social apps and chats (contracts'
    // linkPreviewSchema); empty fields are the destination's own.
    preview: jsonb("preview")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    // A destination per device: ios, android, desktop.
    targets: jsonb("targets")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    // Traffic split between destinations (contracts' linkRotationSchema),
    // and when this run of it started.
    rotation: jsonb("rotation")
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    rotationStartedAt: at("rotation_started_at"),
    // A bandit's shares of new visitors by arm, worked out by the minute
    // tick; null while the weights decide.
    rotationShares: jsonb("rotation_shares").$type<Record<string, number>>(),
    // PRD 149: the variant of its page's test the destination opens, by the
    // test's id and the variant's key; null opens what the test shows.
    // Dropped when the destination's page changes. A device destination's
    // pin is in target_pins and a rotation arm's in its rotation entry.
    pinExperimentId: text("pin_experiment_id"),
    pinVariantKey: text("pin_variant_key"),
    targetPins: jsonb("target_pins")
      .$type<Record<string, { experimentId: string; variantKey: string }>>()
      .default({})
      .notNull(),
    // Part C: the link's address in the tool it was imported from
    // ("bit.ly/AbC12"), shown on the link so nobody wonders where the old
    // one went. Null for a link made here.
    importedFrom: text("imported_from"),
    // Clicks and scans ever, counted on the redirect: expiry by click count
    // reads it without counting rows.
    total: integer("total").default(0).notNull(),
    // The daily health check: unchecked, ok or broken, with the status the
    // destination answered and why it's flagged.
    healthState: text("health_state")
      .$type<"unchecked" | "ok" | "broken">()
      .default("unchecked")
      .notNull(),
    healthStatus: smallint("health_status"),
    healthReason: text("health_reason"),
    healthCheckedAt: at("health_checked_at"),
    archivedAt: at("archived_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("short_links_created_idx").on(t.createdAt),
    // One live link per shared thing: the Share button reuses it.
    uniqueIndex("short_links_subject_idx")
      .on(t.subjectKind, t.subjectId)
      .where(sql`subject_id is not null and archived_at is null`),
  ],
);

// Every change of where a link goes: who, when, from and to. Restoring one
// is itself a change.
export const shortLinkChanges = pgTable(
  "short_link_changes",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => shortLinks.id, { onDelete: "cascade" }),
    // Null for the first destination.
    fromDestination: text("from_destination"),
    toDestination: text("to_destination").notNull(),
    // created, edit, restore or schedule; follow when its page moved and
    // winner when a rotation's winner took all the traffic (part B).
    source: text("source")
      .$type<
        "created" | "edit" | "restore" | "schedule" | "follow" | "winner"
      >()
      .notNull(),
    changedBy: text("changed_by").references(() => user.id, {
      onDelete: "set null",
    }),
    at: at("at").defaultNow().notNull(),
  },
  (t) => [index("short_link_changes_link_idx").on(t.linkId, t.at)],
);

// Swaps set for a time ("from the 1st, send it to the spring menu"). The
// job runner applies each once and stamps it.
export const shortLinkSwaps = pgTable(
  "short_link_swaps",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => shortLinks.id, { onDelete: "cascade" }),
    at: at("at").notNull(),
    toDestination: text("to_destination").notNull(),
    // The variant it opens once applied (PRD 149).
    pinExperimentId: text("pin_experiment_id"),
    pinVariantKey: text("pin_variant_key"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    appliedAt: at("applied_at"),
  },
  (t) => [
    index("short_link_swaps_due_idx").on(t.at).where(sql`applied_at is null`),
    index("short_link_swaps_link_idx").on(t.linkId, t.at),
  ],
);

// Each click and scan, bots left out. Kept for analytics' retention
// (400 days); short_link_days keeps the counts after.
export const shortLinkClicks = pgTable(
  "short_link_clicks",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => shortLinks.id, { onDelete: "cascade" }),
    at: at("at").defaultNow().notNull(),
    // click or scan (the QR code's address carries ?qr).
    kind: text("kind").$type<"click" | "scan">().notNull(),
    // The referring site's host, never the full address.
    referrer: text("referrer"),
    country: text("country"),
    device: text("device"),
    system: text("system"),
    browser: text("browser"),
    // The visitor cookie when they allow tracking: conversions join on it.
    visitorId: text("visitor_id"),
    // Who's counted as one: the visitor cookie, else a daily-salted hash.
    visitorKey: text("visitor_key").notNull(),
    // The signed-in user, if any: conversions join on it too.
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // Their first time through this link: unique visitors add these up.
    first: boolean("first").default(false).notNull(),
    // Which of a rotating link's destinations it went to (a to e); null
    // when it wasn't rotating or a device's destination took it.
    arm: text("arm"),
  },
  (t) => [
    index("short_link_clicks_link_idx").on(t.linkId, t.at),
    index("short_link_clicks_visitor_idx").on(t.visitorId, t.at),
    index("short_link_clicks_user_idx").on(t.userId, t.at),
    index("short_link_clicks_key_idx").on(t.linkId, t.visitorKey),
  ],
);

// Clicks and scans by day, kept after the raw rows go.
export const shortLinkDays = pgTable(
  "short_link_days",
  {
    linkId: text("link_id")
      .notNull()
      .references(() => shortLinks.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    clicks: integer("clicks").default(0).notNull(),
    scans: integer("scans").default(0).notNull(),
    uniqueClicks: integer("unique_clicks").default(0).notNull(),
    uniqueScans: integer("unique_scans").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.linkId, t.day] }),
    // Analytics → Links reads every link's days in a window.
    index("short_link_days_day_idx").on(t.day, t.linkId),
  ],
);

// The short domain (part C): one host of the buyer's, such as
// go.example.com, that serves the same links at /<key>. The buyer adds it at
// their host and in DNS (or the host's API adds it, when one is connected);
// it's live once it answers as this site over HTTPS. One row at most.
export const shortLinkDomains = pgTable("short_link_domains", {
  host: text("host").primaryKey(),
  // waiting: saved, not answering as this site yet; live: answering.
  state: text("state").$type<"waiting" | "live">().default("waiting").notNull(),
  // The DNS records to add, as the host gave them, with what it last saw.
  records: jsonb("records")
    .$type<Record<string, unknown>[]>()
    .default([])
    .notNull(),
  // Why the last check didn't pass, in words; null once it's live.
  reason: text("reason"),
  // The host's own id for the domain (Railway's), to check or remove it.
  providerRef: text("provider_ref"),
  checkedAt: at("checked_at"),
  liveAt: at("live_at"),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
});
