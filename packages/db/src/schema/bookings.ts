import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { storeOrderItems, storeOrders, storeProducts } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// PRD 153, part A: paid one-to-one sessions. One host's schedule for the
// site, one row ('default'): the time zone their hours are in, the hours
// they take bookings each weekday ({ "1": [{ start: "09:00", end: "17:00" }],
// … "7": [] }, ISO weekdays, Monday 1) and where a new booking is
// announced. Every booking's transaction locks this row, so two people can
// never take one slot.
export const bookingSettings = pgTable("booking_settings", {
  id: text("id").primaryKey(),
  timeZone: text("time_zone").notNull().default("Europe/London"),
  weekly: jsonb("weekly")
    .$type<Record<string, { start: string; end: string }[]>>()
    .notNull()
    .default({}),
  notifyEmail: text("notify_email"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Part B: the host's private calendar address (an iCal feed) and the busy
// times last read from it, one row ('default'). The address is a secret:
// no response, log or audit entry carries it, only its host. The server
// reads it every 15 minutes; a read that fails keeps the busy times it
// had (`synced_at` is when they were read) and says why in `error`.
// `skipped`: events the last good read left out because they couldn't be
// read (a rule that can't be followed, too many repeats before now).
export const bookingCalendar = pgTable("booking_calendar", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  busy: jsonb("busy")
    .$type<{ startsAt: string; endsAt: string }[]>()
    .notNull()
    .default([]),
  skipped: integer("skipped").notNull().default(0),
  syncedAt: at("synced_at"),
  triedAt: at("tried_at"),
  error: text("error"),
  updatedBy: text("updated_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Whole days off, in the host's own time zone, both ends included.
export const bookingTimeOff = pgTable(
  "booking_time_off",
  {
    id: text("id").primaryKey(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    note: text("note").notNull().default(""),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [index("booking_time_off_dates_idx").on(t.startsOn, t.endsOn)],
);

// What can be booked: a 30-minute intro call, an hour's review. Free
// (price 0) books at once; paid goes through the store's checkout as its
// own unlisted product (kind `booking`, `product_id`, one variant whose id
// is this type's). The buffer keeps time clear after a session, the notice
// how soon one can start, the horizon how far ahead, and the cutoff how
// close to its start the booker can still cancel or move it.
export const bookingTypes = pgTable(
  "booking_types",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    minutes: integer("minutes").notNull(),
    price: integer("price").notNull().default(0),
    meetingUrl: text("meeting_url").notNull().default(""),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    noticeMinutes: integer("notice_minutes").notNull().default(240),
    horizonDays: integer("horizon_days").notNull().default(30),
    cutoffHours: integer("cutoff_hours").notNull().default(24),
    // Part B: reminders before each session, in minutes before its start
    // (furthest first), and whether the host gets them too.
    reminders: jsonb("reminders").$type<number[]>().notNull().default([]),
    remindHost: boolean("remind_host").notNull().default(false),
    status: text("status").notNull().default("active"),
    position: integer("position").notNull().default(0),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("booking_types_slug_idx").on(t.slug),
    index("booking_types_position_idx").on(t.position, t.createdAt),
  ],
);

// Part B2: a package of sessions of one booking type ("5 × 60-minute
// coaching"), sold once through the store's checkout as its own unlisted
// product (kind `booking`, `product_id`, one variant whose id is this
// package's). `expiry_days`: how long the sessions last from the purchase;
// null, they don't run out. A package somebody bought can't be deleted,
// only switched off (`hidden`): what they bought stays theirs.
export const bookingPackages = pgTable(
  "booking_packages",
  {
    id: text("id").primaryKey(),
    typeId: text("type_id")
      .notNull()
      .references(() => bookingTypes.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    sessions: integer("sessions").notNull(),
    price: integer("price").notNull(),
    expiryDays: integer("expiry_days"),
    status: text("status").notNull().default("active"),
    position: integer("position").notNull().default(0),
    productId: text("product_id").references(() => storeProducts.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("booking_packages_type_idx").on(t.typeId),
    index("booking_packages_position_idx").on(t.position, t.createdAt),
  ],
);

// A package somebody bought: its sessions as credits on their account.
// Made `pending` with its order at checkout, `active` once Stripe's
// webhook says it's paid (`expires_at` counted from then), `refunded` when
// its order line is taken back (what was left is `voided`), `lapsed` when
// the checkout never was paid. What's left is `sessions + added - used -
// voided`; spending one is a conditional update that never takes it below
// zero, so two bookings can't spend the last one. `added`: credits an
// admin added (or, below zero, removed). `mail_pending`: the buyer's email
// still to send ('bought').
export const bookingCredits = pgTable(
  "booking_credits",
  {
    id: text("id").primaryKey(),
    packageId: text("package_id").references(() => bookingPackages.id, {
      onDelete: "set null",
    }),
    typeId: text("type_id").references(() => bookingTypes.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    orderItemId: text("order_item_id").references(() => storeOrderItems.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending"),
    sessions: integer("sessions").notNull(),
    used: integer("used").notNull().default(0),
    added: integer("added").notNull().default(0),
    voided: integer("voided").notNull().default(0),
    expiryDays: integer("expiry_days"),
    paidAt: at("paid_at"),
    expiresAt: at("expires_at"),
    mailPending: text("mail_pending"),
    mailedAt: at("mailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("booking_credits_item_idx").on(t.orderItemId),
    index("booking_credits_user_idx").on(t.userId, t.createdAt),
    index("booking_credits_package_idx").on(t.packageId, t.createdAt),
    index("booking_credits_order_idx").on(t.orderId),
    index("booking_credits_mail_idx")
      .on(t.updatedAt)
      .where(sql`${t.mailPending} is not null`),
  ],
);

// One booked session. Its type's title, length, buffer and meeting link
// are kept as they were booked, so editing the type later moves nothing
// already booked. `held`: a paid booking waiting on Stripe, its slot kept
// while its order is (15 minutes, as a ticket's seat); `confirmed`, then
// `cancelled` (by the booker, the host or a refund) or `expired` (never
// paid). Moving it keeps the row and the order and bumps `version`, so
// its calendar file replaces the old one. No two live bookings start at
// once (the index); the locked settings row keeps buffers and overlaps
// apart. `mail_pending` is an email still to send ('confirmed',
// 'moved', 'cancelled'), claimed before sending so it goes once.
export const bookings = pgTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    typeId: text("type_id").references(() => bookingTypes.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    minutes: integer("minutes").notNull(),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    meetingUrl: text("meeting_url").notNull().default(""),
    startsAt: at("starts_at").notNull(),
    endsAt: at("ends_at").notNull(),
    status: text("status").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    timeZone: text("time_zone").notNull(),
    note: text("note").notNull().default(""),
    price: integer("price").notNull().default(0),
    orderId: text("order_id").references(() => storeOrders.id, {
      onDelete: "cascade",
    }),
    orderItemId: text("order_item_id").references(() => storeOrderItems.id, {
      onDelete: "set null",
    }),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(0),
    cancelledAt: at("cancelled_at"),
    cancelReason: text("cancel_reason"),
    movedAt: at("moved_at"),
    mailPending: text("mail_pending"),
    mailedAt: at("mailed_at"),
    // Part B: the nearest reminder (minutes before) already dealt with for
    // its current time, so each goes once; a move clears it, and the new
    // time gets its own.
    reminded: integer("reminded"),
    // Part B2: the package credit it was booked with (no checkout), and
    // whether cancelling it gave the credit back.
    creditId: text("credit_id").references(() => bookingCredits.id, {
      onDelete: "set null",
    }),
    creditBack: boolean("credit_back").notNull().default(false),
    // A paid booking cancelled: its refund's state (`asking` until the
    // first ask has an outcome, and its emails wait for it; `retrying`
    // while Stripe never answered; `refunded`; `manual` once Stripe said
    // no or isn't set up), the key it's asked for with while Stripe hasn't
    // answered, when it was last asked, and what Stripe took.
    refundState: text("refund_state"),
    refundKey: text("refund_key"),
    refundTriedAt: at("refund_tried_at"),
    refunded: integer("refunded").notNull().default(0),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("bookings_live_start_idx")
      .on(t.startsAt)
      .where(sql`${t.status} in ('held', 'confirmed')`),
    index("bookings_starts_idx").on(t.startsAt),
    index("bookings_order_idx").on(t.orderId),
    index("bookings_type_idx").on(t.typeId),
    index("bookings_credit_idx").on(t.creditId),
    index("bookings_mail_idx")
      .on(t.updatedAt)
      .where(sql`${t.mailPending} is not null`),
    index("bookings_refund_idx")
      .on(t.refundTriedAt)
      .where(sql`${t.refundState} in ('asking', 'retrying')`),
  ],
);
