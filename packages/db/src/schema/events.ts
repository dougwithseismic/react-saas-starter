import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { communityEvents } from "./community.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// PRD 147, part A: free registration for an event anyone can come to
// (`anyone` or `unlisted`). No account is needed: a name and an email, one
// registration per email per event. A signed-in member whose email matches
// is linked (`user_id`), so their points, automations and calendar feed
// count it like an RSVP. `going` holds a place; `waitlist` waits for one in
// the order it was last changed, as RSVPs do. Nothing is deleted when it's
// cancelled (`cancelled_at`). The registrant's page is reached by a link
// signed with the server's secret over the id, so there is no token here.
// Part B's tickets attach to the same row (an order) when they come.
export const eventRegistrations = pgTable(
  "event_registrations",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    status: text("status").notNull(),
    // Ticked "send me the newsletter" (the double opt-in asks separately).
    newsletter: boolean("newsletter").notNull().default(false),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
    cancelledAt: at("cancelled_at"),
  },
  (t) => [
    uniqueIndex("event_registrations_email_idx").on(t.eventId, t.email),
    index("event_registrations_status_idx").on(
      t.eventId,
      t.status,
      t.updatedAt,
    ),
    index("event_registrations_user_idx").on(t.userId),
    check(
      "event_registrations_status",
      sql`${t.status} in ('going', 'waitlist', 'cancelled')`,
    ),
  ],
);

// What an email says to one registrant: the confirmation, reminders, a
// place opening, a cancellation or a new time. Each is claimed on a unique
// (registration, key), so it goes once however many servers tick;
// `emailed_at` marks it looked at by the email tick.
export const eventRegistrationNotices = pgTable(
  "event_registration_notices",
  {
    id: text("id").primaryKey(),
    registrationId: text("registration_id")
      .notNull()
      .references(() => eventRegistrations.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("event_registration_notices_key_idx").on(
      t.registrationId,
      t.key,
    ),
    index("event_registration_notices_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null`),
  ],
);
