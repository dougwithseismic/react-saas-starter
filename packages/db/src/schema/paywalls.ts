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
// here, `email_at` when, and `email_paywall` the paywall it was given on
// (null for the plain message), which Admin → Paywalls counts by.
// `bound_at` is when the link emailed for this reader was opened: from then
// on, while that address stays confirmed, the reader is open for good.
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
    boundAt: at("bound_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("paywall_readers_user_idx").on(table.userId),
    index("paywall_readers_subscriber_idx")
      .on(table.subscriberId)
      .where(isNotNull(table.subscriberId)),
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

// Free reads by where they come from (a hash of the address block and the
// browser's user agent) and UTC day, so one source can't take more than a
// few times the month's meter a day by dropping its cookie. Kept two days.
export const paywallSourceReads = pgTable(
  "paywall_source_reads",
  {
    source: text("source").notNull(),
    day: text("day").notNull(),
    reads: integer("reads").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.source, table.day] })],
);
