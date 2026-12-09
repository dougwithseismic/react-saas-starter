import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
import { downloads, subscribers } from "./audience.js";
import { user } from "./auth.js";
import { courses } from "./courses.js";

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
    // A campaign built in Design (PRD 146): the email's blocks as the
    // editor's node tree, sent in place of the body. Null: it's written.
    design: jsonb("design").$type<Record<string, unknown> | null>(),
    // A poll (PRD 120) at the end of what each reader gets; votes are
    // poll_votes.
    poll: jsonb("poll"),
    // The break's lock: { rule, paywall } (PRD 94's rules). Null: no break.
    access: jsonb("access"),
    // post, or campaign (PRD 145, part C): one email to a segment of
    // people, always email only, kept out of the posts list.
    kind: text("kind").default("post").notNull(),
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
    // A subject line test (part B): the second subject, and { sample,
    // waitHours }, where sample is the percent of the list the two subjects
    // go to, split evenly. Null: no test.
    subjectB: text("subject_b").default("").notNull(),
    subjectTest: jsonb("subject_test").$type<{
      sample: number;
      waitHours: number;
    } | null>(),
    preheader: text("preheader").default("").notNull(),
    seoTitle: text("seo_title").default("").notNull(),
    seoDescription: text("seo_description").default("").notNull(),
    // Readers comment under it (PRD 101, part B), while comments are on
    // for the site.
    comments: boolean("comments").default(true).notNull(),
    // Its podcast episode (PRD 122, part A): { audioId, duration, number,
    // season, type, explicit, paid }, the audio a media library file of
    // kind audio. Null for a post that isn't one.
    episode: jsonb("episode").$type<{
      audioId: string;
      duration: number;
      number: number | null;
      season: number | null;
      type: string;
      explicit: boolean;
      paid: boolean;
    } | null>(),
    scheduledAt: at("scheduled_at"),
    publishedAt: at("published_at"),
    // An agent wrote it and no person has edited it since.
    agentDraftedAt: at("agent_drafted_at"),
    // An agent asked for it to go out at this time; nothing is scheduled
    // until an admin confirms in the editor.
    scheduleRequestedAt: at("schedule_requested_at"),
    // Where an imported post came from (part C1): the platform and its id
    // there ("substack:1234"), so importing the same export again adds only
    // what's new. Null for a post written here.
    origin: text("origin").unique(),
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
    index("newsletter_posts_kind_idx").on(t.kind, t.updatedAt),
    index("newsletter_posts_scheduled_idx").on(t.scheduledAt),
    // A campaign (PRD 145, part C) is only ever an email: never on the
    // site, in the archive or in the feeds, whatever reads them.
    check("newsletter_posts_kind", sql`${t.kind} in ('post', 'campaign')`),
    check(
      "newsletter_posts_campaign_email_only",
      sql`${t.kind} = 'post' or ${t.delivery} = 'email'`,
    ),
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

// One send of a post: its broadcast (once per post) or a test. A welcome
// email (part B) has one send too, with no post: it stays open while the
// email is on, and each new subscriber gets a delivery due after its delay.
export const newsletterSends = pgTable(
  "newsletter_sends",
  {
    id: text("id").primaryKey(),
    postId: text("post_id").references(() => newsletterPosts.id, {
      onDelete: "cascade",
    }),
    welcomeEmailId: text("welcome_email_id").references(
      () => newsletterWelcomeEmails.id,
      { onDelete: "cascade" },
    ),
    // broadcast, test or welcome.
    kind: text("kind").default("broadcast").notNull(),
    // queued, sending, paused, sent or cancelled.
    status: text("status").default("queued").notNull(),
    segment: jsonb("segment").notNull(),
    // The post as it went: subject, preheader, title, subtitle, cover,
    // body, paid body, access, authors and its web address.
    content: jsonb("content").notNull(),
    recipients: integer("recipients").default(0).notNull(),
    // A broadcast's subject line test as it runs (SubjectTestState in the
    // contracts): the sample, each arm's size, when it decides and the
    // winner. Null: no test.
    subjectTest: jsonb("subject_test").$type<Record<string, unknown> | null>(),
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
    // One send per welcome email.
    uniqueIndex("newsletter_sends_one_welcome")
      .on(t.welcomeEmailId)
      .where(sql`${t.kind} = 'welcome'`),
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
    // failed or skipped; held while a subject line test picks the subject
    // it gets.
    status: text("status").default("queued").notNull(),
    // The subject line test's arm: a or b. Null: no test, or held.
    variant: text("variant"),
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
  // The last DNS check of account mail's domain, EMAIL_FROM's (PRD 116).
  accountDns: jsonb("account_dns"),
  // The first broadcast's day: the warm-up counts from it.
  warmupStartedAt: at("warmup_started_at"),
  // Referrals (part B): off until an admin turns them on.
  referralsOn: boolean("referrals_on").default(false).notNull(),
  pausedAt: at("paused_at"),
  pausedReason: text("paused_reason"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Welcome emails (part B): up to three for new subscribers (welcome-1..3)
// and three for paid upgrades (paid-1..3). The ids are fixed; a row is saved
// the first time an admin changes one. Each goes out through its own send.
export const newsletterWelcomeEmails = pgTable("newsletter_welcome_emails", {
  id: text("id").primaryKey(),
  // welcome or paid.
  sequence: text("sequence").notNull(),
  // 1, 2 or 3.
  step: integer("step").notNull(),
  enabled: boolean("enabled").default(false).notNull(),
  // Days after confirmation, or after the upgrade: 0 is straight away.
  delayDays: integer("delay_days").default(0).notNull(),
  subject: text("subject").default("").notNull(),
  preheader: text("preheader").default("").notNull(),
  // Markdown, from the rich text editor.
  body: text("body").default("").notNull(),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// A subscriber's referral code, made the first time they open their
// referral page.
export const newsletterReferralCodes = pgTable("newsletter_referral_codes", {
  subscriberId: text("subscriber_id")
    .primaryKey()
    .references(() => subscribers.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  createdAt: at("created_at").defaultNow().notNull(),
});

// Someone who joined through a referral link. Only a new subscriber is
// referred, once, and it counts when they confirm. Self-referrals and
// disposable domains are kept as refused, with the reason.
export const newsletterReferrals = pgTable(
  "newsletter_referrals",
  {
    id: text("id").primaryKey(),
    referrerId: text("referrer_id")
      .notNull()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    referredId: text("referred_id")
      .notNull()
      .unique()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    // pending, confirmed or refused.
    status: text("status").default("pending").notNull(),
    // self or disposable, for a refused one.
    reason: text("reason"),
    createdAt: at("created_at").defaultNow().notNull(),
    confirmedAt: at("confirmed_at"),
  },
  (t) => [
    index("newsletter_referrals_referrer_idx").on(t.referrerId, t.status),
  ],
);

// The milestones: at N confirmed referrals, a reward the creator chose.
export const newsletterReferralRewards = pgTable(
  "newsletter_referral_rewards",
  {
    id: text("id").primaryKey(),
    referrals: integer("referrals").notNull().unique(),
    // download, course, coupon or thanks.
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    // Shown with the reward once it's unlocked.
    message: text("message").default("").notNull(),
    downloadId: text("download_id").references(() => downloads.id, {
      onDelete: "set null",
    }),
    courseId: text("course_id").references(() => courses.id, {
      onDelete: "set null",
    }),
    // A Stripe promotion code the creator made, such as a month of a plan.
    code: text("code").default("").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
);

// A reward granted to a referrer: once per subscriber and milestone.
export const newsletterReferralGrants = pgTable(
  "newsletter_referral_grants",
  {
    id: text("id").primaryKey(),
    subscriberId: text("subscriber_id")
      .notNull()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    rewardId: text("reward_id")
      .notNull()
      .references(() => newsletterReferralRewards.id, { onDelete: "cascade" }),
    grantedAt: at("granted_at").defaultNow().notNull(),
    // A course reward, once the subscriber enrolled with it.
    claimedAt: at("claimed_at"),
  },
  (t) => [
    uniqueIndex("newsletter_referral_grants_once").on(
      t.subscriberId,
      t.rewardId,
    ),
  ],
);

// Site visits from a newsletter link (part B): page views tagged
// utm_source=newsletter, by campaign (the post's slug), for revenue per
// post. The visitor is Analytics' anonymous id; the user, when signed in.
export const newsletterVisits = pgTable(
  "newsletter_visits",
  {
    id: text("id").primaryKey(),
    campaign: text("campaign").notNull(),
    visitorId: text("visitor_id").notNull(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    at: at("at").notNull(),
  },
  (t) => [
    index("newsletter_visits_campaign_idx").on(t.campaign, t.at),
    index("newsletter_visits_visitor_idx").on(t.visitorId, t.at),
    index("newsletter_visits_user_idx").on(t.userId, t.at),
  ],
);

// Imports from Substack, beehiiv, Ghost and Kit (part C1): what each
// brought, as counts. Never the file: a subscriber export holds addresses.
export const newsletterImports = pgTable(
  "newsletter_imports",
  {
    id: text("id").primaryKey(),
    platform: text("platform").notNull(),
    // posts or subscribers.
    kind: text("kind").notNull(),
    rows: integer("rows").notNull(),
    counts: jsonb("counts").$type<Record<string, number>>().notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("newsletter_imports_created_idx").on(t.createdAt)],
);
