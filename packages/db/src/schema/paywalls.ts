import { isNotNull } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { subscribers } from "./audience.js";
import { user } from "./auth.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Members-only content, part B (PRD 94). A browser's reader id, from the
// signed `site_reader` cookie: its free reads are counted against it, or
// against the account it's linked to once someone signs in there, so
// signing out (or clearing that cookie while signed in) doesn't start the
// month again. Deleting the account deletes its readers.
//
// "Free with your email": `subscriber_id` is the address given on a paywall
// here, `email_at` when, and `email_paywall` the published paywall it was
// given on (null for the plain message), which Admin → Paywalls counts by.
// `link_sent_at` is when a link naming this reader for that address (its
// confirmation, or the link for an address confirmed before) was emailed,
// and `bound_at` when such a link was opened: from then on, while that
// address stays confirmed, the reader is open for good.
export const paywallReaders = pgTable(
  "paywall_readers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "cascade",
    }),
    subscriberId: text("subscriber_id").references(() => subscribers.id, {
      onDelete: "set null",
    }),
    emailAt: at("email_at"),
    emailPaywall: text("email_paywall"),
    linkSentAt: at("link_sent_at"),
    boundAt: at("bound_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("paywall_readers_user_idx").on(table.userId),
    index("paywall_readers_subscriber_idx")
      .on(table.subscriberId)
      .where(isNotNull(table.subscriberId)),
    // Admin → Paywalls counts the addresses given in the last 30 days.
    index("paywall_readers_email_at_idx")
      .on(table.emailAt)
      .where(isNotNull(table.emailAt)),
  ],
);

// Free reads: one row per reader (`u:<user id>` or `r:<reader id>`), month
// in the site's time zone ("2026-12") and page or answer read, so a page
// read again in the month counts once.
export const paywallReads = pgTable(
  "paywall_reads",
  {
    subject: text("subject").notNull(),
    month: text("month").notNull(),
    // A page's id, or "answer:<id>".
    target: text("target").notNull(),
    readAt: at("read_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.subject, table.month, table.target] }),
    index("paywall_reads_month_idx").on(table.month),
  ],
);

// New readers' free reads by the network they come from (a hash of the
// address block: an IPv4 address, or an IPv6 /64) and UTC day, so dropping
// cookies for new readers stops at a share of the month's meter a day.
// Readers a day old or more aren't counted. Kept two days.
export const paywallSourceReads = pgTable(
  "paywall_source_reads",
  {
    source: text("source").notNull(),
    day: text("day").notNull(),
    reads: integer("reads").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.source, table.day] })],
);

// Links emailed to a confirmed address from a paywall's "Free with your
// email" (each opens the browser that asked), by subscriber and UTC day:
// a few a day, never two within minutes, however many browsers ask.
// Kept two days.
export const paywallLinkSends = pgTable(
  "paywall_link_sends",
  {
    subscriberId: text("subscriber_id")
      .notNull()
      .references(() => subscribers.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    sends: integer("sends").notNull().default(0),
    lastSentAt: at("last_sent_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.subscriberId, table.day] })],
);
