import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { authors, topics } from "./answers.js";
import { subscribers } from "./audience.js";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The newsletter (PRD 100). Posts are Markdown written in the rich text
// editor; the list, sends, suppressions and the send log live here, and the
// provider (Resend or SES) only delivers.

export const newsletterPosts = pgTable(
  "newsletter_posts",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    subtitle: text("subtitle").default("").notNull(),
    // { src, alt }
    cover: jsonb("cover").$type<{ src: string; alt: string } | null>(),
    // What everyone reads, as Markdown.
    body: text("body").default("").notNull(),
    // Below the paywall break: only readers who pass `access` get it, on
    // the web and by email. Empty for a post without a break.
    paidBody: text("paid_body").default("").notNull(),
    // The break's lock: { rule, paywall } (PRD 94's rules). Null: no break.
    access: jsonb("access"),
    // draft, scheduled, published or archived.
    status: text("status").default("draft").notNull(),
    // both (web and email), web or email.
    delivery: text("delivery").default("both").notNull(),
    // Who the email goes to: { audience, topics }.
    segment: jsonb("segment")
      .$type<{ audience: string; topics: string[] }>()
      .default({ audience: "all", topics: [] })
      .notNull(),
    subject: text("subject").default("").notNull(),
    preheader: text("preheader").default("").notNull(),
    seoTitle: text("seo_title").default("").notNull(),
    seoDescription: text("seo_description").default("").notNull(),
    scheduledAt: at("scheduled_at"),
    publishedAt: at("published_at"),
    // An agent wrote it and no person has edited it since.
    agentDraftedAt: at("agent_drafted_at"),
    // An agent asked for it to go out at this time; nothing is scheduled
    // until an admin confirms in the editor.
    scheduleRequestedAt: at("schedule_requested_at"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("newsletter_posts_status_idx").on(t.status, t.publishedAt),
    index("newsletter_posts_scheduled_idx").on(t.scheduledAt),
  ],
);

export const newsletterPostAuthors = pgTable(
  "newsletter_post_authors",
  {
    postId: text("post_id")
      .notNull()
      .references(() => newsletterPosts.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => authors.id, { onDelete: "cascade" }),
    position: integer("position").default(0).notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.authorId] })],
);

export const newsletterPostTopics = pgTable(
  "newsletter_post_topics",
  {
    postId: text("post_id")
      .notNull()
      .references(() => newsletterPosts.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id, { onDelete: "cascade" }),
    position: integer("position").default(0).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.topicId] }),
    index("newsletter_post_topics_topic_idx").on(t.topicId),
  ],
);

// One send of a post: its broadcast (once per post) or a test.
export const newsletterSends = pgTable(
  "newsletter_sends",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => newsletterPosts.id, { onDelete: "cascade" }),
    // broadcast or test.
    kind: text("kind").default("broadcast").notNull(),
    // queued, sending, paused, sent or cancelled.
    status: text("status").default("queued").notNull(),
    segment: jsonb("segment").notNull(),
    // The post as it went: subject, preheader, title, subtitle, cover,
    // body, paid body, access, authors and its web address.
    content: jsonb("content").notNull(),
    recipients: integer("recipients").default(0).notNull(),
    pausedReason: text("paused_reason"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
  },
  (t) => [
    // A post is emailed once: one broadcast that wasn't cancelled.
    uniqueIndex("newsletter_sends_one_broadcast")
      .on(t.postId)
      .where(sql`${t.kind} = 'broadcast' and ${t.status} <> 'cancelled'`),
    index("newsletter_sends_status_idx").on(t.status),
  ],
);

// One email to one recipient. Unique per send and address, so a retried
// send can't email anyone twice.
export const newsletterDeliveries = pgTable(
  "newsletter_deliveries",
  {
    id: text("id").primaryKey(),
    sendId: text("send_id")
      .notNull()
      .references(() => newsletterSends.id, { onDelete: "cascade" }),
    subscriberId: text("subscriber_id").references(() => subscribers.id, {
      onDelete: "set null",
    }),
    // Lowercased.
    email: text("email").notNull(),
    // full (the whole post) or free (stops at the break).
    copy: text("copy").default("full").notNull(),
    // queued, sending, retry, sent, delivered, bounced, complained,
    // failed or skipped.
    status: text("status").default("queued").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: at("next_attempt_at"),
    // The provider call this delivery went in; a retry of a stale claim
    // sends the same batch with the same idempotency key.
    batchId: text("batch_id"),
    claimedAt: at("claimed_at"),
    providerId: text("provider_id"),
    error: text("error"),
    sentAt: at("sent_at"),
    deliveredAt: at("delivered_at"),
    openedAt: at("opened_at"),
    opens: integer("opens").default(0).notNull(),
    // Every open so far looked like a machine's (Apple's proxy, a scanner).
    machineOpen: boolean("machine_open").default(false).notNull(),
    clickedAt: at("clicked_at"),
    bouncedAt: at("bounced_at"),
    // hard or soft.
    bounceKind: text("bounce_kind"),
    complainedAt: at("complained_at"),
    unsubscribedAt: at("unsubscribed_at"),
  },
  (t) => [
    uniqueIndex("newsletter_deliveries_send_email").on(t.sendId, t.email),
    index("newsletter_deliveries_status_idx").on(t.sendId, t.status),
    index("newsletter_deliveries_provider_idx").on(t.providerId),
    index("newsletter_deliveries_email_idx").on(t.email, t.sentAt),
    // Today's warm-up count and 30 days' health read by send time.
    index("newsletter_deliveries_sent_idx").on(t.sentAt),
    index("newsletter_deliveries_due_idx").on(t.status, t.nextAttemptAt),
  ],
);

// Every distinct link in a sent post, for the branded redirect (/l/...).
export const newsletterLinks = pgTable(
  "newsletter_links",
  {
    id: text("id").primaryKey(),
    sendId: text("send_id")
      .notNull()
      .references(() => newsletterSends.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    // Its place in the post, from 0.
    position: integer("position").notNull(),
  },
  (t) => [uniqueIndex("newsletter_links_send_url").on(t.sendId, t.url)],
);

export const newsletterClicks = pgTable(
  "newsletter_clicks",
  {
    id: text("id").primaryKey(),
    linkId: text("link_id")
      .notNull()
      .references(() => newsletterLinks.id, { onDelete: "cascade" }),
    deliveryId: text("delivery_id").references(() => newsletterDeliveries.id, {
      onDelete: "set null",
    }),
    // A link scanner's, not a reader's: too soon after delivery, or a bot.
    machine: boolean("machine").default(false).notNull(),
    at: at("at").defaultNow().notNull(),
  },
  (t) => [
    index("newsletter_clicks_link_idx").on(t.linkId),
    index("newsletter_clicks_delivery_idx").on(t.deliveryId),
  ],
);

// Addresses never mailed again: hard bounces, complaints, repeated soft
// bounces and admins' own. Unsubscribes stay on the subscriber.
export const newsletterSuppressions = pgTable(
  "newsletter_suppressions",
  {
    // Lowercased.
    email: text("email").primaryKey(),
    reason: text("reason").notNull(),
    detail: text("detail").default("").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("newsletter_suppressions_reason_idx").on(t.reason)],
);

// One row (id "newsletter"): who it's from, the sending domain and its last
// check, the warm-up and whether sending is paused.
export const newsletterSettings = pgTable("newsletter_settings", {
  id: text("id").primaryKey(),
  settings: jsonb("settings").default({}).notNull(),
  // The last DNS check of the sending domain.
  dns: jsonb("dns"),
  // The first broadcast's day: the warm-up counts from it.
  warmupStartedAt: at("warmup_started_at"),
  pausedAt: at("paused_at"),
  pausedReason: text("paused_reason"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});
