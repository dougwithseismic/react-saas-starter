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
 */
import {
  type AdminEventTickets,
  type AdminTicketTier,
  accessCode,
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
  storeCheckoutBranding,
  type TicketCheckout,
  type TicketStatus,
  type TicketTierState,
  ticketCheckoutInputSchema,
  ticketLimits,
  ticketPath,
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
import { readStoreSettings } from "../store/service.js";
import { recordOrderEvent } from "../store/timeline.js";
import { ticketHref, ticketIdOf, ticketToken } from "./ticket-links.js";

const {
  communityEvents: events,
  eventRegistrations: registrations,
  eventTicketTiers: tiers,
  eventTickets: tickets,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

type EventRow = typeof events.$inferSelect;
type TierRow = typeof tiers.$inferSelect;
type TicketRow = typeof tickets.$inferSelect;
type Runner = Pick<Database, "select">;

export type TicketsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

const fail = (status: 400 | 404 | 409 | 503, message: string) =>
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

/** What a ticket's QR code holds: its page, which the door can read. */
const qrContent = (origin: string, secret: string, id: string) =>
  `${origin}${ticketHref(secret, id)}`;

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
    const settings = await readStoreSettings(db);
    const shown: PublicTicketTier[] = [];
    let hiddenTiers = false;
    for (const { tier, price } of rows) {
      if (tier.accessCode) {
        hiddenTiers = true;
        if (tier.accessCode !== typed) continue;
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
    return {
      currency: settings.currency,
      tiers: shown,
      checkout: checkoutOn() ? "on" : "off",
      hiddenTiers,
      soldOut:
        eventLeft === 0 ||
        (shown.length > 0 && shown.every((tier) => tier.state === "sold_out")),
      from: prices.length ? Math.min(...prices) : null,
      to: prices.length ? Math.max(...prices) : null,
    };
  }

  /** Places held in open checkouts, for the event's places left. */
  async function heldCount(eventId: string) {
    return (await countsOf(db, eventId)).held;
  }

  /* Admin → Events → Tickets ---------------------------------------------- */

  async function adminView(
    runner: Runner,
    eventId: string,
  ): Promise<AdminEventTickets> {
    const [event] = await runner
      .select()
      .from(events)
      .where(eq(events.id, eventId));
    if (!event) throw fail(404, "That event isn't here any more");
    const [product, rows, counts, settings, registered] = await Promise.all([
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
    ]);
    const at = now();
    const eventLeft = await eventLeftOf(runner, event, counts.held);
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
      const total = lines.reduce(
        (sum, line) => sum + line.amount * line.quantity,
        0,
      );
      if (total > 0 && !checkoutOn())
        throw fail(
          503,
          "Paid tickets can't be bought here yet. Try again later.",
        );
      // Who each ticket is for, in the lines' order: the buyer by default.
      let next = 0;
      const attendee = () => {
        const given = input.attendees[next++];
        return {
          name: given?.name || input.buyer.name,
          email: given?.email || input.buyer.email,
        };
      };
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
            subtotal: total,
            total,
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
            unitPrice: line.amount,
            quantity: line.quantity,
          });
        }
      }
      for (const [index, line] of lines.entries()) {
        for (let n = 0; n < line.quantity; n++) {
          const who = attendee();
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
              name: who.name,
              email: who.email.toLowerCase(),
              price: line.amount,
              status: valid ? "valid" : "held",
              code: newCode(),
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (row) made.push(row);
        }
      }
      return { event, made, orderId, number, total, lines, reservedUntil };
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
          href: ticketHref(secret, row.id),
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
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: settings.currency,
        lines: placed.lines.map((line) => ({
          name: `${line.tier.name}: ${placed.event.title}`,
          description: eventWhenWords(placed.event),
          image: null,
          unitAmount: line.amount,
          quantity: line.quantity,
        })),
        email: placed.made[0]?.buyerEmail ?? null,
        returnUrl: `${origin}/checkout/complete?session={CHECKOUT_SESSION_ID}`,
        expiresAt: new Date(Date.now() + sessionFor),
        shipping: null,
        automaticTax: settings.taxMode === "stripe",
        pricesIncludeTax: settings.pricesIncludeTax,
        coupon: null,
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

  /**
   * Emails tickets not yet sent (or only these), one email per attendee
   * with all their tickets for the event. Each is claimed first, so two
   * servers never send one; a failure puts them back for the next tick.
   */
  async function mailTickets({ ids }: { ids?: string[] } = {}) {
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
          gt(tickets.createdAt, new Date(at.getTime() - mailFresh)),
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
        const token = ticketToken(secret, ticket.id);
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
            subject: many
              ? `Your ${mine.length} tickets for ${event.title}`
              : `Your ticket for ${event.title}`,
            body: `${many ? `Here are your ${mine.length} tickets` : "Here's your ticket"} for ${event.title}. Show ${many ? "each" : "its"} QR code at the door, on your phone or printed.${placeIsOnline(event.place as EventPlace) ? " The online link is on your ticket's page from 15 minutes before it starts." : ""}`,
            title: many ? "Open your first ticket" : "Open your ticket",
            blocks,
            url: `${origin}${ticketHref(secret, first.id)}`,
          },
          {
            idempotencyKey:
              `event-tickets-${mine.map((row) => row.id).join(".")}`.slice(
                0,
                255,
              ),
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

  async function ticket(token: string): Promise<PublicTicket | null> {
    const id = ticketIdOf(secret, token);
    if (!id) return null;
    const found = await ticketById(id);
    if (!found) return null;
    const { ticket: row, event } = found;
    const at = now();
    const settings = await readStoreSettings(db);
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
      qr: ticketQrSvg(qrContent(origin, secret, row.id)),
      href: ticketPath(token),
    };
  }

  /** A ticket's QR code as a GIF, for its email; null for a bad token. */
  async function qrImage(token: string) {
    const id = ticketIdOf(secret, token);
    if (!id) return null;
    const found = await ticketById(id);
    if (!found) return null;
    return ticketQrGif(qrContent(origin, secret, id));
  }

  return {
    forEvent,
    heldCount,
    adminView: (eventId: string) => adminView(db, eventId),
    save,
    checkout,
    ticket,
    qrImage,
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
