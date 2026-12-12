/**
 * Shared types, constants, SQL predicates, and query/refund helpers for
 * event tickets (PRD 147, parts B1, B2a, B2b, C2, C3).
 *
 * Leaf module with zero sibling `tickets-*` imports so every domain
 * sub-module can depend on it cleanly without cycles.
 */
import {
  defaultTicketSettings,
  formatPrice,
  type TicketSettings,
  type TicketTierState,
  ticketLimits,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { SendEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import { goingCount, statusOf } from "../community/events.js";
import type { CheckoutVisitor } from "../store/checkout.js";
import {
  confirmedRefunds,
  recordOrderEvent,
  recordRefundRequest,
} from "../store/timeline.js";
import type { FollowUp } from "./follow-up.js";
import { ticketHref } from "./ticket-links.js";

const {
  communityEvents: events,
  eventTicketTiers: tiers,
  eventTicketSettings: ticketSettings,
  eventTickets: tickets,
  eventTicketWaitlist: waitlist,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
} = schema;

export type EventRow = typeof events.$inferSelect;
export type TierRow = typeof tiers.$inferSelect;
export type TicketRow = typeof tickets.$inferSelect;
export type WaiterRow = typeof waitlist.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;

/** Why a request ended without a yes (part B2b). */
export type RequestEnd = "declined" | "unanswered" | "event_cancelled";
export const requestEnds = new Set<string>([
  "declined",
  "unanswered",
  "event_cancelled",
]);

export type Runner = Pick<Database, "select">;
export type Executor = Database | BillingTransaction;

export type TicketsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

export const fail = (
  status: 400 | 403 | 404 | 409 | 410 | 503,
  message: string,
) => new HTTPException(status, { message });

export const publicAudiences = ["anyone", "unlisted"];
/** How long checkout keeps the tickets for its buyer. */
export const holdFor = ticketLimits.holdMinutes * 60_000;
/** Stripe's shortest session, and a minute: it's ended sooner by the tick. */
export const sessionFor = 31 * 60_000;
/** A ticket email older than this isn't sent late. */
export const mailFresh = 2 * 24 * 60 * 60_000;
export const mailBatch = 50;
export const hour = 60 * 60_000;
/** How long the host has to say yes (Stripe keeps a card's hold 7 days). */
export const approvalFor = ticketLimits.approvalDays * 24 * hour;
/** How long a freed place is kept for the first on the waitlist. */
export const offerFor = ticketLimits.offerHours * hour;
/** A cancelled event's holders not yet told are told by the tick after this. */
export const cancelGrace = 15 * 60_000;
/**
 * An approved request Stripe hasn't confirmed the payment of after this is
 * shown to the host plainly, and the tick logs it: its webhook endpoint is
 * probably missing payment_intent.succeeded and payment_intent.canceled.
 */
export const chargeLate = 30 * 60_000;
export const at0 = new Date(0);
/** A ticket's code: no 0/O or 1/I/L to misread at the door. */
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** The key a request's card hold is released with, by why it ended. */
export const releaseKeys = {
  declined: "ticket-decline",
  unanswered: "ticket-unanswered",
  event_cancelled: "ticket-event-cancelled",
} as const;

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const letters = [...bytes].map(
    (byte) => codeLetters[byte % codeLetters.length],
  );
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
}

/** A form a bot filled in: its hidden field, or sent faster than a person. */
export const looksAutomated = (input: {
  nickname?: string;
  elapsedMs?: number;
}) => !!input.nickname || (input.elapsedMs ?? 10_000) < 1_500;

/**
 * Tickets that take a place: valid ones, and held ones whose order is in
 * an open checkout (its hold not lapsed) or a payment still settling.
 */
export const holding = sql`(${orders.status} = 'processing' or (${orders.status} = 'pending' and ${orders.reservedUntil} > now()))`;

/**
 * Pending tickets take a place too (part B2b): free ones while they wait
 * for the host's yes, paid ones while their card stays authorised.
 */
export const waitingYes = sql`(${tickets.status} = 'pending' and (${tickets.orderId} is null or ${orders.status} = 'processing'))`;

/** A waitlist offer's own checkout still holds its place (part B2b). */
export const offerCheckout = sql`exists (select 1 from ${orders} where ${orders.id} = ${waitlist.orderId} and ${holding})`;

/**
 * A waitlist offer keeps its place (part B2b) while it's open and no
 * checkout of its own holds it instead (that one counts as a hold).
 */
export const offerHolds = sql`(${waitlist.status} = 'offered' and ${waitlist.offerUntil} > now() and not ${offerCheckout})`;

/** A tier's places taken: none yet. `held` is every kind held together. */
export const noneTaken = {
  sold: 0,
  held: 0,
  checkout: 0,
  waiting: 0,
  offered: 0,
};
export type Taken = typeof noneTaken;

/**
 * The tiers' places taken, by tier, and the event's: valid, and held (an
 * open checkout, a ticket waiting for the host's yes, a waitlist offer),
 * with the held ones by kind for the admin. `except` leaves out an order,
 * `exceptOffer` an offer (its own place).
 */
export async function countsOf(
  runner: Runner,
  eventId: string,
  { except, exceptOffer }: { except?: string; exceptOffer?: string } = {},
) {
  const [rows, offers] = await Promise.all([
    runner
      .select({
        tierId: tickets.tierId,
        sold: sql<number>`count(*) filter (where ${tickets.status} = 'valid')::int`,
        checkout: sql<number>`count(*) filter (where ${tickets.status} = 'held' and ${holding})::int`,
        waiting: sql<number>`count(*) filter (where ${waitingYes})::int`,
      })
      .from(tickets)
      .leftJoin(orders, eq(orders.id, tickets.orderId))
      .where(
        and(
          eq(tickets.eventId, eventId),
          ne(tickets.status, "void"),
          except
            ? sql`${tickets.orderId} is distinct from ${except}`
            : undefined,
        ),
      )
      .groupBy(tickets.tierId),
    runner
      .select({ tierId: waitlist.tierId, n: sql<number>`count(*)::int` })
      .from(waitlist)
      .where(
        and(
          eq(waitlist.eventId, eventId),
          offerHolds,
          exceptOffer ? ne(waitlist.id, exceptOffer) : undefined,
        ),
      )
      .groupBy(waitlist.tierId),
  ]);
  const byTier = new Map<string, Taken>();
  const all = { ...noneTaken };
  const add = (tierId: string | null, more: Partial<Taken>) => {
    const tier = tierId ? (byTier.get(tierId) ?? { ...noneTaken }) : null;
    for (const key of Object.keys(more) as (keyof Taken)[]) {
      const n = Number(more[key] ?? 0);
      all[key] += n;
      if (tier) tier[key] += n;
    }
    if (tierId && tier) byTier.set(tierId, tier);
  };
  for (const row of rows) {
    const checkout = Number(row.checkout);
    const waiting = Number(row.waiting);
    add(row.tierId, {
      sold: Number(row.sold),
      held: checkout + waiting,
      checkout,
      waiting,
    });
  }
  for (const row of offers) {
    const n = Number(row.n);
    add(row.tierId, { held: n, offered: n });
  }
  return { byTier, held: all.held, kinds: all };
}

/** The event's ticket product, if it has one. */
export async function productOf(runner: Runner, eventId: string) {
  const [row] = await runner
    .select()
    .from(products)
    .where(and(eq(products.eventId, eventId), eq(products.kind, "ticket")));
  return row ?? null;
}

/** Its tiers in order, each with its variant's price. */
export async function tiersOf(runner: Runner, eventId: string) {
  return runner
    .select({ tier: tiers, price: variants.price })
    .from(tiers)
    .innerJoin(variants, eq(variants.id, tiers.id))
    .where(eq(tiers.eventId, eventId))
    .orderBy(asc(tiers.position), asc(tiers.createdAt));
}

/** Whether an event sells tickets now: an active product with tiers. */
export async function sellsTickets(runner: Runner, eventId: string) {
  const [row] = await runner
    .select({ id: tiers.id })
    .from(tiers)
    .innerJoin(products, eq(products.eventId, tiers.eventId))
    .where(and(eq(tiers.eventId, eventId), eq(products.status, "active")))
    .limit(1);
  return !!row;
}

/** Places left of a tier, the event's too; null for no limit at all. */
export function remainingOf(
  tier: Pick<TierRow, "capacity">,
  taken: { sold: number; held: number } | undefined,
  eventLeft: number | null,
) {
  const own =
    tier.capacity === null
      ? null
      : Math.max(0, tier.capacity - (taken?.sold ?? 0) - (taken?.held ?? 0));
  if (own === null) return eventLeft;
  return eventLeft === null ? own : Math.min(own, eventLeft);
}

export function stateOf(
  tier: Pick<TierRow, "salesStart" | "salesEnd">,
  remaining: number | null,
  event: EventRow,
  at: Date,
): TicketTierState {
  const status = statusOf(event, at);
  if (status === "ended" || status === "cancelled") return "ended";
  if (tier.salesEnd && tier.salesEnd.getTime() <= at.getTime()) return "ended";
  if (tier.salesStart && tier.salesStart.getTime() > at.getTime())
    return "not_yet";
  if (remaining === 0) return "sold_out";
  return "on_sale";
}

/** Places left in the event, its free registrations and tickets taken. */
export async function eventLeftOf(
  runner: Runner,
  event: EventRow,
  held: number,
  { except }: { except?: string } = {},
) {
  if (event.capacity === null) return null;
  // goingCount counts valid tickets too; an order being checked again
  // leaves its own out (its tickets are held or void).
  const going = await goingCount(runner, event.id);
  const own = except
    ? await runner
        .select({ n: sql<number>`count(*)::int` })
        .from(tickets)
        .where(and(eq(tickets.orderId, except), eq(tickets.status, "valid")))
        .then(([row]) => Number(row?.n ?? 0))
    : 0;
  return Math.max(0, event.capacity - (going - own) - held);
}

/**
 * Whether an order's tickets still fit the event's and their tiers'
 * places, leaving the order's own out of the count.
 */
export async function placesFit(
  runner: Runner,
  event: EventRow,
  list: TicketRow[],
  orderId: string,
) {
  const counts = await countsOf(runner, event.id, { except: orderId });
  const eventLeft = await eventLeftOf(runner, event, counts.held, {
    except: orderId,
  });
  const wanted = new Map<string, number>();
  for (const row of list)
    if (row.tierId) wanted.set(row.tierId, (wanted.get(row.tierId) ?? 0) + 1);
  const tierRows = wanted.size
    ? await runner
        .select()
        .from(tiers)
        .where(inArray(tiers.id, [...wanted.keys()]))
    : [];
  return (
    (eventLeft === null || list.length <= eventLeft) &&
    tierRows.every((tier) => {
      const left = remainingOf(tier, counts.byTier.get(tier.id), null);
      return left === null || (wanted.get(tier.id) ?? 0) <= left;
    })
  );
}

/** An event's ticket options; the defaults while it has none saved. */
export async function settingsOf(
  runner: Runner,
  eventId: string,
): Promise<TicketSettings> {
  const [row] = await runner
    .select()
    .from(ticketSettings)
    .where(eq(ticketSettings.eventId, eventId));
  if (!row) return defaultTicketSettings;
  return {
    groupDiscount:
      row.groupMin !== null && row.groupPercent !== null
        ? { minTickets: row.groupMin, percentOff: row.groupPercent }
        : null,
    bookingFee:
      row.feeFixed > 0 || row.feeBps > 0
        ? { fixed: row.feeFixed, percent: row.feeBps / 100 }
        : null,
    transfers: row.transfers,
    cancellation:
      row.cancelHours === null ? null : { hoursBefore: row.cancelHours },
    questions: row.questions,
  };
}

/**
 * A cancelled event's orders with money left to refund (part B2b): paid,
 * with a ticket still standing.
 */
export async function refundableOrders(runner: Runner, eventId: string) {
  const ids = await runner
    .select({ id: tickets.orderId })
    .from(tickets)
    .where(
      and(
        eq(tickets.eventId, eventId),
        ne(tickets.status, "void"),
        isNotNull(tickets.orderId),
      ),
    )
    .groupBy(tickets.orderId);
  const list = ids.flatMap((row) => (row.id ? [row.id] : []));
  if (!list.length) return [];
  return runner
    .select()
    .from(orders)
    .where(
      and(
        inArray(orders.id, list),
        inArray(orders.status, ["paid", "partially_refunded"]),
        gt(orders.total, orders.amountRefunded),
      ),
    )
    .orderBy(asc(orders.number));
}

/** When a ticket can no longer be cancelled by its holder. */
export const cancelUntil = (event: EventRow, settings: TicketSettings) =>
  settings.cancellation
    ? new Date(
        event.startsAt.getTime() -
          settings.cancellation.hoursBefore * 60 * 60_000,
      )
    : null;

/** What a ticket's QR code holds: its page, which the door can read. */
export const qrContent = (
  origin: string,
  secret: string,
  id: string,
  version: number,
) => `${origin}${ticketHref(secret, id, version)}`;

/** The browser that opened a ticket checkout (part C3). */
export type TicketVisitor = Pick<
  CheckoutVisitor,
  "visitorId" | "attribution" | "referral"
>;

export type TicketsDeps = {
  /** The site's address, for links in emails and the QR codes. */
  origin: string;
  siteName?: () => Promise<string>;
  /** Signs the tickets' links (BETTER_AUTH_SECRET). */
  secret: string;
  sendEmail?: SendEmail;
  emailReady?: boolean;
  /** The store's Stripe calls; unset (or null) while Stripe isn't set up. */
  gateway?: () => StoreCheckoutGateway | null | undefined;
  publishableKey?: string;
  /** True when using a hosted MoR provider (Paddle, Lemon Squeezy, Whop). */
  hostedCheckout?: boolean;
  logger?: TicketsLogger;
  now?: () => Date;
  /**
   * Whether someone can read a space now (part B2b: a members' tier for
   * a space's members). Unset: nobody's let in, so the tier isn't sold.
   */
  opensSpace?: (userId: string, spaceId: string) => Promise<boolean>;
  /** The after-event email's words for one holder (part C2). */
  followUp?: Pick<FollowUp, "email">;
  /** An event's fields for its emails (PRD 155, part E). */
  emailFields?: (event: EventRow) => Promise<Record<string, string>>;
  analytics?: AnalyticsSink;
};

/**
 * Tickets' side of the store's order writer: Stripe's webhook calls it
 * inside its transaction once a ticket order is paid (orders.ts, `pay`).
 */
export type TicketOrders = {
  issue(
    tx: BillingTransaction,
    order: typeof orders.$inferSelect,
    context: BillingHookContext,
  ): Promise<void>;
  /**
   * A ticket order whose card is authorised but not charged (part B2b),
   * inside the webhook's transaction: its tickets wait for the host's yes.
   */
  authorised?(
    tx: BillingTransaction,
    order: typeof orders.$inferSelect,
    context: BillingHookContext,
  ): Promise<void>;
};

/** Shared runtime context passed from the coordinator into every sub-module. */
export type TicketsRuntime = {
  db: Database;
  deps: TicketsDeps;
  origin: string;
  now: () => Date;
  secret: string;
  logger?: TicketsLogger;
  gateway: () => StoreCheckoutGateway | null;
  checkoutOn: () => boolean;
  fieldsOf: (event: EventRow) => () => Promise<Record<string, string>>;
};

/**
 * Asks Stripe to refund an order, keyed so it's asked once, and puts it
 * on the order's timeline: what Stripe was asked for, or 0 when it
 * couldn't be (the order then says to refund it by hand).
 */
export async function askRefund(
  runtime: TicketsRuntime,
  order: OrderRow,
  amount: number,
  pending: number,
  words: {
    key: string;
    /** Why, on the timeline: "Asked Stripe to refund £20: <why>". */
    why: string;
    /** The note when Stripe isn't set up for it. */
    owed: string;
    /** The note when Stripe refused. */
    failed: string;
    log: string;
  },
): Promise<number> {
  const { db, gateway, logger } = runtime;
  const stripe = gateway();
  const note = (message: string) =>
    recordOrderEvent(db, {
      orderId: order.id,
      kind: "note",
      message: `${message}: refund it here`,
      at: new Date(),
    }).catch(() => undefined);
  if (!stripe || !order.stripePaymentIntentId) {
    await note(words.owed);
    return 0;
  }
  try {
    const made = await stripe.refund({
      paymentIntentId: order.stripePaymentIntentId,
      amount,
      orderId: order.id,
      reason: "requested_by_customer",
      idempotencyKey: words.key,
    });
    await recordRefundRequest(db, {
      orderId: order.id,
      refundId: made.id,
      amount: made.amount,
      refundedAfter: confirmedRefunds(order) + pending + made.amount,
      message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ${words.why}`,
    }).catch(() => undefined);
    return made.amount;
  } catch (error) {
    logger?.warn(
      {
        orderId: order.id,
        errorName: error instanceof Error ? error.name : "Error",
      },
      words.log,
    );
    await note(words.failed);
    return 0;
  }
}
