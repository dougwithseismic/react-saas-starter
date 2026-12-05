import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// The audience (PRD 35). People who gave the site their email address:
// signups (double opt-in), and visitors who asked for a download.
// A row with no consent asked only for a download; it is never mailed
// anything else and isn't counted as a subscriber.
export const subscribers = pgTable(
  "subscribers",
  {
    id: text("id").primaryKey(),
    // Lowercased.
    email: text("email").notNull().unique(),
    // pending, confirmed or unsubscribed. Only confirmed rows are mailed.
    status: text("status").notNull().default("pending"),
    // The consent line the visitor saw, and when they agreed to it.
    consentText: text("consent_text"),
    consentAt: at("consent_at"),
    // Where they first signed up: the block's source tag, the page, the
    // referring site and the landing address's campaign tags.
    source: text("source").notNull(),
    firstPage: text("first_page"),
    referrer: text("referrer"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmTerm: text("utm_term"),
    utmContent: text("utm_content"),
    // SHA-256 of the tokens in the confirm and unsubscribe links.
    confirmTokenHash: text("confirm_token_hash").notNull().unique(),
    unsubscribeTokenHash: text("unsubscribe_token_hash").notNull().unique(),
    // The last confirmation email, so a pending address isn't flooded.
    confirmationSentAt: at("confirmation_sent_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    confirmedAt: at("confirmed_at"),
    unsubscribedAt: at("unsubscribed_at"),
    // The newsletter topics they chose (PRD 100), as topic ids. Null:
    // every topic.
    topicIds: jsonb("topic_ids").$type<string[] | null>(),
  },
  (t) => [
    index("subscribers_status_idx").on(t.status),
    index("subscribers_source_idx").on(t.source),
    index("subscribers_created_idx").on(t.createdAt),
    // Automations' "subscribes" trigger reads new confirmations by time
    // (PRD 123).
    index("subscribers_confirmed_idx").on(t.confirmedAt),
  ],
);

// What visitors told the site about themselves (PRD 95, part B): their
// answers to questions saved as properties, by the question's key (`role`,
// `heard_from`), the newest answer winning. One row per browser (the
// anonymous visitor cookie); the account and the address are kept when
// known, so Admin -> Audience shows them beside the subscriber with that
// address.
export const audienceProperties = pgTable(
  "audience_properties",
  {
    visitorId: text("visitor_id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    // Lowercased.
    email: text("email"),
    properties: jsonb("properties")
      .$type<
        Record<
          string,
          {
            label: string;
            value: string | number | string[];
            typed: boolean;
            formId: string;
            at: string;
          }
        >
      >()
      .default({})
      .notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("audience_properties_email_idx").on(t.email),
    index("audience_properties_user_idx").on(t.userId),
  ],
);

// Messages from the contact form.
export const enquiries = pgTable(
  "enquiries",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    company: text("company"),
    website: text("website"),
    topic: text("topic"),
    message: text("message").notNull(),
    // The page the form was sent from.
    page: text("page"),
    // new or handled.
    status: text("status").notNull().default("new"),
    createdAt: at("created_at").defaultNow().notNull(),
    handledAt: at("handled_at"),
    handledBy: text("handled_by").references(() => user.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    index("enquiries_status_idx").on(t.status),
    index("enquiries_created_idx").on(t.createdAt),
  ],
);

// Files or pages the site gives away for an email address.
export const downloads = pgTable("downloads", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  // An https:// address or a path on this site.
  url: text("url").notNull(),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// One emailed link per request. The link opens the download; the first open
// is recorded.
export const downloadRequests = pgTable(
  "download_requests",
  {
    id: text("id").primaryKey(),
    downloadId: text("download_id")
      .notNull()
      .references(() => downloads.id, { onDelete: "cascade" }),
    subscriberId: text("subscriber_id")
      .notNull()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    // SHA-256 of the token in the emailed link.
    tokenHash: text("token_hash").notNull(),
    // The block's source tag and page it was asked for from.
    source: text("source"),
    page: text("page"),
    createdAt: at("created_at").defaultNow().notNull(),
    // When the email went out; null when it couldn't be sent.
    sentAt: at("sent_at"),
    firstOpenedAt: at("first_opened_at"),
  },
  (t) => [
    uniqueIndex("download_requests_token_idx").on(t.tokenHash),
    index("download_requests_download_idx").on(t.downloadId),
    index("download_requests_subscriber_idx").on(t.subscriberId),
    index("download_requests_created_idx").on(t.createdAt),
  ],
);
