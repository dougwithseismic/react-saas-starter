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
  eventPath,
  eventTicketsInputSchema,
  eventWhenWords,
  formatPrice,
  joinOpensAt,
  type PublicTicket,
  type PublicTicketTier,
  placeHasVenue,
  placeIsOnline,
  priceTickets,
  type StoreSettings,
  storeCheckoutBranding,
  type TicketCancel,
  type TicketCheckout,
  type TicketCodeDiscount,
  type TicketSettings,
  type TicketStatus,
  type TicketTierState,
  type TicketTransfer,
  ticketAnswers,
  ticketCharges,
  ticketCheckoutInputSchema,
  ticketEditInputSchema,
  ticketLimits,
  ticketPassedOnMessage,
  ticketPath,
  ticketTransferInputSchema,
  ticketVoidWords,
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
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import encodeQR from "qr";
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
import { revokeGrants } from "../store/bundles.js";
import { discountIssue, timesUsed } from "../store/cart.js";
import { readStoreSettings } from "../store/service.js";
import { recordOrderEvent } from "../store/timeline.js";
import { ticketHref, ticketLinkOf, ticketToken } from "./ticket-links.js";

const {
  communityEvents: events,
  eventRegistrations: registrations,
  eventTicketTiers: tiers,
  eventTicketSettings: ticketSettings,
  eventTickets: tickets,
  storeDiscounts: discounts,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

type EventRow = typeof events.$inferSelect;
type TierRow = typeof tiers.$inferSelect;
type TicketRow = typeof tickets.$inferSelect;
type Runner = Pick<Database, "select">;
type Executor = Database | BillingTransaction;

export type TicketsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

const fail = (status: 400 | 404 | 409 | 410 | 503, message: string) =>
  new HTTPException(status, { message });
const publicAudiences = ["anyone", "unlisted"];
/** How long checkout keeps the tickets for its buyer. */
const holdFor = ticketLimits.holdMinutes * 60_000;
/** Stripe's shortest session, and a minute: it's ended sooner by the tick. */
const sessionFor = 31 * 60_000;
/** A ticket email older than this isn't sent late. */
const mailFresh = 2 * 24 * 60 * 60_000;
const mailBatch = 50;
/** A ticket's code: no 0/O or 1/I/L to misread at the door. */
const codeLetters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const letters = [...bytes].map(
    (byte) => codeLetters[byte % codeLetters.length],
  );
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`;
}

/**
 * Tickets that take a place: valid ones, and held ones whose order is in
 * an open checkout (its hold not lapsed) or a payment still settling.
 */
const holding = sql`(${orders.status} = 'processing' or (${orders.status} = 'pending' and ${orders.reservedUntil} > now()))`;

/** The tiers' places taken, by tier, and the event's: valid and held. */
async function countsOf(
  runner: Runner,
  eventId: string,
  { except }: { except?: string } = {},
) {
  const rows = await runner
    .select({
      tierId: tickets.tierId,
      sold: sql<number>`count(*) filter (where ${tickets.status} = 'valid')::int`,
      held: sql<number>`count(*) filter (where ${tickets.status} = 'held' and ${holding})::int`,
    })
    .from(tickets)
    .leftJoin(orders, eq(orders.id, tickets.orderId))
    .where(
      and(
        eq(tickets.eventId, eventId),
        ne(tickets.status, "void"),
        except ? sql`${tickets.orderId} is distinct from ${except}` : undefined,
      ),
    )
    .groupBy(tickets.tierId);
  const byTier = new Map<string, { sold: number; held: number }>();
  let held = 0;
  for (const row of rows) {
    held += Number(row.held);
    if (row.tierId)
      byTier.set(row.tierId, {
        sold: Number(row.sold),
        held: Number(row.held),
      });
  }
  return { byTier, held };
}

/** The event's ticket product, if it has one. */
async function productOf(runner: Runner, eventId: string) {
  const [row] = await runner
    .select()
    .from(products)
    .where(and(eq(products.eventId, eventId), eq(products.kind, "ticket")));
  return row ?? null;
}

/** Its tiers in order, each with its variant's price. */
async function tiersOf(runner: Runner, eventId: string) {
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
function remainingOf(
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
async function eventLeftOf(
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
 * The orders that used a code: paid store orders, and free ticket
 * checkouts it made free (their tickets share a buyer and a moment). With
 * `holds`, a ticket checkout still being paid for counts too, until its
 * hold lapses: each paid order has a coupon of its own, so Stripe can't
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
          eq(tickets.status, "valid"),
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
              eq(orders.status, "pending"),
              gt(orders.reservedUntil, sql`now()`),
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

export function ticketQrSvg(content: string) {
  return encodeQR(content, "svg", { ecc: "medium", border: 2 });
}
export function ticketQrGif(content: string) {
  return encodeQR(content, "gif", { ecc: "medium", border: 2, scale: 6 });
}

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
};

export function createTickets(db: Database, deps: TicketsDeps) {
  const origin = deps.origin.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const { secret, logger } = deps;
  const gateway = () => deps.gateway?.() ?? null;
  const checkoutOn = () => !!gateway() && !!deps.publishableKey;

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
    { code }: { code?: string } = {},
  ): Promise<EventTickets | null> {
    if (!publicAudiences.includes(event.audience)) return null;
    const product = await productOf(db, event.id);
    if (product?.status !== "active") return null;
    const rows = await tiersOf(db, event.id);
    if (!rows.length) return null;
    const at = now();
    const counts = await countsOf(db, event.id);
    const eventLeft = await eventLeftOf(db, event, counts.held);
    const typed = code ? accessCode(code) : "";
    const [settings, options] = await Promise.all([
      readStoreSettings(db),
      settingsOf(db, event.id),
    ]);
    const shown: PublicTicketTier[] = [];
    let hiddenTiers = false;
    let revealed = false;
    for (const { tier, price } of rows) {
      if (tier.accessCode) {
        hiddenTiers = true;
        if (tier.accessCode !== typed) continue;
        revealed = true;
      }
      const remaining = remainingOf(
        tier,
        counts.byTier.get(tier.id),
        eventLeft,
      );
      shown.push({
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
      });
    }
    const prices = shown.map((tier) => tier.price);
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
      soldOut:
        eventLeft === 0 ||
        (shown.length > 0 && shown.every((tier) => tier.state === "sold_out")),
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
    const [product, rows, counts, settings, registered, options, codeRows] =
      await Promise.all([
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
          sold: taken?.sold ?? 0,
          held: taken?.held ?? 0,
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
      held: counts.held,
      tiers: list,
      checkout: checkoutOn() ? "on" : "off",
      productId: product?.id ?? null,
      settings: options,
      codes,
      updatedAt: product?.updatedAt.toISOString() ?? null,
    };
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
  ): Promise<TicketCheckout> {
    const input = ticketCheckoutInputSchema.parse(raw);
    // A form bots fill in: refused, and nothing kept.
    if (input.nickname || (input.elapsedMs ?? 10_000) < 1_500)
      throw fail(400, "That didn't go through. Try again.");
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
      const rows = await tiersOf(tx, event.id);
      const counts = await countsOf(tx, event.id);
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
        if (
          !found ||
          (found.tier.accessCode && found.tier.accessCode !== typed)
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
        if (state === "not_yet")
          throw fail(409, `${tier.name} isn't on sale yet`);
        if (state === "ended")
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
              name: person.name,
              email: person.email.toLowerCase(),
              price: priced.amount - priced.off,
              fee: priced.fee,
              answers: person.answers,
              // Only the tickets the code took something off.
              discountCode: priced.off > 0 ? usedCode : null,
              status: valid ? "valid" : "held",
              code: newCode(),
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (row) made.push(row);
        }
      }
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
      };
    });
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
    };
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
          (row.status === "void" && row.voidReason === "expired"),
      );
      if (!waiting.length) return;
      const eventId = waiting[0]?.eventId ?? "";
      const [event] = await tx
        .select()
        .from(events)
        .where(eq(events.id, eventId))
        .for("update");
      if (!event) return;
      const counts = await countsOf(tx, eventId, { except: order.id });
      const eventLeft = await eventLeftOf(tx, event, counts.held, {
        except: order.id,
      });
      const wanted = new Map<string, number>();
      for (const row of waiting)
        if (row.tierId)
          wanted.set(row.tierId, (wanted.get(row.tierId) ?? 0) + 1);
      const tierRows = wanted.size
        ? await tx
            .select()
            .from(tiers)
            .where(inArray(tiers.id, [...wanted.keys()]))
        : [];
      const fits =
        (eventLeft === null || waiting.length <= eventLeft) &&
        tierRows.every((tier) => {
          const left = remainingOf(tier, counts.byTier.get(tier.id), null);
          return left === null || (wanted.get(tier.id) ?? 0) <= left;
        });
      const ids = waiting.map((row) => row.id);
      if (fits) {
        await tx
          .update(tickets)
          .set({
            status: "valid",
            voidReason: null,
            voidedAt: null,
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
  };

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
        { idempotencyKey: `ticket-sold-out-${orderId}` },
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
      const blocks: EmailBlock[] = [
        {
          type: "table",
          rows: [
            ["When", eventWhenWords(event)],
            ["Where", whereWords(event)],
          ],
          strong: 0,
        },
      ];
      for (const ticket of mine) {
        const token = ticketToken(secret, ticket.id, ticket.version);
        blocks.push(
          { type: "heading", text: `${ticket.tierName} · ${ticket.name}` },
          {
            type: "image",
            src: `${origin}/api/tickets/${encodeURIComponent(token)}/qr.gif`,
            alt: `Ticket ${ticket.code}`,
            width: 180,
          },
          { type: "paragraph", text: `Ticket ${ticket.code}`, quiet: true },
          ...(mine.length > 1
            ? [
                {
                  type: "link" as const,
                  href: `${origin}${ticketPath(token)}`,
                  label: "Open this ticket",
                },
              ]
            : []),
        );
      }
      blocks.push(
        {
          type: "link",
          href: `${origin}${calendar.ics}`,
          label: "Add to your calendar",
        },
        {
          type: "link",
          href: calendar.google,
          label: "Add to Google Calendar",
        },
      );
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
    // Held tickets of an order that's closed unpaid are void.
    const at = now();
    await db
      .update(tickets)
      .set({
        status: "void",
        voidReason: "expired",
        voidedAt: at,
        updatedAt: at,
      })
      .where(
        and(
          eq(tickets.status, "held"),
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
          { idempotencyKey: `ticket-cancelled-${done.row.id}` },
        )
        .catch(() => undefined);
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
          inArray(tickets.status, ["valid", "held"]),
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
      message: `${who}: refunding ${money(amount)}`,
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
    const stripe = gateway();
    const note = (message: string) =>
      recordOrderEvent(db, {
        orderId: order.id,
        kind: "note",
        message,
        at: new Date(),
      }).catch(() => undefined);
    if (!stripe || !order.stripePaymentIntentId) {
      await note(
        `Ticket ${row.code} was cancelled and is owed ${formatPrice(amount, order.currency)}: refund it here`,
      );
      return 0;
    }
    try {
      const made = await stripe.refund({
        paymentIntentId: order.stripePaymentIntentId,
        amount,
        orderId: order.id,
        reason: "requested_by_customer",
        idempotencyKey: `ticket-cancel-${row.id}`,
      });
      await db
        .insert(schema.storeOrderEvents)
        .values({
          id: crypto.randomUUID(),
          orderId: order.id,
          kind: "refund_requested",
          message: `Asked Stripe to refund ${formatPrice(made.amount, order.currency)}: ticket ${row.code} for ${event.title} was cancelled from its page`,
          stripeRefundId: made.id,
          amount: made.amount,
          refundedAfter: order.amountRefunded + made.amount,
        })
        .onConflictDoNothing()
        .catch(() => undefined);
      return made.amount;
    } catch (error) {
      logger?.warn(
        {
          orderId: order.id,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Refunding a cancelled ticket failed; refund it from Admin → Store → Orders",
      );
      await note(
        `Ticket ${row.code} was cancelled and its refund of ${formatPrice(amount, order.currency)} failed: refund it here`,
      );
      return 0;
    }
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
    /** Ends lapsed checkouts and sends the ticket emails due (the tick). */
    async tick() {
      await expireHolds().catch((error: unknown) =>
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "Ending lapsed ticket checkouts failed",
        ),
      );
      return mailTickets();
    },
    sellsTickets: (eventId: string) => sellsTickets(db, eventId),
  };
}

export type Tickets = ReturnType<typeof createTickets>;
