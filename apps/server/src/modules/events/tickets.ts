/*
 * Tickets (PRD 147, part B1). An event for anyone (or unlisted) can sell
 * tickets instead of taking free registrations: its Tickets tab in Admin →
 * Events sets the tiers, each a variant of the event's own store product
 * (kind `ticket`, never listed in the shop) with the rules the store
 * doesn't know in event_ticket_tiers.
 *
 * Buying is the event page's own checkout, not the cart. The event's row
 * is held while the tiers' places are counted, so two buyers can't take
 * the last ticket: valid tickets and those in an open checkout (a pending
 * order whose 15-minute hold hasn't lapsed, or a payment still settling)
 * count, and the event's own capacity caps every tier together with its
 * free registrations. A free order's tickets are valid at once; a paid
 * one is a store order with a ticket per attendee `held`, paid through the
 * store's embedded Stripe Checkout. Stripe's webhook is the only writer of
 * payment state: the order writer's `paid` calls issueTickets here, inside
 * its transaction, which counts again and makes them valid, or, when the
 * event filled in the meantime (a hold that lapsed and was taken), voids
 * them and has Stripe refund the order.
 *
 * Each attendee gets one email with their tickets, each with its QR code
 * (which holds the ticket's page) and link; each ticket's page is reached
 * by a signed link, no account needed. A refund that takes a ticket line
 * back voids its tickets (bundles.ts, revokeGrants).
 *
 * Part B2a. The options beside the tiers (event_ticket_settings): a group
 * discount, a booking fee folded into each paid ticket's line, the event's
 * questions, passing tickets on, and the self-serve cancellation cut-off.
 * A discount code limited to the event (store_discounts.event_id) is typed
 * into the same box as an access code; checkout prices the order with
 * priceTickets (the event's page does too) and hands Stripe a coupon made
 * for that order alone, so a code for some tiers or a group discount comes
 * off exactly. A ticket's holder fixes its name and answers, passes it on
 * (its link's version moves on, so the old link stops working) or cancels
 * it, from its page: a paid one is refunded its price through Stripe.
 *
 * Part B2b. A tier can be for members only (of a space, a plan or a
 * course): shown to everyone, bought only by a signed-in member. A tier
 * can need the host's yes: a paid checkout only authorises the card
 * (manual capture), and once Stripe says it's authorised (the session
 * completes unpaid, so the store holds the order as `processing`) its
 * tickets are `pending` for up to 7 days. A yes captures the payment, and
 * Stripe's `payment_intent.succeeded` pays the order, which makes them
 * valid as any paid order's are; a no, or no answer, releases it and
 * voids them. Free ones wait the same way with no card. Sold out, people
 * join a waitlist; a freed place (a cancelled, refunded or declined
 * ticket, a lapsed hold, more places) is offered to the first in line for
 * 24 hours, kept like a hold, and their link's checkout buys it.
 * Cancelling an event tells its ticket holders, and can refund every
 * paid order in full through Stripe ("Refund everyone").
 */
import {
  type AdminEventTickets,
  type AdminTicketTier,
  accessCode,
  defaultTicketSettings,
  type EmailBlock,
  type EventPlace,
  type EventTickets,
  eventCalendar,
  eventClock,
  eventDay,
  eventPath,
  eventTicketsInputSchema,
  eventWhenWords,
  eventZoneName,
  formatPrice,
  joinOpensAt,
  opensCourse,
  type PublicTicket,
  type PublicTicketTier,
  passes,
  placeHasVenue,
  placeIsOnline,
  priceTickets,
  readCourseAccess,
  readTicketMembers,
  rulePlanWords,
  type StoreSettings,
  storeCheckoutBranding,
  type TicketCancel,
  type TicketCheckout,
  type TicketCodeDiscount,
  type TicketDecision,
  type TicketEmailReason,
  type TicketMembers,
  type TicketRefundAll,
  type TicketSettings,
  type TicketStatus,
  type TicketTierState,
  type TicketTransfer,
  type TicketWaitlist,
  ticketAnswers,
  ticketCharges,
  ticketCheckoutInputSchema,
  ticketEditInputSchema,
  ticketLimits,
  ticketPassedOnMessage,
  ticketPath,
  ticketTransferInputSchema,
  ticketVoidWords,
  ticketWaitlistInputSchema,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { SendEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import {
  coverOf,
  goingCount,
  goneMessage,
  locationOf,
  statusOf,
} from "../community/events.js";
import { viewerOf } from "../courses/service.js";
import { revokeGrants } from "../store/bundles.js";
import { discountIssue, timesUsed } from "../store/cart.js";
import type { CheckoutVisitor } from "../store/checkout.js";
import { readStoreSettings } from "../store/service.js";
import {
  confirmedRefunds,
  recordOrderEvent,
  recordRefundRequest,
  refundPending,
} from "../store/timeline.js";
import type { FollowUp } from "./follow-up.js";
import {
  ticketHref,
  ticketLinkOf,
  ticketToken,
  waitlistIdOf,
  waitlistToken,
} from "./ticket-links.js";
import { ticketQrGif, ticketQrSvg } from "./ticket-qr.js";

const {
  communityEvents: events,
  eventRegistrations: registrations,
  eventTicketTiers: tiers,
  eventTicketSettings: ticketSettings,
  eventTickets: tickets,
  eventTicketNotices: holderNotices,
  eventTicketWaitlist: waitlist,
  communitySpaces: spaces,
  courses,
  storeDiscounts: discounts,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

type EventRow = typeof events.$inferSelect;
type TierRow = typeof tiers.$inferSelect;
type TicketRow = typeof tickets.$inferSelect;
type WaiterRow = typeof waitlist.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
/** Why a request ended without a yes (part B2b). */
type RequestEnd = "declined" | "unanswered" | "event_cancelled";
const requestEnds = new Set<string>([
  "declined",
  "unanswered",
  "event_cancelled",
]);
type Runner = Pick<Database, "select">;
type Executor = Database | BillingTransaction;

export type TicketsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

const fail = (status: 400 | 403 | 404 | 409 | 410 | 503, message: string) =>
  new HTTPException(status, { message });
const publicAudiences = ["anyone", "unlisted"];
/** How long checkout keeps the tickets for its buyer. */
const holdFor = ticketLimits.holdMinutes * 60_000;
/** Stripe's shortest session, and a minute: it's ended sooner by the tick. */
const sessionFor = 31 * 60_000;
/** A ticket email older than this isn't sent late. */
const mailFresh = 2 * 24 * 60 * 60_000;
const mailBatch = 50;
const hour = 60 * 60_000;
/** How long the host has to say yes (Stripe keeps a card's hold 7 days). */
const approvalFor = ticketLimits.approvalDays * 24 * hour;
/** How long a freed place is kept for the first on the waitlist. */
const offerFor = ticketLimits.offerHours * hour;
/** A cancelled event's holders not yet told are told by the tick after this. */
const cancelGrace = 15 * 60_000;
/**
 * An approved request Stripe hasn't confirmed the payment of after this is
 * shown to the host plainly, and the tick logs it: its webhook endpoint is
 * probably missing payment_intent.succeeded and payment_intent.canceled.
 */
const chargeLate = 30 * 60_000;
const at0 = new Date(0);
/** A ticket's code: no 0/O or 1/I/L to misread at the door. */
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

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
const holding = sql`(${orders.status} = 'processing' or (${orders.status} = 'pending' and ${orders.reservedUntil} > now()))`;

/**
 * Pending tickets take a place too (part B2b): free ones while they wait
 * for the host's yes, paid ones while their card stays authorised.
 */
const waitingYes = sql`(${tickets.status} = 'pending' and (${tickets.orderId} is null or ${orders.status} = 'processing'))`;

/** A waitlist offer's own checkout still holds its place (part B2b). */
const offerCheckout = sql`exists (select 1 from ${orders} where ${orders.id} = ${waitlist.orderId} and ${holding})`;

/**
 * A waitlist offer keeps its place (part B2b) while it's open and no
 * checkout of its own holds it instead (that one counts as a hold).
 */
const offerHolds = sql`(${waitlist.status} = 'offered' and ${waitlist.offerUntil} > now() and not ${offerCheckout})`;

/** A tier's places taken: none yet. `held` is every kind held together. */
const noneTaken = { sold: 0, held: 0, checkout: 0, waiting: 0, offered: 0 };
type Taken = typeof noneTaken;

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

function stateOf(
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
async function placesFit(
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
async function settingsOf(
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
async function refundableOrders(runner: Runner, eventId: string) {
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

/**
 * The orders that used a code: paid store orders, and free ticket
 * checkouts it made free (their tickets share a buyer and a moment). With
 * `holds`, a ticket checkout still being paid for (or settling) counts
 * too, until its hold lapses: each paid order has a coupon of its own, so Stripe can't
 * hold a code to its limit, and two buyers in the same few minutes would
 * otherwise both get it.
 */
export async function ticketCodeUses(
  runner: Executor,
  code: string,
  { holds = false }: { holds?: boolean } = {},
) {
  const [paid, free, held] = await Promise.all([
    timesUsed(runner, code),
    runner
      .select({
        n: sql<number>`count(distinct (${tickets.buyerEmail}, ${tickets.createdAt}))::int`,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.discountCode, code),
          isNull(tickets.orderId),
          inArray(tickets.status, ["valid", "pending"]),
        ),
      )
      .then(([row]) => Number(row?.n ?? 0)),
    holds
      ? runner
          .select({ n: sql<number>`count(*)::int` })
          .from(orders)
          .where(
            and(
              sql`${orders.promotionCodes} @> jsonb_build_array(${code}::text)`,
              // Being paid for, or settling (a bank debit, or a card
              // waiting for the host's yes): Stripe counts it once paid.
              holding,
            ),
          )
          .then(([row]) => Number(row?.n ?? 0))
      : 0,
  ]);
  return paid + free + held;
}

/** When a ticket can no longer be cancelled by its holder. */
const cancelUntil = (event: EventRow, settings: TicketSettings) =>
  settings.cancellation
    ? new Date(
        event.startsAt.getTime() -
          settings.cancellation.hoursBefore * 60 * 60_000,
      )
    : null;

/** What a ticket's QR code holds: its page, which the door can read. */
const qrContent = (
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

/** Who a members' tier is for, in words. */
async function membersWords(runner: Runner, rule: TicketMembers) {
  if ("plans" in rule)
    return `For ${rulePlanWords({ plans: rule.plans })} members`;
  if ("space" in rule) {
    const [row] = rule.space
      ? await runner
          .select({ name: spaces.name })
          .from(spaces)
          .where(eq(spaces.id, rule.space))
      : [];
    return row ? `For members of ${row.name}` : "For members";
  }
  const [row] = await runner
    .select({ title: courses.title })
    .from(courses)
    .where(eq(courses.id, rule.course));
  return row ? `For people on ${row.title}` : "For members";
}

export function createTickets(db: Database, deps: TicketsDeps) {
  const origin = deps.origin.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const { secret, logger } = deps;
  const gateway = () => deps.gateway?.() ?? null;
  const checkoutOn = () => !!gateway() && !!deps.publishableKey;
  /** An event's fields, for a ticket email whose design holds one. */
  const fieldsOf = (event: EventRow) => async () =>
    (await deps.emailFields?.(event)) ?? {};

  /* Members' tiers (part B2b) --------------------------------------------- */

  /**
   * Whether someone is one of a members' tier's members now, by the rules
   * that open the rest: a space's readers as the community decides, plans
   * as a paywall does, a course as its space does (enrolled, and it still
   * opens for them). `who`: what they may open, worked out once a request.
   */
  async function isMember(
    userId: string,
    rule: TicketMembers,
    who: () => ReturnType<typeof viewerOf> = () => viewerOf(db, userId),
  ) {
    if ("space" in rule)
      return !!rule.space && !!(await deps.opensSpace?.(userId, rule.space));
    const found = await who();
    if (!found) return false;
    const { viewer } = found;
    if ("plans" in rule) return passes({ plans: rule.plans }, viewer);
    const [course] = await db
      .select({ id: courses.id, access: courses.access })
      .from(courses)
      .where(eq(courses.id, rule.course));
    return (
      !!course &&
      opensCourse(
        { id: course.id, access: readCourseAccess(course.access) },
        viewer,
      ) &&
      (viewer.staff === true || !!viewer.courseClocks?.[course.id])
    );
  }

  /* The waitlist's links (part B2b) --------------------------------------- */

  const offerHref = (event: EventRow, id: string) =>
    `${eventPath(event.slug ?? "")}?offer=${encodeURIComponent(waitlistToken(secret, id))}`;

  /** A waitlist place by its link, or null for a link that isn't one. */
  async function waiterOf(runner: Runner, token: string | undefined) {
    const id = token ? waitlistIdOf(secret, token) : null;
    if (!id) return null;
    const [row] = await runner
      .select()
      .from(waitlist)
      .where(eq(waitlist.id, id));
    return row ?? null;
  }

  /** An offer that keeps its place now: open, and not lapsed. */
  const offerOpen = (row: WaiterRow, at: Date) =>
    row.status === "offered" &&
    !!row.offerUntil &&
    row.offerUntil.getTime() > at.getTime();

  /* Codes ----------------------------------------------------------------- */

  /**
   * A code typed on an event's page or at its checkout, as a discount on
   * its tickets: its terms, or why it doesn't work. `ours`: a discount
   * limited to this event (not a shop code, nor none at all).
   */
  async function discountFor(
    runner: Executor,
    event: EventRow,
    typed: string,
    settings: StoreSettings,
  ): Promise<{
    discount: TicketCodeDiscount | null;
    issue: string | null;
    ours: boolean;
  }> {
    const code = accessCode(typed);
    if (!code) return { discount: null, issue: null, ours: false };
    const [row] = await runner
      .select()
      .from(discounts)
      .where(eq(discounts.code, code));
    if (!row) return { discount: null, issue: null, ours: false };
    if (row.eventId !== event.id)
      return {
        discount: null,
        issue: "That code isn't for these tickets",
        ours: false,
      };
    // Checkouts paying for it count: the event's row is held while one is
    // placed, so two for its codes take turns and the second sees the first.
    const used =
      row.maxRedemptions === null
        ? 0
        : await ticketCodeUses(runner, row.code, { holds: true });
    // The minimum is the tickets' it's for: priceTickets checks it.
    const issue = discountIssue(
      row,
      used,
      Number.MAX_SAFE_INTEGER,
      settings,
      now(),
    );
    if (issue) return { discount: null, issue, ours: true };
    return {
      discount: {
        code: row.code,
        kind: row.percentOff !== null ? "percent" : "amount",
        value: row.percentOff ?? row.amountOff ?? 0,
        tierIds: row.tierIds,
        minimum: row.minimum,
      },
      issue: null,
      ours: true,
    };
  }

  /* What a visitor reads -------------------------------------------------- */

  /**
   * An event's tickets on its page: the tiers on show (a hidden one only
   * with its code) and how many are left. Null for an event without tiers.
   */
  async function forEvent(
    event: EventRow,
    {
      code,
      offer: offerToken,
      viewer = null,
    }: { code?: string; offer?: string; viewer?: { id: string } | null } = {},
  ): Promise<EventTickets | null> {
    if (!publicAudiences.includes(event.audience)) return null;
    const product = await productOf(db, event.id);
    if (product?.status !== "active") return null;
    const rows = await tiersOf(db, event.id);
    if (!rows.length) return null;
    const at = now();
    // A waitlist link's place: an open offer's own place is theirs.
    const waiter = await waiterOf(db, offerToken);
    const own = waiter?.eventId === event.id ? waiter : null;
    const offered = own && offerOpen(own, at) ? own : null;
    const counts = await countsOf(db, event.id, {
      exceptOffer: offered?.id,
    });
    const eventLeft = await eventLeftOf(db, event, counts.held);
    const typed = code ? accessCode(code) : "";
    const [settings, options] = await Promise.all([
      readStoreSettings(db),
      settingsOf(db, event.id),
    ]);
    const shown: PublicTicketTier[] = [];
    // Members' tiers: their words and the viewer's access, all at once.
    const ruled: Promise<void>[] = [];
    let access: ReturnType<typeof viewerOf> | undefined;
    const who = () => (access ??= viewerOf(db, viewer?.id ?? ""));
    let hiddenTiers = false;
    let revealed = false;
    for (const { tier, price } of rows) {
      if (tier.accessCode) {
        hiddenTiers = true;
        if (tier.accessCode !== typed && offered?.tierId !== tier.id) continue;
        if (tier.accessCode === typed) revealed = true;
      }
      const remaining = remainingOf(
        tier,
        counts.byTier.get(tier.id),
        eventLeft,
      );
      const rule = readTicketMembers(tier.members);
      const one: PublicTicketTier = {
        id: tier.id,
        name: tier.name,
        description: tier.description,
        price: price ?? 0,
        payWhatYouWant: tier.payWhatYouWant,
        minPerOrder: tier.minPerOrder,
        maxPerOrder: tier.maxPerOrder,
        remaining,
        state: stateOf(tier, remaining, event, at),
        opensAt: tier.salesStart?.toISOString() ?? null,
        closesAt: tier.salesEnd?.toISOString() ?? null,
        hidden: !!tier.accessCode,
        members: null,
        approval: tier.approval,
      };
      shown.push(one);
      if (rule)
        ruled.push(
          Promise.all([
            membersWords(db, rule),
            !!viewer && isMember(viewer.id, rule, who),
          ]).then(([label, you]) => {
            one.members = { label, you };
          }),
        );
    }
    await Promise.all(ruled);
    const prices = shown.map((tier) => tier.price);
    const status = statusOf(event, at);
    const soldOut =
      eventLeft === 0 ||
      (shown.length > 0 && shown.every((tier) => tier.state === "sold_out"));
    // The code typed: an access code, a discount on these tickets, or both.
    const found = typed ? await discountFor(db, event, typed, settings) : null;
    const [anyCode] = hiddenTiers
      ? [true]
      : await db
          .select({ id: discounts.id })
          .from(discounts)
          .where(
            and(eq(discounts.eventId, event.id), eq(discounts.active, true)),
          )
          .limit(1);
    return {
      currency: settings.currency,
      tiers: shown,
      checkout: checkoutOn() ? "on" : "off",
      hiddenTiers,
      takesCodes: !!anyCode,
      soldOut,
      waitlist:
        soldOut &&
        !offered &&
        status !== "ended" &&
        status !== "cancelled" &&
        !!deps.sendEmail &&
        !!deps.emailReady,
      offer: own ? offerView(own, offered) : null,
      from: prices.length ? Math.min(...prices) : null,
      to: prices.length ? Math.max(...prices) : null,
      fee: options.bookingFee,
      groupDiscount: options.groupDiscount,
      questions: options.questions,
      discount: found?.discount ?? null,
      codeIssue:
        typed && !revealed && !found?.discount
          ? (found?.issue ?? "That code isn't valid")
          : null,
      transfers: options.transfers,
      cancellation: options.cancellation,
    };
  }

  /** A waitlist link's place in line, on the event's page. */
  function offerView(
    row: WaiterRow,
    offered: WaiterRow | null,
  ): NonNullable<EventTickets["offer"]> {
    const base = {
      tierId: row.tierId,
      name: row.name,
      email: row.email,
      until: null,
    };
    if (offered?.offerUntil)
      return {
        ...base,
        state: "offered",
        until: offered.offerUntil.toISOString(),
        words: "A place is kept for you: buy it before the time's up.",
      };
    if (row.status === "waiting")
      return {
        ...base,
        state: "waiting",
        words:
          "You're on the waitlist. If a place frees up, we'll email you and keep it for you for 24 hours.",
      };
    return {
      ...base,
      state: "over",
      words:
        row.status === "bought"
          ? "You bought this place: your ticket's in your email."
          : row.status === "left"
            ? "You've left the waitlist: any place kept for you goes to the next in line."
            : row.status === "closed"
              ? "The waitlist closed."
              : "The time to buy this place ran out, so it went to the next in line.",
    };
  }

  /** Places held in open checkouts, for the event's places left. */
  async function heldCount(eventId: string) {
    return (await countsOf(db, eventId)).held;
  }

  /* Admin → Events → Tickets ---------------------------------------------- */

  async function adminView(
    runner: Executor,
    eventId: string,
  ): Promise<AdminEventTickets> {
    const [event] = await runner
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw fail(404, "That event isn't here any more");
    const [
      product,
      rows,
      counts,
      settings,
      registered,
      options,
      codeRows,
      spaceRows,
      courseRows,
      waitingRows,
      pendingRows,
      refundable,
    ] = await Promise.all([
      productOf(runner, eventId),
      tiersOf(runner, eventId),
      countsOf(runner, eventId),
      readStoreSettings(db),
      runner
        .select({ n: sql<number>`count(*)::int` })
        .from(registrations)
        .where(
          and(
            eq(registrations.eventId, eventId),
            eq(registrations.status, "going"),
          ),
        )
        .then(([row]) => Number(row?.n ?? 0)),
      settingsOf(runner, eventId),
      runner
        .select()
        .from(discounts)
        .where(eq(discounts.eventId, eventId))
        .orderBy(asc(discounts.createdAt)),
      runner
        .select({ id: spaces.id, name: spaces.name })
        .from(spaces)
        .orderBy(asc(spaces.position), asc(spaces.name)),
      runner
        .select({ id: courses.id, name: courses.title })
        .from(courses)
        .orderBy(asc(courses.title)),
      runner
        .select()
        .from(waitlist)
        .where(
          and(
            eq(waitlist.eventId, eventId),
            inArray(waitlist.status, ["waiting", "offered"]),
          ),
        )
        .orderBy(asc(waitlist.createdAt), asc(waitlist.id)),
      runner
        .select({ ticket: tickets, order: orders })
        .from(tickets)
        .leftJoin(orders, eq(orders.id, tickets.orderId))
        .where(
          and(
            eq(tickets.eventId, eventId),
            eq(tickets.status, "pending"),
            // Waiting for the host, or approved and being charged.
            or(isNotNull(tickets.approvalUntil), isNotNull(tickets.approvedAt)),
          ),
        )
        .orderBy(asc(tickets.createdAt), asc(tickets.code)),
      // Only a cancelled event offers Refund everyone.
      event.cancelledAt
        ? refundableOrders(runner, eventId).then((list) => list.length)
        : 0,
    ]);
    const at = now();
    const eventLeft = await eventLeftOf(runner, event, counts.held);
    const tierName = new Map(rows.map(({ tier }) => [tier.id, tier.name]));
    const codes = await Promise.all(
      codeRows.map(async (row) => ({
        id: row.id,
        code: row.code,
        kind: (row.percentOff !== null ? "percent" : "amount") as
          | "percent"
          | "amount",
        value: row.percentOff ?? row.amountOff ?? 0,
        tiers: row.tierIds.flatMap((id) => {
          const name = tierName.get(id);
          return name ? [name] : [];
        }),
        used: await ticketCodeUses(runner, row.code),
        maxRedemptions: row.maxRedemptions,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        active: row.active,
      })),
    );
    const active = product?.status === "active";
    const list: AdminTicketTier[] = (active ? rows : []).map(
      ({ tier, price }) => {
        const taken = counts.byTier.get(tier.id);
        const remaining = remainingOf(tier, taken, eventLeft);
        return {
          id: tier.id,
          name: tier.name,
          description: tier.description,
          price: price ?? 0,
          capacity: tier.capacity,
          salesStart: tier.salesStart?.toISOString() ?? null,
          salesEnd: tier.salesEnd?.toISOString() ?? null,
          minPerOrder: tier.minPerOrder,
          maxPerOrder: tier.maxPerOrder,
          accessCode: tier.accessCode,
          payWhatYouWant: tier.payWhatYouWant,
          members: readTicketMembers(tier.members),
          approval: tier.approval,
          sold: taken?.sold ?? 0,
          held: taken?.checkout ?? 0,
          waiting: taken?.waiting ?? 0,
          offered: taken?.offered ?? 0,
          state: stateOf(tier, remaining, event, at),
        };
      },
    );
    let sold = 0;
    for (const value of counts.byTier.values()) sold += value.sold;
    return {
      eventId,
      currency: settings.currency,
      capacity: event.capacity,
      registered,
      sold,
      held: counts.kinds.checkout,
      waiting: counts.kinds.waiting,
      offered: counts.kinds.offered,
      tiers: list,
      checkout: checkoutOn() ? "on" : "off",
      productId: product?.id ?? null,
      settings: options,
      codes,
      memberChoices: { spaces: spaceRows, courses: courseRows },
      requests: requestsOf(pendingRows),
      waitlist: waitingRows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        status: row.status as "waiting" | "offered",
        offerUntil: row.offerUntil?.toISOString() ?? null,
        at: row.createdAt.toISOString(),
      })),
      refundable: event.cancelledAt ? refundable : 0,
      updatedAt: product?.updatedAt.toISOString() ?? null,
    };
  }

  /**
   * Pending tickets as the requests they came in, oldest first. One the
   * host approved is being charged until Stripe's webhook pays its order;
   * late once that's taken more than half an hour.
   */
  function requestsOf(
    list: { ticket: TicketRow; order: OrderRow | null }[],
  ): AdminEventTickets["requests"] {
    const at = now().getTime();
    const byRequest = new Map<string, AdminEventTickets["requests"][number]>();
    for (const { ticket, order } of list) {
      const id = ticket.requestId ?? ticket.id;
      const approved = ticket.approvalUntil ? null : ticket.approvedAt;
      const request = byRequest.get(id) ?? {
        id,
        name: order?.name || ticket.name,
        email: order?.email || ticket.buyerEmail,
        tickets: [],
        total: order?.total ?? 0,
        until: (ticket.approvalUntil ?? at0).toISOString(),
        at: ticket.createdAt.toISOString(),
        charging: approved
          ? {
              since: approved.toISOString(),
              late: at - approved.getTime() > chargeLate,
            }
          : null,
      };
      request.tickets.push({ name: ticket.name, tier: ticket.tierName });
      byRequest.set(id, request);
    }
    return [...byRequest.values()];
  }

  /**
   * Saves an event's tiers: makes its product the first time, a variant
   * per new tier, and takes off one without tickets. One with tickets
   * stays (close its sales instead). An empty list stops selling.
   */
  async function save(actorId: string, eventId: string, raw: unknown) {
    const input = eventTicketsInputSchema.parse(raw);
    const at = now();
    await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) throw fail(404, "That event isn't here any more");
      if (input.tiers.length && !publicAudiences.includes(event.audience))
        throw fail(
          400,
          "Tickets are sold for events for anyone or unlisted ones. Change who it's for first.",
        );
      const product = await productOf(tx, eventId);
      const base = input.baseUpdatedAt ? Date.parse(input.baseUpdatedAt) : null;
      if ((product?.updatedAt.getTime() ?? null) !== base)
        throw fail(
          409,
          "Someone else changed this event's tickets. Reload to see their changes.",
        );
      const names = input.tiers.map((tier) => tier.name.toLowerCase());
      if (new Set(names).size !== names.length)
        throw fail(400, "Give each ticket its own name");
      // A members' tier for a space or course that's here (part B2b).
      for (const tier of input.tiers) {
        const rule = tier.members;
        if (!rule || "plans" in rule) continue;
        const [found] =
          "space" in rule
            ? await tx
                .select({ id: spaces.id })
                .from(spaces)
                .where(eq(spaces.id, rule.space))
            : await tx
                .select({ id: courses.id })
                .from(courses)
                .where(eq(courses.id, rule.course));
        if (!found)
          throw fail(
            400,
            `${tier.name} is for the members of a ${"space" in rule ? "space" : "course"} that isn't here any more. Choose another.`,
          );
      }
      const current = await tiersOf(tx, eventId);
      const known = new Set(current.map((row) => row.tier.id));
      const kept = new Set(
        input.tiers.flatMap((tier) =>
          tier.id && known.has(tier.id) ? [tier.id] : [],
        ),
      );
      const gone = current.filter((row) => !kept.has(row.tier.id));
      if (gone.length) {
        const sold = await tx
          .select({ tierId: tickets.tierId })
          .from(tickets)
          .where(
            and(
              inArray(
                tickets.tierId,
                gone.map((row) => row.tier.id),
              ),
              ne(tickets.status, "void"),
            ),
          )
          .limit(1);
        const named = gone.find((row) => row.tier.id === sold[0]?.tierId);
        if (named)
          throw fail(
            409,
            `${named.tier.name} has tickets, so it stays: end its sales instead of removing it`,
          );
        await tx.delete(variants).where(
          inArray(
            variants.id,
            gone.map((row) => row.tier.id),
          ),
        );
      }
      let productId = product?.id ?? null;
      const options = [
        { name: "Ticket", values: input.tiers.map((tier) => tier.name) },
      ];
      if (!productId && input.tiers.length) {
        productId = crypto.randomUUID();
        await tx.insert(products).values({
          id: productId,
          slug: `event-tickets-${eventId}`,
          title: event.title,
          description: event.summary,
          kind: "ticket",
          eventId,
          status: "active",
          options,
          createdBy: actorId,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
          publishedAt: at,
        });
      } else if (productId)
        await tx
          .update(products)
          .set({
            title: event.title,
            options: input.tiers.length ? options : [],
            status: input.tiers.length ? "active" : "archived",
            updatedBy: actorId,
            updatedAt: at,
            ...(input.tiers.length && !product?.publishedAt
              ? { publishedAt: at }
              : {}),
          })
          .where(eq(products.id, productId));
      if (input.settings) {
        const next = input.settings;
        const values = {
          groupMin: next.groupDiscount?.minTickets ?? null,
          groupPercent: next.groupDiscount?.percentOff ?? null,
          feeFixed: next.bookingFee?.fixed ?? 0,
          feeBps: next.bookingFee
            ? Math.round(next.bookingFee.percent * 100)
            : 0,
          transfers: next.transfers,
          cancelHours: next.cancellation?.hoursBefore ?? null,
          questions: next.questions,
          updatedAt: at,
        };
        await tx
          .insert(ticketSettings)
          .values({ eventId, ...values })
          .onConflictDoUpdate({ target: ticketSettings.eventId, set: values });
      }
      if (!productId) return;
      for (const [position, tier] of input.tiers.entries()) {
        const fields = {
          name: tier.name,
          description: tier.description,
          capacity: tier.capacity,
          salesStart: tier.salesStart ? new Date(tier.salesStart) : null,
          salesEnd: tier.salesEnd ? new Date(tier.salesEnd) : null,
          minPerOrder: tier.minPerOrder,
          maxPerOrder: tier.maxPerOrder,
          accessCode: tier.accessCode,
          payWhatYouWant: tier.payWhatYouWant,
          members: tier.members,
          approval: tier.approval,
          position,
          updatedAt: at,
        };
        if (tier.id && kept.has(tier.id)) {
          await tx
            .update(variants)
            .set({
              options: [tier.name],
              price: tier.price,
              position,
              available: true,
              updatedAt: at,
            })
            .where(eq(variants.id, tier.id));
          await tx.update(tiers).set(fields).where(eq(tiers.id, tier.id));
        } else {
          const id = crypto.randomUUID();
          await tx.insert(variants).values({
            id,
            productId,
            position,
            options: [tier.name],
            price: tier.price,
            createdAt: at,
            updatedAt: at,
          });
          await tx
            .insert(tiers)
            .values({ id, eventId, ...fields, createdAt: at });
        }
      }
    });
    return adminView(db, eventId);
  }

  /* Checkout -------------------------------------------------------------- */

  /**
   * Buys tickets from an event's page. Free: made valid now and emailed.
   * Paid: a store order holding them for 15 minutes, and Stripe's
   * embedded checkout to pay it.
   */
  async function checkout(
    slug: string,
    raw: unknown,
    viewer: { id: string } | null = null,
    /**
     * The browser that opened it (part C3), as the store's checkout keeps
     * it: on a paid order for its Purchase and referral, and the visit on
     * each ticket for where sales came from.
     */
    visitor: TicketVisitor | null = null,
  ): Promise<TicketCheckout> {
    const input = ticketCheckoutInputSchema.parse(raw);
    // A form bots fill in: refused, and nothing kept.
    if (looksAutomated(input))
      throw fail(400, "That didn't go through. Try again.");
    // A members' tier is for its members (part B2b): checked before the
    // event's row is held, as working out who someone is takes a while.
    const ruled = await db
      .select({ name: tiers.name, members: tiers.members })
      .from(tiers)
      .where(
        inArray(
          tiers.id,
          input.lines.map((line) => line.tierId),
        ),
      );
    for (const tier of ruled) {
      const rule = readTicketMembers(tier.members);
      if (!rule) continue;
      if (!viewer)
        throw fail(403, `${tier.name} is for members: sign in to buy it`);
      if (!(await isMember(viewer.id, rule)))
        throw fail(
          403,
          `${tier.name} is ${(await membersWords(db, rule)).replace(/^For /, "for ")} only`,
        );
    }
    const at = now();
    const settings = await readStoreSettings(db);
    const placed = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(
          and(eq(events.slug, slug), inArray(events.audience, publicAudiences)),
        )
        .for("update");
      if (!event?.publishedAt) throw fail(404, goneMessage);
      const status = statusOf(event, at);
      if (status === "cancelled") throw fail(409, "This event is cancelled");
      if (status === "ended") throw fail(409, "This event is over");
      const product = await productOf(tx, event.id);
      if (product?.status !== "active")
        throw fail(409, "This event doesn't sell tickets");
      // A waitlist offer (part B2b): its one place, kept for them.
      const waiter = input.offer ? await waiterOf(tx, input.offer) : null;
      if (input.offer && waiter?.eventId !== event.id)
        throw fail(404, "That waitlist link isn't for this event");
      if (waiter) await checkOffer(tx, waiter, input.lines, at);
      const rows = await tiersOf(tx, event.id);
      const counts = await countsOf(tx, event.id, { exceptOffer: waiter?.id });
      const eventLeft = await eventLeftOf(tx, event, counts.held);
      const typed = input.code ? accessCode(input.code) : "";
      const seen = new Set<string>();
      const lines: {
        tier: TierRow;
        quantity: number;
        amount: number;
      }[] = [];
      for (const line of input.lines) {
        if (seen.has(line.tierId)) throw fail(400, "Choose each ticket once");
        seen.add(line.tierId);
        const found = rows.find((row) => row.tier.id === line.tierId);
        const kept = waiter?.tierId === line.tierId;
        if (
          !found ||
          (found.tier.accessCode && found.tier.accessCode !== typed && !kept)
        )
          throw fail(
            409,
            "That ticket isn't on sale any more. Reload and choose again.",
          );
        const { tier } = found;
        const remaining = remainingOf(
          tier,
          counts.byTier.get(tier.id),
          eventLeft,
        );
        const state = stateOf(tier, remaining, event, at);
        // A kept place is theirs whatever the tier's sales dates say.
        if (state === "not_yet" && !kept)
          throw fail(409, `${tier.name} isn't on sale yet`);
        if (state === "ended" && !kept)
          throw fail(409, `${tier.name} is no longer on sale`);
        if (state === "sold_out") throw fail(409, `${tier.name} is sold out`);
        if (line.quantity < tier.minPerOrder)
          throw fail(400, `Choose ${tier.minPerOrder} ${tier.name} at least`);
        if (line.quantity > tier.maxPerOrder)
          throw fail(
            400,
            `You can buy ${tier.maxPerOrder} ${tier.name} at most`,
          );
        if (remaining !== null && line.quantity > remaining)
          throw fail(
            409,
            `Only ${remaining} ${tier.name} ${remaining === 1 ? "is" : "are"} left`,
          );
        const price = found.price ?? 0;
        const amount = tier.payWhatYouWant ? (line.amount ?? price) : price;
        if (amount < price)
          throw fail(
            400,
            `Pay ${formatPrice(price, settings.currency)} at least for ${tier.name}`,
          );
        lines.push({ tier, quantity: line.quantity, amount });
      }
      // Tickets that need the host's yes go on their own (part B2b): a yes
      // or a no is for the whole checkout.
      const asking = lines.filter((line) => line.tier.approval).length;
      if (asking && asking !== lines.length)
        throw fail(
          400,
          "Tickets that need the host's yes are bought on their own. Buy the others separately.",
        );
      const approval = asking > 0;
      const count = lines.reduce((sum, line) => sum + line.quantity, 0);
      if (count > ticketLimits.perOrder)
        throw fail(
          400,
          `One order buys ${ticketLimits.perOrder} tickets at most`,
        );
      if (eventLeft !== null && count > eventLeft)
        throw fail(
          409,
          eventLeft === 0
            ? "This event is sold out"
            : `Only ${eventLeft} ${eventLeft === 1 ? "place is" : "places are"} left`,
        );
      const options = await settingsOf(tx, event.id);
      // The code typed, as a discount. One for this event that stopped
      // working since the page was read is refused, so nobody pays more
      // than they were shown; an access code (or a shop code) is no
      // discount here.
      const found = typed
        ? await discountFor(tx, event, typed, settings)
        : null;
      if (found?.ours && found.issue)
        throw fail(409, `${found.issue}. Take it out to buy without it.`);
      const pricing = priceTickets({
        lines: lines.map((line) => ({
          tierId: line.tier.id,
          amount: line.amount,
          quantity: line.quantity,
        })),
        fee: options.bookingFee,
        group: options.groupDiscount,
        code: found?.discount ?? null,
      });
      const usedCode =
        pricing.applied === "code" ? (found?.discount?.code ?? null) : null;
      const total = pricing.total;
      // What Stripe charges: each line with its fee, less one discount.
      const charges = ticketCharges(lines, pricing, options.bookingFee);
      if (total > 0 && !checkoutOn())
        throw fail(
          503,
          "Paid tickets can't be bought here yet. Try again later.",
        );
      const orderAnswers = ticketAnswers(
        options.questions,
        input.answers,
        "order",
      );
      if (orderAnswers.issue) throw fail(400, orderAnswers.issue);
      // Who each ticket is for, in the lines' order: the buyer by default.
      // One left unnamed past the first is named later from its email, so
      // its own questions wait for its holder.
      const who = Array.from({ length: count }, (_, index) => {
        const given = input.attendees[index];
        const own = ticketAnswers(
          options.questions,
          given?.answers ?? {},
          "ticket",
          { requireAnswers: index === 0 || !!given?.name },
        );
        if (own.issue)
          throw fail(
            400,
            count > 1 ? `Ticket ${index + 1}: ${own.issue}` : own.issue,
          );
        return {
          name: given?.name || input.buyer.name,
          email: given?.email || input.buyer.email,
          answers: { ...orderAnswers.answers, ...own.answers },
        };
      });
      const made: TicketRow[] = [];
      const valid = total === 0;
      const orderId = valid ? null : crypto.randomUUID();
      // Its checkout's tickets share the request the host says yes to.
      const requestId = approval ? (orderId ?? crypto.randomUUID()) : null;
      const approvalUntil =
        approval && valid ? new Date(at.getTime() + approvalFor) : null;
      let number = 0;
      const reservedUntil = new Date(Date.now() + holdFor);
      const items: { id: string; line: (typeof lines)[number] }[] = [];
      if (orderId) {
        const [order] = await tx
          .insert(orders)
          .values({
            id: orderId,
            cartId: null,
            userId: viewer?.id ?? null,
            currency: settings.currency,
            // Stripe's subtotal: each line's price and its booking fee.
            subtotal: charges.subtotal,
            discount: charges.discount,
            total,
            // Kept by the webhook: Stripe knows only the order's coupon.
            promotionCodes: usedCode ? [usedCode] : [],
            email: input.buyer.email,
            name: input.buyer.name,
            reservedUntil,
            visitorId: visitor?.visitorId ?? null,
            attribution: visitor?.attribution ?? null,
            referral: visitor?.referral ?? null,
          })
          .returning({ number: orders.number });
        number = order?.number ?? 0;
        for (const [position, line] of lines.entries()) {
          const id = crypto.randomUUID();
          items.push({ id, line });
          await tx.insert(orderItems).values({
            id,
            orderId,
            position,
            productId: product.id,
            variantId: line.tier.id,
            title: event.title,
            variantTitle: line.tier.name,
            image: coverOf(event)?.src || null,
            kind: "ticket",
            unitPrice: charges.lines[position]?.unitAmount ?? line.amount,
            quantity: line.quantity,
          });
        }
      }
      let unit = 0;
      for (const [index, line] of lines.entries()) {
        for (let n = 0; n < line.quantity; n++) {
          const person = who[unit];
          const priced = pricing.units[unit];
          unit += 1;
          if (!person || !priced) continue;
          const [row] = await tx
            .insert(tickets)
            .values({
              id: crypto.randomUUID(),
              eventId: event.id,
              tierId: line.tier.id,
              tierName: line.tier.name,
              orderId,
              orderItemId: items[index]?.id ?? null,
              buyerEmail: input.buyer.email,
              buyerUserId: viewer?.id ?? null,
              name: person.name,
              email: person.email.toLowerCase(),
              price: priced.amount - priced.off,
              fee: priced.fee,
              answers: person.answers,
              // Only the tickets the code took something off.
              discountCode: priced.off > 0 ? usedCode : null,
              status: valid ? (approval ? "pending" : "valid") : "held",
              // When it became valid, for automations (part C2).
              issuedAt: valid && !approval ? at : null,
              requestId,
              approvalUntil,
              visit: visitor?.attribution.visit ?? null,
              visitorId: visitor?.visitorId ?? null,
              code: newCode(),
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (row) made.push(row);
        }
      }
      // The offer's place is bought (free), or being paid for.
      if (waiter)
        await tx
          .update(waitlist)
          .set(
            orderId
              ? { orderId, updatedAt: at }
              : { status: "bought", updatedAt: at },
          )
          .where(eq(waitlist.id, waiter.id));
      return {
        event,
        made,
        orderId,
        number,
        total,
        lines,
        reservedUntil,
        pricing,
        charges,
        usedCode,
        approval,
        approvalUntil,
      };
    });
    if (!placed.orderId && placed.approvalUntil) {
      await mailRequested(placed.event, placed.made, {
        name: input.buyer.name,
        total: 0,
      }).catch(() => undefined);
      return {
        kind: "requested",
        count: placed.made.length,
        until: placed.approvalUntil.toISOString(),
      };
    }
    if (!placed.orderId) {
      await mailTickets({ ids: placed.made.map((row) => row.id) }).catch(
        () => undefined,
      );
      return {
        kind: "free",
        tickets: placed.made.map((row) => ({
          name: row.name,
          tier: row.tierName,
          href: ticketHref(secret, row.id, row.version),
        })),
      };
    }
    const stripe = gateway();
    if (!stripe || !deps.publishableKey) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(
        503,
        "Paid tickets can't be bought here yet. Try again later.",
      );
    }
    let session: { id: string; clientSecret: string };
    try {
      // The discount, a coupon made for this order alone: a code for some
      // tiers, or the group discount, comes off exactly what was shown.
      const coupon =
        placed.charges.discount > 0
          ? (
              await stripe.createDiscount({
                discountId: `ticket-order-${placed.orderId}`,
                code: placed.usedCode ?? "Group discount",
                percentOff: null,
                amountOff: placed.charges.discount,
                currency: settings.currency,
                maxRedemptions: 1,
              })
            ).couponId
          : null;
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: settings.currency,
        lines: placed.lines.map((line, index) => {
          const fee = placed.charges.lines[index]?.fee ?? 0;
          const when = eventWhenWords(placed.event);
          return {
            name: `${line.tier.name}: ${placed.event.title}`,
            description: fee
              ? `${when}. Includes a ${formatPrice(fee, settings.currency)} booking fee each.`
              : when,
            image: null,
            unitAmount: line.amount + fee,
            quantity: line.quantity,
          };
        }),
        email: placed.made[0]?.buyerEmail ?? null,
        returnUrl: `${origin}/checkout/complete?session={CHECKOUT_SESSION_ID}`,
        expiresAt: new Date(Date.now() + sessionFor),
        shipping: null,
        automaticTax: settings.taxMode === "stripe",
        pricesIncludeTax: settings.pricesIncludeTax,
        coupon,
        phone: false,
        taxIds: settings.collectTaxIds,
        // Needs the host's yes: the card is only authorised for now.
        captureLater: placed.approval,
        branding: {
          ...storeCheckoutBranding,
          displayName: (await deps.siteName?.()) || "Checkout",
        },
      });
    } catch (error) {
      // Nothing to pay: the places go back.
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Opening a ticket checkout failed",
      );
      throw fail(503, "Stripe didn't answer. Try again in a moment.");
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      kind: "pay",
      orderId: placed.orderId,
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey,
      reservedUntil: placed.reservedUntil.toISOString(),
      total: placed.total,
      currency: settings.currency,
      approval: placed.approval,
    };
  }

  /**
   * A waitlist offer's checkout: open, not already being paid for, and for
   * its one ticket. Its event's row is held.
   */
  async function checkOffer(
    tx: Executor,
    waiter: WaiterRow,
    lines: { tierId: string; quantity: number }[],
    at: Date,
  ) {
    if (!offerOpen(waiter, at))
      throw fail(
        409,
        waiter.status === "waiting"
          ? "No place has freed up for you yet: we'll email you when one does"
          : "This place isn't kept for you any more",
      );
    if (waiter.orderId) {
      const [paying] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.id, waiter.orderId), holding));
      if (paying)
        throw fail(
          409,
          "You're already paying for this place: finish that checkout, or try again once it closes",
        );
    }
    const [line] = lines;
    if (
      lines.length !== 1 ||
      line?.tierId !== waiter.tierId ||
      line.quantity !== 1
    )
      throw fail(
        400,
        "The place kept for you is one ticket: buy just that one",
      );
  }

  /* The webhook's side ---------------------------------------------------- */

  /**
   * A paid ticket order, inside Stripe's webhook transaction: its tickets
   * are counted again with the event's row held. They fit: valid, and
   * emailed once it commits. They don't (a lapsed hold that was taken):
   * void, the lines taken back, and Stripe asked to refund the order.
   */
  const orderSide: TicketOrders = {
    async issue(tx, order, context) {
      const own = await tx
        .select()
        .from(tickets)
        .where(eq(tickets.orderId, order.id));
      if (!own.length) return;
      const at = new Date();
      if (order.status === "refunded") {
        await tx
          .update(tickets)
          .set({
            status: "void",
            voidReason: "refunded",
            voidedAt: at,
            updatedAt: at,
          })
          .where(
            and(eq(tickets.orderId, order.id), ne(tickets.status, "void")),
          );
        return;
      }
      const waiting = own.filter(
        (row) =>
          row.status === "held" ||
          // Charged once the host said yes (part B2b).
          row.status === "pending" ||
          (row.status === "void" && row.voidReason === "expired"),
      );
      if (!waiting.length) {
        // Charged after its request ended (part B2b): a capture that went
        // through as the event was cancelled, or one that seemed to fail
        // and then lapsed. Nothing to issue, so it all goes back.
        if (
          own.some(
            (row) =>
              row.status === "void" && requestEnds.has(row.voidReason ?? ""),
          )
        )
          await giveBack(
            tx,
            order,
            context,
            "its request had ended before the payment went through",
            at,
          );
        return;
      }
      // A waitlist offer this order bought (part B2b) is done.
      await tx
        .update(waitlist)
        .set({ status: "bought", updatedAt: at })
        .where(eq(waitlist.orderId, order.id));
      const eventId = waiting[0]?.eventId ?? "";
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) return;
      // Paid after its event was cancelled (a checkout still open then):
      // nothing to go to, so it all goes back.
      if (event.cancelledAt) {
        await tx
          .update(tickets)
          .set({
            status: "void",
            voidReason: "event_cancelled",
            voidedAt: at,
            approvalUntil: null,
            updatedAt: at,
          })
          .where(
            inArray(
              tickets.id,
              waiting.map((row) => row.id),
            ),
          );
        await giveBack(
          tx,
          order,
          context,
          `${event.title} was cancelled before the payment went through`,
          at,
        );
        return;
      }
      const fits = await placesFit(tx, event, waiting, order.id);
      const ids = waiting.map((row) => row.id);
      if (fits) {
        await tx
          .update(tickets)
          .set({
            status: "valid",
            voidReason: null,
            voidedAt: null,
            approvalUntil: null,
            issuedAt: sql`coalesce(${tickets.issuedAt}, ${at.toISOString()}::timestamptz)`,
            updatedAt: at,
          })
          .where(inArray(tickets.id, ids));
        await noteOverLimit(tx, order, at);
        context.afterCommit(
          () => void mailTickets({ ids }).catch(() => undefined),
        );
        return;
      }
      await tx
        .update(tickets)
        .set({
          status: "void",
          voidReason: "sold_out",
          voidedAt: at,
          updatedAt: at,
        })
        .where(inArray(tickets.id, ids));
      const lines = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(
          and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ticket")),
        );
      await revokeGrants(tx, {
        orderId: order.id,
        ids: lines.map((line) => line.id),
        why: `${event.title} sold out before the payment went through`,
        at,
      });
      context.afterCommit(() => void refundSoldOut(order.id, event));
    },
    async authorised(tx, order, context) {
      // Its tickets checkout asked the host's yes for, still held: by the
      // request it gave them, whatever the tier says now.
      const own = await tx
        .select({ ticket: tickets })
        .from(tickets)
        .where(
          and(
            eq(tickets.orderId, order.id),
            eq(tickets.status, "held"),
            isNotNull(tickets.requestId),
          ),
        );
      if (!own.length) return;
      const at = new Date();
      const eventId = own[0]?.ticket.eventId ?? "";
      // Held, so a cancel can't land between this read and the request
      // being made: either it's seen here, or it waits and finds the
      // request to end.
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      // Its event was cancelled while they paid: released, not asked.
      if (event?.cancelledAt) {
        await voidRequest(
          tx,
          own.map((row) => row.ticket.id),
          order,
          "event_cancelled",
          at,
        );
        context.afterCommit(
          () => void releaseHold(order, releaseKeys.event_cancelled),
        );
        return;
      }
      const until = new Date(at.getTime() + approvalFor);
      await tx
        .update(tickets)
        .set({
          status: "pending",
          requestId: order.id,
          approvalUntil: until,
          updatedAt: at,
        })
        .where(
          inArray(
            tickets.id,
            own.map((row) => row.ticket.id),
          ),
        );
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: `The card is authorised, not charged: these tickets need your yes in Admin → Events by ${until.toUTCString()}, or the hold is released`,
        at,
      });
      context.afterCommit(() => {
        if (event)
          void mailRequested(
            event,
            own.map((row) => ({ ...row.ticket, approvalUntil: until })),
            { name: order.name, total: order.total, currency: order.currency },
          ).catch(() => undefined);
      });
    },
  };

  /* The host's yes (part B2b) --------------------------------------------- */

  /**
   * The host answers a request: yes makes free tickets valid (and emails
   * them) or asks Stripe to take an authorised payment (its webhook then
   * pays the order, which makes them valid); no voids them and releases
   * the card's hold. The order's row (if any) is held before its tickets,
   * as Stripe's webhook holds them.
   */
  async function decide(
    eventId: string,
    requestId: string,
    approve: boolean,
  ): Promise<TicketDecision> {
    const at = now();
    const waiting = [
      eq(tickets.eventId, eventId),
      isNotNull(tickets.approvalUntil),
    ];
    const gone = "That request isn't waiting for an answer any more";
    if (!approve) {
      const [event] = await db
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (!(await endRequest(event, requestId, "declined", waiting)))
        throw fail(404, gone);
      await offerPlaces(eventId).catch(() => undefined);
      return { result: "declined", capturing: false };
    }
    const done = await db.transaction(async (tx) => {
      const { order, list } = await lockRequest(tx, requestId, waiting);
      if (!list.length) throw fail(404, gone);
      // The event's row after the request's, as Stripe's webhook holds them.
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) throw fail(404, "That event isn't here any more");
      if (event.cancelledAt)
        throw fail(
          409,
          "This event has been cancelled, so its requests can't be approved",
        );
      const ids = list.map((row) => row.id);
      if (!order) {
        await tx
          .update(tickets)
          .set({
            status: "valid",
            approvalUntil: null,
            issuedAt: sql`coalesce(${tickets.issuedAt}, ${at.toISOString()}::timestamptz)`,
            updatedAt: at,
          })
          .where(inArray(tickets.id, ids));
        return { list, order };
      }
      if (["failed", "expired", "cancelled"].includes(order.status))
        throw fail(
          409,
          "The card's hold has been released, so this payment can't be taken any more",
        );
      if (!order.stripePaymentIntentId || order.status !== "processing")
        throw fail(
          409,
          "Stripe hasn't confirmed this card yet. Try again in a minute.",
        );
      // Not charged only to be refunded as sold out: fewer places now than
      // when it came in refuse it here.
      if (!(await placesFit(tx, event, list, order.id)))
        throw fail(
          409,
          "There aren't enough places left for this request now. Add places, or decline it.",
        );
      // Being charged: shown as such until Stripe's webhook pays the order.
      await tx
        .update(tickets)
        .set({ approvalUntil: null, approvedAt: at, updatedAt: at })
        .where(inArray(tickets.id, ids));
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: "Approved: asked Stripe to take the payment",
        at,
      });
      return { list, order };
    });
    if (!done.order) {
      await mailTickets({ ids: done.list.map((row) => row.id) }).catch(
        () => undefined,
      );
      return { result: "approved", capturing: false };
    }
    const stripe = gateway();
    const paymentIntentId = done.order.stripePaymentIntentId ?? "";
    try {
      if (!stripe?.capturePayment) throw new Error("Stripe isn't set up");
      // A key per yes: Stripe replays a failed call's answer for its key
      // for a day, so a second try needs its own.
      await stripe.capturePayment({
        paymentIntentId,
        idempotencyKey: `ticket-approve-${done.order.id}-${at.getTime()}`,
      });
    } catch (error) {
      // Back on the list, to try again or decline.
      await db
        .update(tickets)
        .set({
          approvalUntil: new Date(
            done.list[0]?.approvalUntil?.getTime() ?? at.getTime() + hour,
          ),
          approvedAt: null,
        })
        .where(
          and(
            inArray(
              tickets.id,
              done.list.map((row) => row.id),
            ),
            eq(tickets.status, "pending"),
          ),
        );
      logger?.warn(
        {
          orderId: done.order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Taking an approved ticket's payment failed",
      );
      await recordOrderEvent(db, {
        orderId: done.order.id,
        kind: "note",
        message:
          "Stripe didn't take the approved payment: the card's hold may have been released",
        at: new Date(),
      }).catch(() => undefined);
      throw fail(
        503,
        "Stripe didn't take the payment. The card's hold may have been released: check the order in Admin → Store → Orders.",
      );
    }
    return { result: "approved", capturing: true };
  }

  /**
   * A request's tickets still waiting (and `where`), held: its order's row
   * first, as Stripe's webhook holds them, then the tickets.
   */
  async function lockRequest(tx: Executor, requestId: string, where: SQL[]) {
    const [first] = await tx
      .select({ orderId: tickets.orderId })
      .from(tickets)
      .where(eq(tickets.requestId, requestId))
      .limit(1);
    const order = first?.orderId
      ? await tx
          .select()
          .from(orders)
          .where(eq(orders.id, first.orderId))
          .for("update")
          .then(([row]) => row ?? null)
      : null;
    const list = await tx
      .select()
      .from(tickets)
      .where(
        and(
          eq(tickets.requestId, requestId),
          eq(tickets.status, "pending"),
          ...where,
        ),
      )
      .for("update");
    return { order, list };
  }

  /** The key a request's card hold is released with, by why it ended. */
  const releaseKeys = {
    declined: "ticket-decline",
    unanswered: "ticket-unanswered",
    event_cancelled: "ticket-event-cancelled",
  } as const;

  /**
   * Ends a request without a yes: its tickets voided, the card's hold
   * released and the buyer told. False when none was still waiting.
   */
  async function endRequest(
    event: EventRow | undefined,
    requestId: string,
    reason: RequestEnd,
    where: SQL[] = [],
  ) {
    const done = await db.transaction(async (tx) => {
      const locked = await lockRequest(tx, requestId, where);
      if (locked.list.length)
        await voidRequest(
          tx,
          locked.list.map((row) => row.id),
          locked.order,
          reason,
          now(),
        );
      return locked;
    });
    if (!done.list.length) return false;
    if (done.order) await releaseHold(done.order, releaseKeys[reason]);
    if (event)
      await mailDeclined(event, done.list, reason, done.order?.name).catch(
        () => undefined,
      );
    return true;
  }

  /** Voids a request's tickets: declined, unanswered, or its event cancelled. */
  async function voidRequest(
    tx: Executor,
    ids: string[],
    order: OrderRow | null,
    reason: RequestEnd,
    at: Date,
  ) {
    await tx
      .update(tickets)
      .set({
        status: "void",
        voidReason: reason,
        voidedAt: at,
        approvalUntil: null,
        updatedAt: at,
      })
      .where(inArray(tickets.id, ids));
    if (order)
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message:
          reason === "declined"
            ? "Declined: asked Stripe to release the card's hold"
            : reason === "unanswered"
              ? `Not answered in ${ticketLimits.approvalDays} days: asked Stripe to release the card's hold`
              : "The event was cancelled: asked Stripe to release the card's hold",
        at,
      });
  }

  /** Releases an authorised payment; Stripe's webhook closes the order. */
  async function releaseHold(order: OrderRow, key: string) {
    const stripe = gateway();
    if (!order.stripePaymentIntentId) return;
    try {
      if (!stripe?.cancelPayment) throw new Error("Stripe isn't set up");
      await stripe.cancelPayment({
        paymentIntentId: order.stripePaymentIntentId,
        idempotencyKey: `${key}-${order.id}`,
      });
    } catch (error) {
      logger?.warn(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Releasing a ticket's card hold failed; Stripe releases it after 7 days",
      );
      await recordOrderEvent(db, {
        orderId: order.id,
        kind: "note",
        message:
          "Releasing the card's hold failed: Stripe releases it by itself after 7 days, or cancel the payment in Stripe",
        at: new Date(),
      }).catch(() => undefined);
    }
  }

  /** Requests the host didn't answer in time: released, and the buyer told. */
  async function lapseRequests() {
    const due = await db
      .selectDistinct({
        requestId: tickets.requestId,
        eventId: tickets.eventId,
      })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          eq(tickets.status, "pending"),
          or(
            lte(tickets.approvalUntil, now()),
            // One its event's cancel missed ends now, as a cancel ends it.
            and(
              isNotNull(tickets.approvalUntil),
              isNotNull(events.cancelledAt),
            ),
          ),
        ),
      )
      .limit(50);
    for (const { requestId, eventId } of due) {
      if (!requestId) continue;
      const [event] = await db
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (event?.cancelledAt)
        await endRequest(event, requestId, "event_cancelled", [
          isNotNull(tickets.approvalUntil),
        ]);
      else
        await endRequest(event, requestId, "unanswered", [
          lte(tickets.approvalUntil, now()),
        ]);
    }
  }

  /**
   * Approved requests Stripe hasn't confirmed the payment of in half an
   * hour, logged once each while the server runs: the host sees them in
   * Admin → Events too. Stripe's webhook is the only writer of an order's
   * payment, so they're left for it.
   */
  const warnedCharges = new Set<string>();
  async function warnUnconfirmedCharges() {
    const late = await db
      .selectDistinct({ orderId: tickets.orderId, eventId: tickets.eventId })
      .from(tickets)
      .where(
        and(
          eq(tickets.status, "pending"),
          isNull(tickets.approvalUntil),
          lte(tickets.approvedAt, new Date(now().getTime() - chargeLate)),
          isNotNull(tickets.orderId),
        ),
      )
      .limit(50);
    for (const { orderId, eventId } of late) {
      if (!orderId || warnedCharges.has(orderId)) continue;
      warnedCharges.add(orderId);
      logger?.warn(
        { orderId, eventId },
        "Stripe hasn't confirmed an approved ticket payment after 30 minutes: check the payment in Stripe, and that the webhook endpoint sends payment_intent.succeeded and payment_intent.canceled",
      );
    }
  }

  /**
   * A code paid for past its limit (a buyer whose hold lapsed paid after
   * another took the last use): the sale stands, and the order says so.
   */
  async function noteOverLimit(
    tx: BillingTransaction,
    order: typeof orders.$inferSelect,
    at: Date,
  ) {
    for (const code of order.promotionCodes) {
      const [row] = await tx
        .select()
        .from(discounts)
        .where(eq(discounts.code, code));
      if (!row?.eventId || row.maxRedemptions === null) continue;
      const used = await ticketCodeUses(tx, code);
      if (used <= row.maxRedemptions) continue;
      await recordOrderEvent(tx, {
        orderId: order.id,
        kind: "note",
        message: `${code} has been used ${used} times, past its limit of ${row.maxRedemptions}: this order was paid after its checkout's hold lapsed, so the sale stands`,
        at,
      });
    }
  }

  /**
   * A paid ticket order nothing was issued for: its lines' grants taken
   * back, and once it commits, Stripe asked to refund what's left.
   */
  async function giveBack(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
    why: string,
    at: Date,
  ) {
    const lines = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(
        and(eq(orderItems.orderId, order.id), eq(orderItems.kind, "ticket")),
      );
    await revokeGrants(tx, {
      orderId: order.id,
      ids: lines.map((line) => line.id),
      why,
      at,
    });
    context.afterCommit(() => void refundUnissued(order.id, why));
  }

  async function refundUnissued(orderId: string, why: string) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return;
    const pending = await refundPending(db, order);
    const owed = order.total - order.amountRefunded - pending;
    if (owed <= 0) return;
    const money = formatPrice(owed, order.currency);
    await askRefund(order, owed, pending, {
      key: `ticket-unissued-${order.id}`,
      why: `no tickets were issued: ${why}`,
      owed: `No tickets were issued (${why}) and this order is owed ${money}`,
      failed: `No tickets were issued (${why}) and refunding this order's ${money} failed`,
      log: "Refunding a ticket order nothing was issued for failed; refund it from Admin → Store → Orders",
    });
  }

  /** Refunds an order whose event filled first, and tells its buyer. */
  async function refundSoldOut(orderId: string, event: EventRow) {
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId));
    if (!order) return;
    const stripe = gateway();
    const amount = order.total - order.amountRefunded;
    if (stripe && order.stripePaymentIntentId && amount > 0) {
      try {
        const made = await stripe.refund({
          paymentIntentId: order.stripePaymentIntentId,
          amount,
          orderId,
          reason: "requested_by_customer",
          idempotencyKey: `ticket-sold-out-${orderId}`,
        });
        await db
          .insert(schema.storeOrderEvents)
          .values({
            id: crypto.randomUUID(),
            orderId,
            kind: "refund_requested",
            message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ${event.title} sold out before the payment went through`,
            stripeRefundId: made.id,
            amount: made.amount,
            refundedAfter: order.amountRefunded + made.amount,
          })
          .onConflictDoNothing()
          .catch(() => undefined);
      } catch (error) {
        logger?.warn(
          { orderId, errorName: error instanceof Error ? error.name : "Error" },
          "Refunding a ticket order whose event sold out failed; refund it from Admin → Store → Orders",
        );
        await recordOrderEvent(db, {
          orderId,
          kind: "note",
          message: `${event.title} sold out before the payment went through, and the refund failed: refund it here`,
          at: new Date(),
        }).catch(() => undefined);
        return;
      }
    }
    if (!deps.sendEmail || !deps.emailReady || !order.email) return;
    try {
      await deps.sendEmail(
        {
          kind: "ticket",
          email: order.email,
          name: order.name?.split(" ")[0] || "there",
          subject: `${event.title} sold out: your payment is coming back`,
          body: `${event.title} sold out while you were paying, so we couldn't issue your tickets. We've refunded your ${formatPrice(amount, order.currency)} in full: it shows on your statement in 5 to 10 days. Sorry about that.`,
          title: "See the event",
          url: `${origin}${eventPath(event.slug ?? "")}`,
        },
        {
          idempotencyKey: `ticket-sold-out-${orderId}`,
          fields: fieldsOf(event),
        },
      );
    } catch {
      logger?.warn({ orderId }, "The sold-out ticket email failed");
    }
  }

  /* Emails ---------------------------------------------------------------- */

  function whereWords(event: EventRow) {
    const place = event.place as EventPlace;
    const venue = placeHasVenue(place)
      ? [event.venueName, event.address].filter(Boolean).join(", ")
      : "";
    if (place === "hybrid") return `${venue || "In person"}, or online`;
    return venue || "Online";
  }

  /** When and where, as the top of a ticket email. */
  const eventTable = (event: EventRow): EmailBlock => ({
    type: "table",
    rows: [
      ["When", eventWhenWords(event)],
      ["Where", whereWords(event)],
    ],
    strong: 0,
  });

  /** Each ticket in an email: its tier and name, QR code and code. */
  function ticketLines(list: TicketRow[]): EmailBlock[] {
    return list.flatMap((ticket): EmailBlock[] => {
      const token = ticketToken(secret, ticket.id, ticket.version);
      return [
        { type: "heading", text: `${ticket.tierName} · ${ticket.name}` },
        {
          type: "image",
          src: `${origin}/api/tickets/${encodeURIComponent(token)}/qr.gif`,
          alt: `Ticket ${ticket.code}`,
          width: 180,
        },
        { type: "paragraph", text: `Ticket ${ticket.code}`, quiet: true },
        ...(list.length > 1
          ? [
              {
                type: "link" as const,
                href: `${origin}${ticketPath(token)}`,
                label: "Open this ticket",
              },
            ]
          : []),
      ];
    });
  }

  function calendarLinks(event: EventRow): EmailBlock[] {
    const slug = event.slug ?? "";
    const url = `${origin}${eventPath(slug)}`;
    const calendar = eventCalendar(origin, {
      id: event.id,
      title: event.title,
      description: event.summary || event.description,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      location: locationOf(event, url),
      slug,
    });
    return [
      {
        type: "link",
        href: `${origin}${calendar.ics}`,
        label: "Add to your calendar",
      },
      { type: "link", href: calendar.google, label: "Add to Google Calendar" },
    ];
  }

  /** Several tickets in the buyer's own name: some are to be named later. */
  const namedLater = (list: TicketRow[]) =>
    list.length > 1 &&
    list.filter((row) => row.email === row.buyerEmail).length > 1;

  /**
   * Emails tickets not yet sent (or only these), one email per attendee
   * with all their tickets for the event. Each is claimed first, so two
   * servers never send one; a failure puts them back for the next tick.
   */
  async function mailTickets({
    ids,
    passedOnBy,
  }: {
    ids?: string[];
    passedOnBy?: string;
  } = {}) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          isNull(tickets.emailedAt),
          eq(tickets.status, "valid"),
          // Fresh: made valid, or passed on, lately.
          gt(tickets.updatedAt, new Date(at.getTime() - mailFresh)),
          ids ? inArray(tickets.id, ids) : undefined,
        ),
      )
      .orderBy(asc(tickets.createdAt), asc(tickets.code))
      .limit(mailBatch);
    const groups = new Map<string, { event: EventRow; list: TicketRow[] }>();
    for (const { ticket, event } of due) {
      const key = `${event.id}:${ticket.email.toLowerCase()}`;
      const group = groups.get(key) ?? { event, list: [] };
      group.list.push(ticket);
      groups.set(key, group);
    }
    let sent = 0;
    let failed = 0;
    for (const { event, list } of groups.values()) {
      const claimed = await db
        .update(tickets)
        .set({ emailedAt: now() })
        .where(
          and(
            inArray(
              tickets.id,
              list.map((row) => row.id),
            ),
            isNull(tickets.emailedAt),
          ),
        )
        .returning({ id: tickets.id });
      const mine = list.filter((row) =>
        claimed.some((one) => one.id === row.id),
      );
      if (!mine.length || event.cancelledAt) continue;
      const first = mine[0] as TicketRow;
      const blocks: EmailBlock[] = [
        eventTable(event),
        ...ticketLines(mine),
        ...calendarLinks(event),
      ];
      const many = mine.length > 1;
      try {
        await deps.sendEmail(
          {
            kind: "ticket",
            email: first.email,
            name: first.name.split(" ")[0] || "there",
            subject: passedOnBy
              ? `${passedOnBy} passed you a ticket for ${event.title}`
              : many
                ? `Your ${mine.length} tickets for ${event.title}`
                : `Your ticket for ${event.title}`,
            body: `${passedOnBy ? `${passedOnBy} passed you ${many ? `${mine.length} tickets` : "their ticket"}` : many ? `Here are your ${mine.length} tickets` : "Here's your ticket"} for ${event.title}. Show ${many ? "each" : "its"} QR code at the door, on your phone or printed.${placeIsOnline(event.place as EventPlace) ? " The online link is on your ticket's page from 15 minutes before it starts." : ""}${namedLater(mine) ? " Passing one on? Open it to put the attendee's name on it, or send it to them from its page." : ""}`,
            title: many ? "Open your first ticket" : "Open your ticket",
            blocks,
            url: `${origin}${ticketHref(secret, first.id, first.version)}`,
          },
          {
            idempotencyKey: `event-tickets-${mine
              .map((row) => (row.version ? `${row.id}~${row.version}` : row.id))
              .join(".")}`.slice(0, 255),
            fields: fieldsOf(event),
          },
        );
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A ticket email failed; the next run retries",
        );
        await db
          .update(tickets)
          .set({ emailedAt: null })
          .where(
            inArray(
              tickets.id,
              mine.map((row) => row.id),
            ),
          );
      }
    }
    return { sent, failed };
  }

  /**
   * The notices to ticket holders that are due (part C2): a reminder a day
   * and an hour before, a new time, and the email after the event. One
   * email per address with its tickets; claimed first, so two servers
   * never send one, and put back when it fails. A reminder or new time
   * is old news once the event has started, and nothing goes once every
   * ticket the address held is gone (refunded or passed on).
   */
  async function mailHolderNotices() {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const at = now();
    const due = await db
      .select({ notice: holderNotices, event: events })
      .from(holderNotices)
      .innerJoin(events, eq(events.id, holderNotices.eventId))
      .where(
        and(
          isNull(holderNotices.emailedAt),
          gt(holderNotices.createdAt, new Date(at.getTime() - mailFresh)),
        ),
      )
      .orderBy(asc(holderNotices.createdAt))
      .limit(mailBatch);
    let sent = 0;
    let failed = 0;
    for (const { notice, event } of due) {
      const [claimed] = await db
        .update(holderNotices)
        .set({ emailedAt: now() })
        .where(
          and(eq(holderNotices.id, notice.id), isNull(holderNotices.emailedAt)),
        )
        .returning({ id: holderNotices.id });
      if (!claimed) continue;
      const started = event.startsAt.getTime() <= at.getTime();
      if (
        !event.publishedAt ||
        event.cancelledAt ||
        (notice.kind !== "thanks" && started)
      )
        continue;
      const held = await db
        .select()
        .from(tickets)
        .where(
          and(
            eq(tickets.eventId, event.id),
            eq(tickets.status, "valid"),
            sql`lower(${tickets.email}) = ${notice.email}`,
          ),
        )
        .orderBy(asc(tickets.createdAt), asc(tickets.code));
      const first = held[0];
      if (!first) continue;
      try {
        if (notice.kind === "thanks") {
          if (!deps.followUp) continue;
          await deps.sendEmail(
            await deps.followUp.email(
              event,
              { email: first.email, name: first.name },
              held.some((ticket) => !!ticket.checkedInAt),
            ),
            {
              idempotencyKey: `event-holder-notice-${notice.id}`,
              fields: fieldsOf(event),
            },
          );
        } else {
          const title = event.title;
          const when = eventWhenWords(event);
          const many = held.length > 1;
          const place = event.place as EventPlace;
          const door = placeHasVenue(place)
            ? ` Show ${many ? "each ticket's" : "your ticket's"} QR code at the door.`
            : "";
          const online = placeIsOnline(place)
            ? " The online link is on your ticket's page from 15 minutes before it starts."
            : "";
          const words =
            notice.kind === "day"
              ? {
                  subject: `Reminder: ${title}, ${when}`,
                  body: `${title} starts within a day.${door}${online}`,
                }
              : notice.kind === "hour"
                ? {
                    subject: `Starting soon: ${title}`,
                    body: `${title} starts within the hour.${door}${online}`,
                  }
                : {
                    subject: `New time for ${title}`,
                    body: `${title} has a new time: ${when}. ${many ? "Your tickets still work" : "Your ticket still works"}.${online}`,
                  };
          await deps.sendEmail(
            {
              kind: "ticket",
              email: first.email,
              name: first.name.split(" ")[0] || "there",
              ...words,
              title: many ? "Open your first ticket" : "Open your ticket",
              blocks: [
                eventTable(event),
                // At a venue, the codes to show; online, the page has the link.
                ...(placeHasVenue(place) ? ticketLines(held) : []),
                ...(notice.kind === "hour" ? [] : calendarLinks(event)),
              ],
              url: `${origin}${ticketHref(secret, first.id, first.version)}`,
            },
            {
              idempotencyKey: `event-holder-notice-${notice.id}`,
              fields: fieldsOf(event),
            },
          );
        }
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "An email to a ticket holder failed; the next run retries",
        );
        await db
          .update(holderNotices)
          .set({ emailedAt: null })
          .where(eq(holderNotices.id, notice.id));
      }
    }
    return { sent, failed };
  }

  /* The tick -------------------------------------------------------------- */

  /**
   * Ends the checkouts whose 15-minute hold lapsed, so they can't be paid
   * for places someone else may take (Stripe's session lasts 30 minutes at
   * least). Their held tickets stop counting at once; the webhook checks
   * again should one be paid before Stripe ends it.
   */
  async function expireHolds() {
    const stripe = gateway();
    const lapsed = await db
      .selectDistinct({ id: orders.id, session: orders.stripeSessionId })
      .from(orders)
      .innerJoin(tickets, eq(tickets.orderId, orders.id))
      .where(
        and(
          eq(orders.status, "pending"),
          lte(orders.reservedUntil, sql`now()`),
          isNotNull(orders.stripeSessionId),
          eq(tickets.status, "held"),
        ),
      )
      .limit(50);
    for (const order of lapsed) {
      if (!stripe || !order.session) break;
      try {
        if ((await stripe.expireSession(order.session)) === "complete")
          continue;
        // Asked once: the webhook closes the order.
        await db
          .update(orders)
          .set({ reservedUntil: null, updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending")));
      } catch {
        logger?.warn(
          { orderId: order.id },
          "Ending a lapsed ticket checkout failed",
        );
      }
    }
    // Held tickets of an order that's closed unpaid are void, and pending
    // ones whose card hold went (Stripe releases it after 7 days).
    const at = now();
    await db
      .update(tickets)
      .set({
        status: "void",
        voidReason: "expired",
        voidedAt: at,
        approvalUntil: null,
        updatedAt: at,
      })
      .where(
        and(
          inArray(tickets.status, ["held", "pending"]),
          isNotNull(tickets.orderId),
          inArray(
            tickets.orderId,
            db
              .select({ id: orders.id })
              .from(orders)
              .where(
                inArray(orders.status, ["expired", "failed", "cancelled"]),
              ),
          ),
        ),
      );
  }

  /* The waitlist (part B2b) ---------------------------------------------- */

  /**
   * Joins a sold-out event's waitlist: one place in line per address. The
   * event's row is held, as checkout holds it.
   */
  async function joinWaitlist(
    slug: string,
    raw: unknown,
  ): Promise<TicketWaitlist> {
    const input = ticketWaitlistInputSchema.parse(raw);
    // A form bots fill in: answered like any, and nothing kept.
    if (looksAutomated(input)) return { result: "already" };
    if (!deps.sendEmail || !deps.emailReady)
      throw fail(
        503,
        "The waitlist needs this site to send email, and it can't yet",
      );
    const at = now();
    const done = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(
          and(eq(events.slug, slug), inArray(events.audience, publicAudiences)),
        )
        .for("update");
      if (!event?.publishedAt) throw fail(404, goneMessage);
      const status = statusOf(event, at);
      if (status === "cancelled") throw fail(409, "This event is cancelled");
      if (status === "ended") throw fail(409, "This event is over");
      const product = await productOf(tx, event.id);
      if (product?.status !== "active")
        throw fail(409, "This event doesn't sell tickets");
      const rows = (await tiersOf(tx, event.id)).filter(
        ({ tier }) => !tier.accessCode,
      );
      const counts = await countsOf(tx, event.id);
      const eventLeft = await eventLeftOf(tx, event, counts.held);
      const soldOut =
        eventLeft === 0 ||
        (rows.length > 0 &&
          rows.every(
            ({ tier }) =>
              stateOf(
                tier,
                remainingOf(tier, counts.byTier.get(tier.id), eventLeft),
                event,
                at,
              ) === "sold_out",
          ));
      if (!soldOut)
        throw fail(409, "There are tickets left: choose one on the page");
      const [row] = await tx
        .insert(waitlist)
        .values({
          id: crypto.randomUUID(),
          eventId: event.id,
          name: input.name,
          email: input.email,
          status: "waiting",
          createdAt: at,
          updatedAt: at,
        })
        .onConflictDoNothing()
        .returning();
      return { event, row: row ?? null };
    });
    if (!done.row) return { result: "already" };
    await mailWaitlisted(done.event, done.row).catch(() => undefined);
    return { result: "joined" };
  }

  /** Leaves the line by its link; an offer it had goes to the next. */
  async function leaveWaitlist(token: string) {
    const id = waitlistIdOf(secret, token);
    if (!id) return null;
    const [row] = await db
      .update(waitlist)
      .set({ status: "left", updatedAt: now() })
      .where(
        and(
          eq(waitlist.id, id),
          inArray(waitlist.status, ["waiting", "offered"]),
        ),
      )
      .returning();
    if (row) await offerPlaces(row.eventId).catch(() => undefined);
    return { left: !!row };
  }

  /**
   * Offers an event's free places to its waitlist, first come first
   * served: each gets the first tier anyone can buy one ticket of (no
   * access code, not for members, no minimum above one) with a place
   * left, one place, kept 24 hours. Its row is
   * held, so a checkout can't take the place meanwhile.
   */
  async function offerPlaces(eventId: string) {
    const made = await db.transaction(async (tx) => {
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      const at = now();
      if (!event?.publishedAt) return [];
      const status = statusOf(event, at);
      if (status === "ended" || status === "cancelled") return [];
      const line = await tx
        .select()
        .from(waitlist)
        .where(
          and(eq(waitlist.eventId, eventId), eq(waitlist.status, "waiting")),
        )
        .orderBy(asc(waitlist.createdAt), asc(waitlist.id));
      if (!line.length) return [];
      if ((await productOf(tx, eventId))?.status !== "active") return [];
      const open = (await tiersOf(tx, eventId)).filter(
        ({ tier }) =>
          !tier.accessCode && !tier.members && tier.minPerOrder <= 1,
      );
      const counts = await countsOf(tx, eventId);
      let eventLeft = await eventLeftOf(tx, event, counts.held);
      const offered: WaiterRow[] = [];
      for (const person of line) {
        const pick = open.find(
          ({ tier }) =>
            stateOf(
              tier,
              remainingOf(tier, counts.byTier.get(tier.id), eventLeft),
              event,
              at,
            ) === "on_sale",
        );
        if (!pick) break;
        const [row] = await tx
          .update(waitlist)
          .set({
            status: "offered",
            tierId: pick.tier.id,
            offeredAt: at,
            offerUntil: new Date(at.getTime() + offerFor),
            orderId: null,
            emailedAt: null,
            updatedAt: at,
          })
          .where(
            and(eq(waitlist.id, person.id), eq(waitlist.status, "waiting")),
          )
          .returning();
        if (!row) continue;
        offered.push(row);
        const taken = counts.byTier.get(pick.tier.id) ?? noneTaken;
        counts.byTier.set(pick.tier.id, {
          ...taken,
          held: taken.held + 1,
          offered: taken.offered + 1,
        });
        if (eventLeft !== null) eventLeft -= 1;
      }
      return offered;
    });
    if (made.length)
      await mailOffers({ ids: made.map((row) => row.id) }).catch(
        () => undefined,
      );
    return made.length;
  }

  /**
   * The tick's waitlist work: offers whose 24 hours ran out (and no
   * checkout of theirs is still open) lapse, the lines of events that are
   * over or cancelled close, and free places go to whoever's waiting.
   */
  async function tendWaitlists() {
    const at = now();
    await db
      .update(waitlist)
      .set({ status: "lapsed", updatedAt: at })
      .where(
        and(
          eq(waitlist.status, "offered"),
          lte(waitlist.offerUntil, at),
          sql`not ${offerCheckout}`,
        ),
      );
    await db
      .update(waitlist)
      .set({ status: "closed", updatedAt: at })
      .where(
        and(
          inArray(waitlist.status, ["waiting", "offered"]),
          inArray(
            waitlist.eventId,
            db
              .select({ id: events.id })
              .from(events)
              .where(or(isNotNull(events.cancelledAt), lte(events.endsAt, at))),
          ),
        ),
      );
    const waiting = await db
      .selectDistinct({ eventId: waitlist.eventId })
      .from(waitlist)
      .where(eq(waitlist.status, "waiting"))
      .limit(50);
    for (const { eventId } of waiting) await offerPlaces(eventId);
  }

  /* A cancelled event (part B2b) ------------------------------------------ */

  /**
   * After an event (or some dates of a series) is cancelled: requests
   * waiting for a yes are released, the waitlist closes, every paid order
   * is refunded in full when the host asked, and each ticket holder is
   * told, once.
   */
  async function eventCancelled(
    eventIds: string[],
    { refund }: { refund: boolean },
  ) {
    // Only dates with tickets or a waitlist have anything to do.
    const [sold, lined] = await Promise.all([
      db
        .selectDistinct({ id: tickets.eventId })
        .from(tickets)
        .where(inArray(tickets.eventId, eventIds)),
      db
        .selectDistinct({ id: waitlist.eventId })
        .from(waitlist)
        .where(inArray(waitlist.eventId, eventIds)),
    ]);
    const due = new Set([...sold, ...lined].map((row) => row.id));
    for (const eventId of eventIds) {
      if (!due.has(eventId)) continue;
      await cancelDate(eventId, refund).catch((error: unknown) =>
        logger?.warn(
          {
            eventId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Handling a cancelled event's tickets failed; the tick tells its holders, and Refund everyone refunds them",
        ),
      );
    }
  }

  /** One cancelled date's tickets: see eventCancelled. */
  async function cancelDate(eventId: string, refund: boolean) {
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event?.cancelledAt) return;
    const requests = await db
      .selectDistinct({ requestId: tickets.requestId })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "pending")));
    for (const { requestId } of requests)
      if (requestId) await endRequest(event, requestId, "event_cancelled");
    await db
      .update(waitlist)
      .set({ status: "closed", updatedAt: new Date() })
      .where(
        and(
          eq(waitlist.eventId, eventId),
          inArray(waitlist.status, ["waiting", "offered"]),
        ),
      );
    // Who holds a ticket now: told after the refunds are asked for,
    // which void their tickets once Stripe confirms them.
    const holders = await db
      .select({ id: tickets.id })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "valid")));
    const asked = refund
      ? (await refundOrders(event)).asked
      : new Set<string>();
    await tellCancelled(event, {
      ids: holders.map((row) => row.id),
      asked,
    });
  }

  /**
   * Refund everyone: asks Stripe to refund every paid order of a
   * cancelled event in full, booking fees included (Stripe's
   * `charge.refunded` then voids their tickets, and the store emails each
   * buyer). The same order is never refunded twice: the key carries what
   * it had refunded before. One that can't be is noted on its order.
   */
  async function refundEveryone(eventId: string): Promise<TicketRefundAll> {
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw fail(404, "That event isn't here any more");
    if (!event.cancelledAt)
      throw fail(
        409,
        "Cancel the event first: refunding everyone is for a cancelled event",
      );
    const { asked: _, ...done } = await refundOrders(event);
    return done;
  }

  /** Refunds a cancelled event's paid orders what's left: see above. */
  async function refundOrders(event: EventRow) {
    const settings = await readStoreSettings(db);
    const asked = new Set<string>();
    let refunded = 0;
    let failed = 0;
    let amount = 0;
    for (const order of await refundableOrders(db, event.id)) {
      // What's left once refunds already on their way land.
      const pending = await refundPending(db, order);
      const owed = order.total - order.amountRefunded - pending;
      if (owed <= 0) continue;
      const money = formatPrice(owed, order.currency);
      const made = await askRefund(order, owed, pending, {
        key: `event-cancelled-${order.id}-${order.amountRefunded + pending}`,
        why: `${event.title} was cancelled`,
        owed: `${event.title} was cancelled and this order is owed ${money}`,
        failed: `${event.title} was cancelled and refunding this order's ${money} failed`,
        log: "Refunding a cancelled event's order failed; refund it from Admin → Store → Orders",
      });
      if (!made) {
        failed += 1;
        continue;
      }
      refunded += 1;
      amount += made;
      asked.add(order.id);
    }
    return {
      refunded,
      failed,
      amount,
      currency: settings.currency,
      asked,
    } satisfies TicketRefundAll & { asked: Set<string> };
  }

  /**
   * Asks Stripe to refund an order, keyed so it's asked once, and puts it
   * on the order's timeline: what Stripe was asked for, or 0 when it
   * couldn't be (the order then says to refund it by hand).
   */
  async function askRefund(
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

  /**
   * Tells a cancelled event's ticket holders, one email each, once (each
   * ticket's claimed first). `ids`: these tickets (whatever's happened to
   * them since); none: those of events cancelled a while ago that weren't
   * told (the tick, after a crash).
   */
  async function tellCancelled(
    event: EventRow,
    { ids, asked = new Set<string>() }: { ids: string[]; asked?: Set<string> },
  ) {
    if (!deps.sendEmail || !deps.emailReady || !ids.length) return;
    const claimed = await db
      .update(tickets)
      .set({ cancelToldAt: now() })
      .where(and(inArray(tickets.id, ids), isNull(tickets.cancelToldAt)))
      .returning();
    const byEmail = new Map<string, TicketRow[]>();
    for (const row of claimed) {
      const key = row.email.toLowerCase();
      byEmail.set(key, [...(byEmail.get(key) ?? []), row]);
    }
    for (const list of byEmail.values()) {
      const first = list[0] as TicketRow;
      const back = list.some((row) => row.orderId && asked.has(row.orderId));
      try {
        await ticketMail(
          event,
          first,
          {
            subject: `${event.title} is cancelled`,
            body: `${event.title} (${eventWhenWords(event)}) is cancelled, so ${list.length > 1 ? "your tickets aren't" : "your ticket isn't"} needed. Sorry for the change of plans.${back ? " Every ticket is being refunded in full to whoever paid for it: it shows on their statement in 5 to 10 days." : ""}`,
          },
          `ticket-event-cancelled-${list.map((row) => row.id).join(".")}`.slice(
            0,
            255,
          ),
        );
      } catch {
        logger?.warn(
          { eventId: event.id },
          "A cancelled event's ticket email failed; the tick retries",
        );
        await db
          .update(tickets)
          .set({ cancelToldAt: null })
          .where(
            inArray(
              tickets.id,
              list.map((row) => row.id),
            ),
          );
      }
    }
  }

  /** Holders of events cancelled a while ago who weren't told (a crash). */
  async function tellLateCancels() {
    const due = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(
        and(
          isNull(tickets.cancelToldAt),
          lte(events.cancelledAt, new Date(now().getTime() - cancelGrace)),
          // Not weeks late: an event cancelled long ago (before its holders
          // were told at all) isn't news to send now.
          gt(events.cancelledAt, new Date(now().getTime() - mailFresh)),
          gt(events.endsAt, now()),
          or(
            eq(tickets.status, "valid"),
            and(
              eq(tickets.status, "void"),
              eq(tickets.voidReason, "refunded"),
              sql`${tickets.voidedAt} >= ${events.cancelledAt}`,
            ),
          ),
        ),
      )
      .limit(mailBatch);
    const byEvent = new Map<string, { event: EventRow; ids: string[] }>();
    for (const { ticket, event } of due) {
      const group = byEvent.get(event.id) ?? { event, ids: [] };
      group.ids.push(ticket.id);
      byEvent.set(event.id, group);
    }
    for (const { event, ids } of byEvent.values())
      await tellCancelled(event, { ids });
  }

  /* The waitlist's and requests' emails (part B2b) ------------------------ */

  /** "Thu 14 Jan 2027, 18:30 GMT", in the event's zone. */
  const dayWords = (date: Date, { timeZone }: EventRow) =>
    `${eventDay(date, timeZone)}, ${eventClock(date, timeZone)} ${eventZoneName(date, timeZone)}`;

  /**
   * A ticket email about an event, to someone by their first name, with
   * a link to the event unless `words` give another.
   */
  async function ticketMail(
    event: EventRow,
    to: { email: string; name: string },
    words: {
      subject: string;
      body: string;
      title?: string;
      url?: string;
      /** The footer's why: tickets bought for them unless they asked or queued. */
      ticketReason?: TicketEmailReason;
    },
    idempotencyKey: string,
  ) {
    if (!deps.sendEmail || !deps.emailReady) return;
    await deps.sendEmail(
      {
        kind: "ticket",
        email: to.email,
        name: to.name.split(" ")[0] || "there",
        title: "See the event",
        url: `${origin}${eventPath(event.slug ?? "")}`,
        ...words,
      },
      { idempotencyKey, fields: fieldsOf(event) },
    );
  }

  /** A request is with the host: the buyer hears what happens next. */
  async function mailRequested(
    event: EventRow,
    list: TicketRow[],
    buyer: { name: string | null; total: number; currency?: string },
  ) {
    const { total, currency } = buyer;
    const first = list[0];
    if (!deps.sendEmail || !deps.emailReady || !first?.approvalUntil) return;
    const by = dayWords(first.approvalUntil, event);
    const many = list.length > 1;
    const money = total > 0 ? formatPrice(total, currency ?? "GBP") : "";
    await ticketMail(
      event,
      { email: first.buyerEmail, name: buyer.name || first.name },
      {
        subject: `Your request for ${event.title} is with the host`,
        ticketReason: "request",
        body:
          total > 0
            ? `Thanks: your request for ${many ? `${list.length} tickets` : "a ticket"} to ${event.title} is with the host. Your card is authorised for ${money} but not charged. If they say yes, it's charged and ${many ? "the tickets are" : "the ticket is"} emailed to you; if they say no, or haven't answered by ${by}, the hold is released and nothing is taken.`
            : `Thanks: your request for ${many ? `${list.length} places` : "a place"} at ${event.title} is with the host. If they say yes, we'll email ${many ? "the tickets" : "your ticket"}; if they haven't answered by ${by}, the request lapses.`,
      },
      `ticket-requested-${first.requestId ?? first.id}`,
    );
  }

  /** A request that won't go ahead: declined, unanswered, or cancelled. */
  async function mailDeclined(
    event: EventRow,
    list: TicketRow[],
    reason: RequestEnd,
    /** The buyer's name: a paid request's order has it. */
    buyerName?: string | null,
  ) {
    const first = list[0];
    if (!first) return;
    const paid = !!first.orderId;
    const card = paid
      ? " The hold on your card is released: nothing was taken."
      : "";
    const words = {
      declined: {
        subject: `Your request for ${event.title} wasn't accepted`,
        body: `The host couldn't offer you a place at ${event.title} this time.${card}`,
      },
      unanswered: {
        subject: `Your request for ${event.title} lapsed`,
        body: `The host didn't answer your request for ${event.title} in time, so it lapsed.${card}`,
      },
      event_cancelled: {
        subject: `${event.title} is cancelled`,
        body: `${event.title} is cancelled, so your request is too.${card}`,
      },
    }[reason];
    await ticketMail(
      event,
      { email: first.buyerEmail, name: buyerName || first.name },
      { ...words, ticketReason: "request" },
      `ticket-${reason}-${first.requestId ?? first.id}`,
    );
  }

  /** Someone joined the waitlist: what happens next, and how to leave it. */
  async function mailWaitlisted(event: EventRow, row: WaiterRow) {
    await ticketMail(
      event,
      row,
      {
        subject: `You're on the waitlist for ${event.title}`,
        body: `${event.title} is sold out, so you're on its waitlist. If a place frees up, we'll email you and keep it for you for ${ticketLimits.offerHours} hours. Changed your mind? Leave the waitlist from the link below.`,
        title: "Your place in line",
        url: `${origin}${offerHref(event, row.id)}`,
        ticketReason: "waitlist",
      },
      `ticket-waitlist-${row.id}`,
    );
  }

  /**
   * Emails offers not yet sent (or only these): a place is kept for them,
   * and their link buys it. Each is claimed first, so it goes once.
   */
  async function mailOffers({ ids }: { ids?: string[] } = {}) {
    if (!deps.sendEmail || !deps.emailReady) return;
    const at = now();
    const due = await db
      .select({ row: waitlist, event: events })
      .from(waitlist)
      .innerJoin(events, eq(events.id, waitlist.eventId))
      .where(
        and(
          eq(waitlist.status, "offered"),
          isNull(waitlist.emailedAt),
          gt(waitlist.offerUntil, at),
          ids ? inArray(waitlist.id, ids) : undefined,
        ),
      )
      .limit(mailBatch);
    for (const { row, event } of due) {
      const [claimed] = await db
        .update(waitlist)
        .set({ emailedAt: now() })
        .where(and(eq(waitlist.id, row.id), isNull(waitlist.emailedAt)))
        .returning({ id: waitlist.id });
      if (!claimed || !row.offerUntil) continue;
      try {
        await ticketMail(
          event,
          row,
          {
            subject: `A place at ${event.title} is yours for ${ticketLimits.offerHours} hours`,
            body: `A place at ${event.title} has freed up, and it's kept for you until ${dayWords(row.offerUntil, event)}. Buy it from the link below before then; after that it goes to the next in line. Not going? Pass it on from the same page.`,
            title: "Buy your place",
            url: `${origin}${offerHref(event, row.id)}`,
            ticketReason: "waitlist",
          },
          `ticket-offer-${row.id}-${row.offeredAt?.getTime() ?? 0}`,
        );
      } catch {
        logger?.warn(
          { eventId: event.id },
          "A waitlist offer's email failed; the tick retries",
        );
        await db
          .update(waitlist)
          .set({ emailedAt: null })
          .where(eq(waitlist.id, row.id));
      }
    }
  }

  /* The ticket ------------------------------------------------------------ */

  async function ticketById(id: string) {
    const [row] = await db
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(eq(tickets.id, id));
    return row ?? null;
  }

  /** The ticket a link opens: null for none, refused once it was passed on. */
  async function byLink(token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) return null;
    const found = await ticketById(link.id);
    if (!found) return null;
    if (found.ticket.version !== link.version)
      throw fail(410, ticketPassedOnMessage);
    return found;
  }

  async function ticket(token: string): Promise<PublicTicket | null> {
    const found = await byLink(token);
    if (!found) return null;
    const { ticket: row, event } = found;
    const at = now();
    const [settings, options] = await Promise.all([
      readStoreSettings(db),
      settingsOf(db, event.id),
    ]);
    // Changes stop when it starts, or once it's void or cancelled.
    const open =
      row.status === "valid" &&
      !event.cancelledAt &&
      at.getTime() < event.startsAt.getTime();
    const until = cancelUntil(event, options);
    const slug = event.slug ?? "";
    const url = `${origin}${eventPath(slug)}`;
    const place = event.place as EventPlace;
    const opens = joinOpensAt(event.startsAt).getTime();
    const join =
      row.status === "valid" &&
      !event.cancelledAt &&
      placeIsOnline(place) &&
      event.meetingUrl &&
      at.getTime() >= opens &&
      at.getTime() < event.endsAt.getTime()
        ? event.meetingUrl
        : null;
    return {
      id: row.id,
      code: row.code,
      status: row.status as TicketStatus,
      voidReason:
        row.status === "void"
          ? (ticketVoidWords[row.voidReason ?? ""] ??
            "This ticket isn't valid.")
          : null,
      name: row.name,
      email: row.email,
      tier: row.tierName,
      price: row.price,
      currency: settings.currency,
      event: {
        title: event.title,
        slug,
        href: eventPath(slug),
        startsAt: event.startsAt.toISOString(),
        endsAt: event.endsAt.toISOString(),
        timeZone: event.timeZone,
        status: statusOf(event, at),
        place,
        venue: placeHasVenue(place)
          ? {
              name: event.venueName,
              address: event.address,
              mapUrl: event.mapUrl,
            }
          : null,
        doorsOpenAt: event.doorsOpenAt?.toISOString() ?? null,
        refundPolicy: event.refundPolicy,
        calendar: eventCalendar(origin, {
          id: event.id,
          title: event.title,
          description: event.summary || event.description,
          startsAt: event.startsAt,
          endsAt: event.endsAt,
          location: locationOf(event, url),
          slug,
        }),
      },
      join,
      qr: ticketQrSvg(qrContent(origin, secret, row.id, row.version)),
      href: ticketPath(token),
      fee: row.fee,
      answers: options.questions.flatMap((question) => {
        const value = row.answers[question.id];
        return value ? [{ id: question.id, label: question.label, value }] : [];
      }),
      questions: options.questions.filter(
        (question) => question.per === "ticket",
      ),
      editable: open,
      transferable: open && options.transfers,
      cancellation:
        open && until && at.getTime() < until.getTime()
          ? { until: until.toISOString(), refund: row.orderId ? row.price : 0 }
          : null,
      cancelHours: options.cancellation?.hoursBefore ?? null,
      approvalUntil:
        row.status === "pending"
          ? (row.approvalUntil?.toISOString() ?? null)
          : null,
    };
  }

  /** A ticket's QR code as a GIF, for its email; null for a bad token. */
  async function qrImage(token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) return null;
    const found = await ticketById(link.id);
    if (!found || found.ticket.version !== link.version) return null;
    return ticketQrGif(qrContent(origin, secret, link.id, link.version));
  }

  /* The holder's changes (part B2a) --------------------------------------- */

  /**
   * A ticket its link's holder is changing, its row held: good, the link
   * its latest, and its event neither cancelled nor started.
   */
  async function forChange(tx: Executor, token: string) {
    const link = ticketLinkOf(secret, token);
    if (!link) throw fail(404, "That ticket isn't here");
    const [found] = await tx
      .select({ ticket: tickets, event: events })
      .from(tickets)
      .innerJoin(events, eq(events.id, tickets.eventId))
      .where(eq(tickets.id, link.id))
      .for("update", { of: tickets });
    if (!found) throw fail(404, "That ticket isn't here");
    const { ticket: row, event } = found;
    if (row.version !== link.version) throw fail(410, ticketPassedOnMessage);
    if (row.status !== "valid")
      throw fail(409, "This ticket isn't valid any more");
    // Admitted at the door (part C1): it's been used.
    if (row.checkedInAt)
      throw fail(409, "This ticket was used at the door, so it can't change");
    if (event.cancelledAt) throw fail(409, "This event is cancelled");
    if (now().getTime() >= event.startsAt.getTime())
      throw fail(409, "This event has started, so its tickets can't change");
    return { row, event, options: await settingsOf(tx, event.id) };
  }

  /** The order's answers on a ticket, which its holder doesn't change. */
  const orderAnswersOf = (row: TicketRow, options: TicketSettings) =>
    Object.fromEntries(
      Object.entries(row.answers).filter(([id]) =>
        options.questions.some(
          (question) => question.id === id && question.per === "order",
        ),
      ),
    );

  /** Its holder fixes the attendee's name and their answers. */
  async function editTicket(token: string, raw: unknown) {
    const input = ticketEditInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const { row, options } = await forChange(tx, token);
      const own = ticketAnswers(options.questions, input.answers, "ticket");
      if (own.issue) throw fail(400, own.issue);
      await tx
        .update(tickets)
        .set({
          name: input.name,
          answers: { ...orderAnswersOf(row, options), ...own.answers },
          updatedAt: now(),
        })
        .where(eq(tickets.id, row.id));
    });
    return ticket(token);
  }

  /**
   * Passes a ticket on: it's the new attendee's, its link moves on (the
   * old one stops working), it gets a new door code (the old holder's
   * email no longer matches it), and they get it by email. Their answers
   * are theirs to give; the order's stay.
   */
  async function transferTicket(
    token: string,
    raw: unknown,
  ): Promise<TicketTransfer> {
    const input = ticketTransferInputSchema.parse(raw);
    if (!deps.sendEmail || !deps.emailReady)
      throw fail(
        503,
        "Tickets can't be passed on while this site can't send email",
      );
    const moved = await db.transaction(async (tx) => {
      const { row, event, options } = await forChange(tx, token);
      if (!options.transfers)
        throw fail(409, "This event's tickets can't be passed on");
      if (input.email === row.email.toLowerCase())
        throw fail(400, "It's already theirs: change the name on it instead");
      const [next] = await tx
        .update(tickets)
        .set({
          name: input.name,
          email: input.email,
          answers: orderAnswersOf(row, options),
          version: row.version + 1,
          code: newCode(),
          emailedAt: null,
          updatedAt: now(),
        })
        .where(and(eq(tickets.id, row.id), eq(tickets.version, row.version)))
        .returning();
      if (!next) throw fail(409, "This ticket just changed. Reload to see it.");
      return { row, next, event };
    });
    // Theirs now: a failed send is retried by the tick.
    await mailTickets({
      ids: [moved.next.id],
      passedOnBy: moved.row.name,
    }).catch(() => undefined);
    // Its last holder hears it went, in case the link was someone else's.
    await deps
      .sendEmail(
        {
          kind: "ticket",
          email: moved.row.email,
          name: moved.row.name.split(" ")[0] || "there",
          subject: `Your ticket for ${moved.event.title} was passed on`,
          body: `Your ${moved.row.tierName} ticket for ${moved.event.title} is now ${moved.next.name}'s, and they've been emailed it. Its old link doesn't open it any more, and its old code (${moved.row.code}) doesn't get in.`,
          title: "See the event",
          url: `${origin}${eventPath(moved.event.slug ?? "")}`,
        },
        {
          idempotencyKey: `ticket-passed-on-${moved.next.id}-${moved.next.version}`,
          fields: fieldsOf(moved.event),
        },
      )
      .catch(() => undefined);
    return { sentTo: moved.next.email };
  }

  /**
   * Its holder cancels a ticket, when the event's policy allows it and
   * before its cut-off: void at once (the place is free), and a paid one
   * refunded its price through Stripe (the booking fee isn't). What it's
   * owed is worked out and noted on the order in the same transaction as
   * the void, with the order's row held, so a refund that never reaches
   * Stripe still shows there. One that would refund the order in full
   * while its other tickets stand (after a refund by amount) isn't made:
   * a refund in full takes back every ticket on it, so it's left to the
   * shop, noted.
   */
  async function cancelTicket(token: string): Promise<TicketCancel> {
    const at = now();
    const done = await db.transaction(async (tx) => {
      // Its order's row is held before the ticket's, as Stripe's webhook
      // holds them, so the two can't wait on each other.
      const link = ticketLinkOf(secret, token);
      const [peek] = link
        ? await tx
            .select({ orderId: tickets.orderId })
            .from(tickets)
            .where(eq(tickets.id, link.id))
        : [];
      if (peek?.orderId)
        await tx
          .select({ id: orders.id })
          .from(orders)
          .where(eq(orders.id, peek.orderId))
          .for("update");
      const { row, event, options } = await forChange(tx, token);
      const until = cancelUntil(event, options);
      if (!until)
        throw fail(
          409,
          "This event's tickets can't be cancelled here: ask its host",
        );
      if (at.getTime() >= until.getTime())
        throw fail(
          409,
          `Tickets can be cancelled until ${options.cancellation?.hoursBefore ?? 0} hours before it starts, so this one can't be now`,
        );
      await tx
        .update(tickets)
        .set({
          status: "void",
          voidReason: "cancelled",
          voidedAt: at,
          updatedAt: at,
        })
        .where(eq(tickets.id, row.id));
      const owed = row.orderId ? await owedFor(tx, row) : null;
      if (owed)
        await recordOrderEvent(tx, {
          orderId: owed.order.id,
          kind: "note",
          message: owed.message,
          at,
        });
      return { row, event, owed };
    });
    const settings = await readStoreSettings(db);
    const refunded = done.owed?.refund
      ? await refundTicket(
          done.row,
          done.event,
          done.owed.order,
          done.owed.refund,
        )
      : 0;
    // A paid ticket's refund is in its order's currency.
    const currency = done.owed?.order.currency ?? settings.currency;
    if (deps.sendEmail && deps.emailReady)
      await deps
        .sendEmail(
          {
            kind: "ticket",
            email: done.row.email,
            name: done.row.name.split(" ")[0] || "there",
            subject: `Your ticket for ${done.event.title} is cancelled`,
            body: `Your ${done.row.tierName} ticket for ${done.event.title} is cancelled, and its place has gone back.${refunded > 0 ? ` We've refunded ${formatPrice(refunded, currency)}: it shows on your statement in 5 to 10 days.` : ""}`,
            title: "See the event",
            url: `${origin}${eventPath(done.event.slug ?? "")}`,
          },
          {
            idempotencyKey: `ticket-cancelled-${done.row.id}`,
            fields: fieldsOf(done.event),
          },
        )
        .catch(() => undefined);
    await offerPlaces(done.event.id).catch(() => undefined);
    return { refund: refunded, currency };
  }

  /**
   * What a cancelled ticket's order owes it, its row held: its price, up
   * to what's left to refund; nothing when that would refund the order in
   * full while another of its tickets stands. With the note that says so.
   */
  async function owedFor(tx: Executor, row: TicketRow) {
    const [order] = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, row.orderId ?? ""))
      .for("update");
    if (!order) return null;
    const money = (amount: number) => formatPrice(amount, order.currency);
    const who = `Ticket ${row.code} (${row.name}) was cancelled from its page`;
    const left = order.total - order.amountRefunded;
    const amount = Math.min(row.price, left);
    if (amount <= 0) return { order, refund: 0, message: who };
    const [standing] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(tickets)
      .where(
        and(
          eq(tickets.orderId, order.id),
          ne(tickets.id, row.id),
          inArray(tickets.status, ["valid", "held", "pending"]),
        ),
      );
    if (amount >= left && Number(standing?.n ?? 0) > 0)
      return {
        order,
        refund: 0,
        message: `${who} and is owed ${money(row.price)}, but only ${money(left)} of this order is left to refund and its other tickets stand: refunding it would refund the order in full and void them, so it wasn't refunded. Check this order's refunds`,
      };
    return {
      order,
      refund: amount,
      message: `${who} and is owed ${money(amount)}: asking Stripe to refund it`,
    };
  }

  /**
   * Refunds a cancelled ticket what its order owes it through Stripe:
   * what Stripe was asked for, or 0 when it can't be (noted to do here).
   */
  async function refundTicket(
    row: TicketRow,
    event: EventRow,
    order: typeof orders.$inferSelect,
    amount: number,
  ): Promise<number> {
    const money = formatPrice(amount, order.currency);
    return askRefund(order, amount, await refundPending(db, order), {
      key: `ticket-cancel-${row.id}`,
      why: `ticket ${row.code} for ${event.title} was cancelled from its page`,
      owed: `Ticket ${row.code} was cancelled and is owed ${money}`,
      failed: `Ticket ${row.code} was cancelled and its refund of ${money} failed`,
      log: "Refunding a cancelled ticket failed; refund it from Admin → Store → Orders",
    });
  }

  return {
    forEvent,
    heldCount,
    adminView: (eventId: string) => adminView(db, eventId),
    save,
    checkout,
    ticket,
    qrImage,
    editTicket,
    transferTicket,
    cancelTicket,
    orderSide,
    mailTickets,
    decide,
    joinWaitlist,
    leaveWaitlist,
    eventCancelled,
    refundEveryone,
    /**
     * Ends lapsed checkouts, lapses requests and offers, offers freed
     * places, tells late cancellations and sends the emails due (the tick).
     */
    async tick() {
      const step = (work: () => Promise<unknown>, words: string) =>
        work().catch((error: unknown) =>
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            words,
          ),
        );
      await step(expireHolds, "Ending lapsed ticket checkouts failed");
      await step(lapseRequests, "Lapsing unanswered ticket requests failed");
      await step(
        warnUnconfirmedCharges,
        "Checking approved ticket payments failed",
      );
      await step(tendWaitlists, "Offering waitlist places failed");
      await step(() => mailOffers(), "Sending waitlist offers failed");
      await step(tellLateCancels, "Telling a cancelled event's holders failed");
      const notices = await mailHolderNotices().catch((error: unknown) => {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Sending ticket holders' reminders failed",
        );
        return { sent: 0, failed: 0 };
      });
      const sent = await mailTickets();
      return {
        sent: sent.sent + notices.sent,
        failed: sent.failed + notices.failed,
      };
    },
    sellsTickets: (eventId: string) => sellsTickets(db, eventId),
  };
}

export type Tickets = ReturnType<typeof createTickets>;
