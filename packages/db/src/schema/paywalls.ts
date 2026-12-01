import {
  index,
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
// month again. `subscriber_id` is the address given on a paywall here
// ("Free with your email") and `email_at` when; it opens for good once
// that address confirms after `email_at`.
export const paywallReaders = pgTable(
  "paywall_readers",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    subscriberId: text("subscriber_id").references(() => subscribers.id, {
      onDelete: "set null",
    }),
    emailAt: at("email_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (table) => [index("paywall_readers_user_idx").on(table.userId)],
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
