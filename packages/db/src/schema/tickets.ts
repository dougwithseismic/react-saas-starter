import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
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
    position: integer("position").notNull().default(0),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [index("event_ticket_tiers_event_idx").on(t.eventId, t.position)],
);

// One ticket per attendee. A paid ticket is made `held` when checkout opens,
// with its order; it counts against the places while the order is pending
// and its hold (store_orders.reserved_until, 15 minutes) hasn't lapsed.
// Stripe's webhook makes it `valid` once the order is paid, or `void` when
// the event filled first (the order is refunded). A free order's tickets
// are valid at once and have no order. A refund that takes the line back
// voids its tickets. Each ticket's page is reached by a link signed over
// its id, so no token is stored; `code` is what's printed and read out.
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
    // Who it's for: the buyer unless they named someone else.
    name: text("name").notNull(),
    email: text("email").notNull(),
    // What it cost, minor units.
    price: integer("price").notNull().default(0),
    status: text("status").notNull(),
    // Its short code, printed on it: unique, never reused.
    code: text("code").notNull().unique(),
    // Why it's void: `refunded`, `sold_out` or `expired`.
    voidReason: text("void_reason"),
    voidedAt: at("voided_at"),
    // Its email went (claimed first, so it goes once).
    emailedAt: at("emailed_at"),
    createdAt: at("created_at").defaultNow().notNull(),
    updatedAt: at("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("event_tickets_event_idx").on(t.eventId, t.status),
    index("event_tickets_tier_idx").on(t.tierId, t.status),
    index("event_tickets_order_idx").on(t.orderId),
    index("event_tickets_email_idx").on(sql`lower(${t.email})`),
    index("event_tickets_unmailed_idx")
      .on(t.createdAt)
      .where(sql`${t.emailedAt} is null and ${t.status} = 'valid'`),
    check(
      "event_tickets_status",
      sql`${t.status} in ('held', 'valid', 'void')`,
    ),
  ],
);
