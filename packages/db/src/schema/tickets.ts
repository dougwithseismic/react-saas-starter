import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { communityEvents } from "./community.js";
import { storeOrderItems, storeOrders, storeVariants } from "./store.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// PRD 147, part B: tickets. A ticketed event sells through the store: its
// product (kind `ticket`, store_products.event_id) has one variant per
// tier, and the variant's price is the tier's (its smallest, for pay what
// you want). The rules the store doesn't know live here, keyed by that
// variant: what it's called on the event's page, how many there are, when
// it's on sale, how many one order may take, an access code that reveals
// it, and pay what you want. The event's own capacity
// (community_events.capacity) caps every tier together.
export const eventTicketTiers = pgTable(
  "event_ticket_tiers",
  {
    // The tier's variant: the order line names it.
    id: text("id")
      .primaryKey()
      .references(() => storeVariants.id, { onDelete: "cascade" }),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    // How many of this tier there are; null for no limit of its own.
    capacity: integer("capacity"),
    // On sale from and until (an early bird closes on a date); null: open.
    salesStart: at("sales_start"),
    salesEnd: at("sales_end"),
    minPerOrder: integer("min_per_order").notNull().default(1),
    maxPerOrder: integer("max_per_order").notNull().default(10),
    // Set: the tier is hidden until this code is typed (upper-cased).
    accessCode: text("access_code"),
    // The buyer names the price, at least the variant's.
    payWhatYouWant: boolean("pay_what_you_want").notNull().default(false),
    // Part B2b: for members only, `{ space }`, `{ plans }` or `{ course }`
    // (ticketMembersSchema); null: anyone.
    members: jsonb("members"),
    // Part B2b: needs the host's yes. A paid one's card is only authorised
    // at checkout (manual capture) and charged once they say yes.
    approval: boolean("approval").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("event_ticket_tiers_event_idx").on(t.eventId, t.position)],
);

// PRD 147, part B2: an event's ticket options beside its tiers. A group
// discount (a percentage off from a number of tickets in one order), a
// booking fee the buyer pays on each ticket (fixed, a percentage in basis
// points, or both; none: the site absorbs Stripe's fee), whether a ticket
// can be passed to someone else, the self-serve cancellation cut-off (hours
// before it starts; null: buyers can't cancel), and the questions asked
// at checkout, per order or per ticket.
export type TicketQuestion = {
  id: string;
  label: string;
  kind: "text" | "choice" | "yes_no";
  required: boolean;
  options: string[];
  per: "order" | "ticket";
};
export const eventTicketSettings = pgTable("event_ticket_settings", {
  eventId: text("event_id")
    .primaryKey()
    .references(() => communityEvents.id, { onDelete: "cascade" }),
  groupMin: integer("group_min"),
  groupPercent: integer("group_percent"),
  feeFixed: integer("fee_fixed").notNull().default(0),
  feeBps: integer("fee_bps").notNull().default(0),
  transfers: boolean("transfers").notNull().default(true),
  cancelHours: integer("cancel_hours"),
  questions: jsonb("questions").$type<TicketQuestion[]>().notNull().default([]),
  // Part C1: the door staff link's version; null while there's never been
  // one, negated while it's turned off. Making a new link moves it on, so
  // an old one never opens the door again.
  doorVersion: integer("door_version"),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// One ticket per attendee. A paid ticket is made `held` when checkout opens,
// with its order; it counts against the places while the order is pending
// and its hold (store_orders.reserved_until, 15 minutes) hasn't lapsed.
// A ticket that needs the host's yes (part B2b) is `pending` while it
// waits (its card authorised, or free), until `approval_until`; it counts
// against the places too, and its checkout's tickets share `request_id`.
// A paid one the host says yes to keeps waiting, with `approved_at`, until
// Stripe's webhook pays its order.
// Stripe's webhook makes it `valid` once the order is paid, or `void` when
// the event filled first (the order is refunded). A free order's tickets
// are valid at once and have no order. A refund that takes the line back
// voids its tickets. A door sale (part C1) is valid at once, its order
// paid at the door. Each ticket's page is reached by a link signed over
// its id and version, so no token is stored; `code` is what's printed and
// read out.
export const eventTickets = pgTable(
  "event_tickets",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    tierId: text("tier_id").references(() => eventTicketTiers.id, {
      onDelete: "set null",
    }),
    // The tier's name as it was sold.
    tierName: text("tier_name").notNull(),
    orderId: text("order_id").references(() => storeOrders.id, {
      onDelete: "cascade",
    }),
    orderItemId: text("order_item_id").references(() => storeOrderItems.id, {
      onDelete: "cascade",
    }),
    // A free order's buyer (a paid one's is the order's email).
    buyerEmail: text("buyer_email").notNull(),
    // Part C2: the account signed in when it was bought, if any (a paid
    // order keeps its own too). A holder's address counts as confirmed
    // when it's this account's verified email, not any account's.
    buyerUserId: text("buyer_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    // Who it's for: the buyer unless they named someone else.
    name: text("name").notNull(),
    email: text("email").notNull(),
    // What it cost, minor units: its price less its share of the order's
    // discount. The booking fee it carried is apart (part B2).
    price: integer("price").notNull().default(0),
    fee: integer("fee").notNull().default(0),
    // The answers to the event's questions, by question id: the order's
    // copied onto each of its tickets (part B2).
    answers: jsonb("answers")
      .$type<Record<string, string>>()
      .notNull()
      .default({}),
    // The discount code its order used (part B2): a free checkout's uses
    // of a code are counted from here, a paid one's from its order.
    discountCode: text("discount_code"),
    // Its link's version: passing it on (part B2) moves it on, so the old
    // link stops working. 0 is the link signed over the id alone.
    version: integer("version").notNull().default(0),
    status: text("status").notNull(),
    // Its short code, printed on it: unique, never reused.
    code: text("code").notNull().unique(),
    // Why it's void: `refunded`, `sold_out`, `expired` or `cancelled` (its
    // holder cancelled it, part B2).
    voidReason: text("void_reason"),
    voidedAt: at("voided_at"),
    // Its email went (claimed first, so it goes once).
    emailedAt: at("emailed_at"),
    // Part B2b: the request it's part of (its order, or its free
    // checkout), and when the host's yes is due by.
    requestId: text("request_id"),
    approvalUntil: at("approval_until"),
    // Part B2b: when the host said yes to a paid request and Stripe was
    // asked to take it. Its tickets stay `pending`, shown to the host as
    // being charged, until Stripe's webhook pays the order.
    approvedAt: at("approved_at"),
    // Part B2b: its holder was told the event is cancelled.
    cancelToldAt: at("cancel_told_at"),
    // Part C1: admitted at the door, once: when (the scan's own time, for
    // one kept while the door page was offline), by whom (an admin, or the
    // name the door staff link's holder gave), and the scan's key, so the
    // same scan sent again is recognised as the one that let them in.
    checkedInAt: at("checked_in_at"),
    checkedInBy: text("checked_in_by").references(() => user.id, {
      onDelete: "set null",
    }),
    checkedInName: text("checked_in_name"),
    checkInKey: text("check_in_key"),
    // Part C2: when it first became valid (paid, free, approved or sold at
    // the door), and when the server recorded its check-in (a scan kept
    // offline arrives late): what automations' "Buys a ticket" and "Checks
    // in" read past their cursors.
    issuedAt: at("issued_at"),
    checkInRecordedAt: at("check_in_recorded_at"),
    // Part C3: where its buyer came from, for the event's report: the
    // visit its checkout started in (the referrer's host and campaign
    // tags), and the browser's visitor id for its first touch. Neither for
    // a door sale.
    visit: jsonb("visit").$type<{
      referrer: string | null;
      utm: Record<string, string>;
    }>(),
    visitorId: text("visitor_id"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("event_tickets_event_idx").on(t.eventId, t.status),
    index("event_tickets_issued_idx")
      .on(t.issuedAt)
      .where(sql`${t.issuedAt} is not null`),
    index("event_tickets_check_in_recorded_idx")
      .on(t.checkInRecordedAt)
      .where(sql`${t.checkInRecordedAt} is not null`),
    index("event_tickets_tier_idx").on(t.tierId, t.status),
    index("event_tickets_order_idx").on(t.orderId),
    index("event_tickets_email_idx").on(sql`lower(${t.email})`),
    index("event_tickets_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null and ${t.status} = 'valid'`),
    index("event_tickets_request_idx").on(t.requestId),
    // The door page's changes since it last looked (part C1).
    index("event_tickets_event_updated_idx").on(t.eventId, t.updatedAt),
    // Requests waiting for the host's yes, which the tick lapses (B2b).
    index("event_tickets_pending_idx")
      .on(t.approvalUntil)
      .where(sql`${t.status} = 'pending'`),
    check(
      "event_tickets_status",
      sql`${t.status} in ('held', 'pending', 'valid', 'void')`,
    ),
  ],
);

// Part B2b: a sold-out event's waitlist. When a place frees (a ticket
// cancelled, refunded, declined, or a hold that lapsed), the first one
// `waiting` is `offered` it: the freed ticket's tier, one place, kept for
// them until `offer_until` (24 hours) and counted against the places like
// a hold. Their link's checkout buys it (`order_id` while it's being paid
// for; `bought` once it is). An offer that lapses goes to the next.
export const eventTicketWaitlist = pgTable(
  "event_ticket_waitlist",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    // waiting, offered, bought, lapsed, left or closed (the event was
    // cancelled or ended).
    status: text("status").notNull(),
    tierId: text("tier_id").references(() => eventTicketTiers.id, {
      onDelete: "set null",
    }),
    offeredAt: at("offered_at"),
    offerUntil: at("offer_until"),
    orderId: text("order_id").references(() => storeOrders.id, {
      onDelete: "set null",
    }),
    // The offer's email went (claimed first, so it goes once).
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("event_ticket_waitlist_event_idx").on(
      t.eventId,
      t.status,
      t.createdAt,
    ),
    // The open lines and offers the tick tends, across every event.
    index("event_ticket_waitlist_open_idx")
      .on(t.status, t.offerUntil)
      .where(sql`${t.status} in ('waiting', 'offered')`),
    // One place in the line per address.
    uniqueIndex("event_ticket_waitlist_email_idx")
      .on(t.eventId, sql`lower(${t.email})`)
      .where(sql`${t.status} in ('waiting', 'offered')`),
    check(
      "event_ticket_waitlist_status",
      sql`${t.status} in ('waiting', 'offered', 'bought', 'lapsed', 'left', 'closed')`,
    ),
  ],
);

// Part C2: what an email says to a ticket holder about their event: a
// reminder a day and an hour before, a new time, and the email after it.
// One per address per event per key (a reminder's key carries the start,
// so a moved event reminds again), claimed by `emailed_at` like a
// registration's notices.
export const eventTicketNotices = pgTable(
  "event_ticket_notices",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    // Lower-cased.
    email: text("email").notNull(),
    kind: text("kind").notNull(),
    key: text("key").notNull(),
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("event_ticket_notices_key_idx").on(t.eventId, t.email, t.key),
    index("event_ticket_notices_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null`),
    check(
      "event_ticket_notices_kind",
      sql`${t.kind} in ('day', 'hour', 'moved', 'thanks')`,
    ),
  ],
);

// Part C2: an email to an event's attendees, designed on the email canvas.
// A draft until it's sent; sending lists who gets it once (deliveries),
// which the events tick sends through the newsletter's provider.
export const eventMessages = pgTable(
  "event_messages",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    subject: text("subject").notNull().default(""),
    preheader: text("preheader").notNull().default(""),
    design: jsonb("design").notNull(),
    // { tierIds: string[], in: "yes" | "no" | null }
    audience: jsonb("audience").notNull(),
    status: text("status").notNull().default("draft"),
    recipients: integer("recipients").notNull().default(0),
    sentAt: at("sent_at"),
    sentBy: text("sent_by").references(() => user.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("event_messages_event_idx").on(t.eventId, t.createdAt),
    index("event_messages_sending_idx")
      .on(t.sentAt)
      .where(sql`${t.status} = 'sending'`),
    check(
      "event_messages_status",
      sql`${t.status} in ('draft', 'sending', 'sent')`,
    ),
  ],
);

// One address a sent message goes to: queued, then sent, skipped (a
// suppressed address, or one that stopped this event's messages) or
// failed. Claimed with `claimed_at` so two servers never send one.
export const eventMessageDeliveries = pgTable(
  "event_message_deliveries",
  {
    id: text("id").primaryKey(),
    messageId: text("message_id")
      .notNull()
      .references(() => eventMessages.id, { onDelete: "cascade" }),
    // Lower-cased.
    email: text("email").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("queued"),
    detail: text("detail"),
    tries: integer("tries").notNull().default(0),
    claimedAt: at("claimed_at"),
    dueAt: at("due_at").defaultNow().notNull(),
    sentAt: at("sent_at"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("event_message_deliveries_email_idx").on(t.messageId, t.email),
    index("event_message_deliveries_queued_idx")
      .on(t.dueAt)
      .where(sql`${t.status} = 'queued'`),
    check(
      "event_message_deliveries_status",
      sql`${t.status} in ('queued', 'sent', 'skipped', 'failed')`,
    ),
  ],
);

// An address that stopped an event's messages, by the link in one.
export const eventMessageStops = pgTable(
  "event_message_stops",
  {
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    // Lower-cased.
    email: text("email").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("event_message_stops_idx").on(t.eventId, t.email)],
);

// Part C2: what an attendee said after the event, from the after-event
// email's "How was it?": a score from 1 to 5 and a comment. One per address
// per event; answering again changes it.
export const eventFeedback = pgTable(
  "event_feedback",
  {
    id: text("id").primaryKey(),
    eventId: text("event_id")
      .notNull()
      .references(() => communityEvents.id, { onDelete: "cascade" }),
    // Lower-cased.
    email: text("email").notNull(),
    name: text("name").notNull(),
    score: integer("score").notNull(),
    comment: text("comment").notNull().default(""),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("event_feedback_email_idx").on(t.eventId, t.email),
    check("event_feedback_score", sql`${t.score} between 1 and 5`),
  ],
);
