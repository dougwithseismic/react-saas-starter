/*
 * The door (PRD 147, part C1): letting people in and selling tickets at
 * an event's door.
 *
 * The door page opens for an admin, and for whoever holds the event's door
 * staff link: the event's id, the link's version and a signature over
 * both, so nothing secret is stored and a new link (the version moved on)
 * shuts the old one out. Who may open it is decided by the routes, on the
 * server; this module trusts the event id it's given.
 *
 * Each ticket is admitted once: a scan sets its check-in only while it has
 * none, so two phones scanning the same ticket, at once or after a dropped
 * connection, admit it once and the second is told when, and by whom. A
 * scan carries a key made on the phone, so the same scan sent again (its
 * answer lost) is recognised as the one that let them in.
 *
 * A sale at the door is paid in cash or on the venue's card reader, never
 * through Stripe, so it's the one order not written by Stripe's webhook:
 * made paid, with `door_payment`, and its tickets valid at once. Its id is
 * made on the phone, so the sale sent again is the same order.
 */
import { createHash } from "node:crypto";
import {
  type DoorAccess,
  type DoorCounts,
  type DoorLink,
  type DoorSale,
  type DoorScanResult,
  type DoorScans,
  type DoorState,
  type DoorTicket,
  doorLimits,
  doorPath,
  doorSaleInputSchema,
  doorScansInputSchema,
  formatPrice,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  isNull,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { AnalyticsSink } from "../analytics/analytics.js";
import { coverOf, statusOf } from "../community/events.js";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { readStoreSettings } from "../store/service.js";
import { recordOrderEvent } from "../store/timeline.js";
import { ticketToken } from "./ticket-links.js";
import {
  countsOf,
  eventLeftOf,
  newCode,
  productOf,
  remainingOf,
  tiersOf,
} from "./tickets.js";

const {
  communityEvents: events,
  eventTicketSettings: ticketSettings,
  eventTickets: tickets,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

type TicketRow = typeof tickets.$inferSelect;

const fail = (status: 400 | 403 | 404 | 409, message: string) =>
  new HTTPException(status, { message });

/**
 * How far back a read after `since` looks again: a ticket changed in a
 * transaction that committed late, or by a Stripe event stamped earlier,
 * is picked up by the next read or the page's full one.
 */
const overlapMs = 2 * 60_000;

/** A door staff link's token: the event, the link's version, a signature. */
export const doorToken = (secret: string, eventId: string, version: number) =>
  `${eventId}.${version}.${signatureOf(secret, "event-door", eventId, String(version))}`;

/** The event and version a door staff link is for, checked against its signature. */
export function doorLinkOf(secret: string, token: string) {
  const [eventId, rawVersion, given, extra] = token.split(".");
  if (!eventId || !rawVersion || !given || extra !== undefined) return null;
  const version = Number(rawVersion);
  if (!Number.isSafeInteger(version) || version < 1) return null;
  if (String(version) !== rawVersion) return null;
  return signatureMatches(
    given,
    signatureOf(secret, "event-door", eventId, rawVersion),
  )
    ? { eventId, version }
    : null;
}

/** What a ticket's QR code is matched by: SHA-256 of its link's token. */
export const doorQr = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type DoorDeps = {
  /** Signs the door staff links and the tickets' (BETTER_AUTH_SECRET). */
  secret: string;
  now?: () => Date;
  /** Emails a door sale's tickets to the address given (tickets.ts). */
  mailTickets?: (filter: { ids: string[] }) => Promise<unknown>;
  analytics?: AnalyticsSink;
};

/** Who's at the door: an admin (their id and name) or door staff. */
export type DoorStaff = { userId: string | null; name: string | null };

export function createDoor(db: Database, deps: DoorDeps) {
  const now = deps.now ?? (() => new Date());
  const { secret } = deps;

  async function eventOf(eventId: string) {
    const [row] = await db.select().from(events).where(eq(events.id, eventId));
    if (!row) throw fail(404, "That event isn't here any more");
    return row;
  }

  async function versionOf(eventId: string) {
    const [row] = await db
      .select({ version: ticketSettings.doorVersion })
      .from(ticketSettings)
      .where(eq(ticketSettings.eventId, eventId));
    return row?.version ?? null;
  }

  // A link that was turned off keeps its version, negated (see closeLink).
  const linkView = (eventId: string, version: number | null): DoorLink => ({
    href:
      version === null || version < 1
        ? null
        : doorPath(doorToken(secret, eventId, version)),
    adminHref: doorPath(eventId),
  });

  const ticketOf = (row: TicketRow): DoorTicket => ({
    id: row.id,
    name: row.name,
    tier: row.tierName,
    code: row.code,
    qr: doorQr(ticketToken(secret, row.id, row.version)),
    status: row.status === "valid" ? "valid" : "void",
    checkedInAt: row.checkedInAt?.toISOString() ?? null,
    checkedInBy: row.checkedInName,
    checkInKey: row.checkInKey,
  });

  async function countsFor(eventId: string): Promise<DoorCounts> {
    const [row] = await db
      .select({
        total: sql<number>`count(*)::int`,
        admitted: sql<number>`count(*) filter (where ${tickets.checkedInAt} is not null)::int`,
      })
      .from(tickets)
      .where(and(eq(tickets.eventId, eventId), eq(tickets.status, "valid")));
    return {
      total: Number(row?.total ?? 0),
      admitted: Number(row?.admitted ?? 0),
    };
  }

  /** A scan's time: the phone's, unless it's ahead of now or long ago. */
  function scanTime(given: string, at: Date) {
    const time = new Date(given).getTime();
    const earliest = at.getTime() - doorLimits.scanHours * 60 * 60_000;
    return Number.isFinite(time) && time <= at.getTime() && time >= earliest
      ? new Date(time)
      : at;
  }

  return {
    /** The event a door staff link opens, or null for one that's gone. */
    async staffEvent(token: string) {
      const link = doorLinkOf(secret, token);
      if (!link) return null;
      const version = await versionOf(link.eventId);
      return version === link.version ? link.eventId : null;
    },

    /** Admin → Events: the door staff link, if there is one. */
    async link(eventId: string) {
      await eventOf(eventId);
      return linkView(eventId, await versionOf(eventId));
    },

    /** A new door staff link: the old one stops opening the door. */
    async newLink(eventId: string) {
      await eventOf(eventId);
      const [row] = await db
        .insert(ticketSettings)
        .values({ eventId, doorVersion: 1 })
        .onConflictDoUpdate({
          target: ticketSettings.eventId,
          set: {
            doorVersion: sql`abs(coalesce(${ticketSettings.doorVersion}, 0)) + 1`,
            updatedAt: now(),
          },
        })
        .returning({ version: ticketSettings.doorVersion });
      return linkView(eventId, row?.version ?? null);
    },

    /**
     * No door staff link any more. Its version is kept, negated, so a link
     * made later is a new one and the old one never opens again.
     */
    async closeLink(eventId: string) {
      await eventOf(eventId);
      await db
        .update(ticketSettings)
        .set({
          doorVersion: sql`-abs(${ticketSettings.doorVersion})`,
          updatedAt: now(),
        })
        .where(eq(ticketSettings.eventId, eventId));
      return linkView(eventId, null);
    },

    /**
     * What the door page keeps: the event, the tiers it sells, the counts
     * and the tickets (every valid one, or each changed since `since`).
     */
    async state(
      eventId: string,
      access: DoorAccess,
      since?: string,
    ): Promise<DoorState> {
      const at = now();
      const event = await eventOf(eventId);
      const status = statusOf(event, at);
      const after = since
        ? new Date(new Date(since).getTime() - overlapMs)
        : null;
      const [rows, product, tierRows, counts, settings] = await Promise.all([
        db
          .select()
          .from(tickets)
          .where(
            after
              ? and(
                  eq(tickets.eventId, eventId),
                  gt(tickets.updatedAt, after),
                  inArray(tickets.status, ["valid", "void"]),
                )
              : and(eq(tickets.eventId, eventId), eq(tickets.status, "valid")),
          )
          .orderBy(asc(tickets.name), asc(tickets.id)),
        productOf(db, eventId),
        tiersOf(db, eventId),
        countsFor(eventId),
        readStoreSettings(db),
      ]);
      const taken = await countsOf(db, eventId);
      const eventLeft = await eventLeftOf(db, event, taken.held);
      const sells =
        product?.status === "active" &&
        tierRows.length > 0 &&
        status !== "cancelled" &&
        status !== "ended";
      return {
        event: {
          id: event.id,
          title: event.title,
          startsAt: event.startsAt.toISOString(),
          endsAt: event.endsAt.toISOString(),
          timeZone: event.timeZone,
          status,
        },
        access,
        sells,
        currency: settings.currency,
        tiers: tierRows.map(({ tier, price }) => ({
          id: tier.id,
          name: tier.name,
          price: price ?? 0,
          payWhatYouWant: tier.payWhatYouWant,
          left: remainingOf(tier, taken.byTier.get(tier.id), eventLeft),
        })),
        counts,
        tickets: rows.map(ticketOf),
        full: !after,
        at: at.toISOString(),
      };
    },

    /**
     * Scans from the door page, in the order they were made: each admit
     * lets a valid ticket in once, each undo takes its check-in back.
     */
    async scans(
      eventId: string,
      raw: unknown,
      staff: DoorStaff,
    ): Promise<DoorScans> {
      const input = doorScansInputSchema.parse(raw);
      await eventOf(eventId);
      const name = staff.name ?? input.by ?? "Door staff";
      const at = now();
      const results: DoorScans["results"] = [];
      const answer = (
        scan: { key: string; ticketId: string },
        result: DoorScanResult,
        row?: Pick<
          TicketRow,
          "checkedInAt" | "checkedInName" | "checkInKey"
        > | null,
      ) =>
        results.push({
          key: scan.key,
          ticketId: scan.ticketId,
          result,
          checkedInAt: row?.checkedInAt?.toISOString() ?? null,
          checkedInBy: row?.checkedInName ?? null,
          checkInKey: row?.checkedInAt ? row.checkInKey : null,
        });
      await db.transaction(async (tx) => {
        for (const scan of input.scans) {
          const own = and(
            eq(tickets.id, scan.ticketId),
            eq(tickets.eventId, eventId),
          );
          if (scan.kind === "undo") {
            // Only the check-in it names: someone let in again since (by
            // another phone, or after this undo's answer was lost) stays in.
            const [undone] = await tx
              .update(tickets)
              .set({
                checkedInAt: null,
                checkedInBy: null,
                checkedInName: null,
                checkInKey: null,
                checkInRecordedAt: null,
                updatedAt: at,
              })
              .where(and(own, eq(tickets.checkInKey, scan.of ?? "")))
              .returning({ id: tickets.id });
            if (undone) {
              answer(scan, "undone");
              continue;
            }
            const [row] = await tx.select().from(tickets).where(own);
            if (!row) answer(scan, "unknown");
            else if (row.checkedInAt) answer(scan, "already", row);
            else answer(scan, "undone");
            continue;
          }
          const [admitted] = await tx
            .update(tickets)
            .set({
              checkedInAt: scanTime(scan.at, at),
              checkedInBy: staff.userId,
              checkedInName: name,
              checkInKey: scan.key,
              // When the server heard of it (an offline scan comes late):
              // what automations read (part C2).
              checkInRecordedAt: at,
              updatedAt: at,
            })
            .where(
              and(
                own,
                eq(tickets.status, "valid"),
                isNull(tickets.checkedInAt),
              ),
            )
            .returning();
          if (admitted) {
            deps.analytics?.capture(
              "event.checked_in",
              admitted.buyerUserId ?? `ticket:${admitted.id}`,
              { event: eventId },
            );
            answer(scan, "admitted", admitted);
            continue;
          }
          const [row] = await tx.select().from(tickets).where(own);
          if (!row || (row.status !== "valid" && row.status !== "void"))
            answer(scan, "unknown");
          else if (row.status === "void") answer(scan, "void");
          else
            answer(
              scan,
              row.checkInKey === scan.key ? "admitted" : "already",
              row,
            );
        }
      });
      return { results, counts: await countsFor(eventId) };
    },

    /** A sale at the door, paid there: a paid order and valid tickets. */
    async sell(
      eventId: string,
      raw: unknown,
      staff: DoorStaff,
    ): Promise<DoorSale> {
      const input = doorSaleInputSchema.parse(raw);
      const by = staff.name ?? input.by ?? "Door staff";
      const at = now();
      const settings = await readStoreSettings(db);
      const done = await db.transaction(async (tx) => {
        // The event's row, held: sales and checkouts count places in turn.
        const [event] = await tx
          .select()
          .from(events)
          .where(eq(events.id, eventId))
          .for("update");
        if (!event) throw fail(404, "That event isn't here any more");
        // The same sale sent again (its answer lost): the order it made.
        const [earlier] = await tx
          .select()
          .from(orders)
          .where(eq(orders.id, input.id));
        if (earlier) {
          const made = await tx
            .select()
            .from(tickets)
            .where(eq(tickets.orderId, earlier.id))
            .orderBy(asc(tickets.createdAt), asc(tickets.id));
          if (
            !earlier.doorPayment ||
            !made.length ||
            made.some((row) => row.eventId !== eventId)
          )
            throw fail(409, "That sale is already recorded as another order");
          return { order: earlier, made, again: true };
        }
        const status = statusOf(event, at);
        if (status === "cancelled") throw fail(409, "This event is cancelled");
        if (status === "ended") throw fail(409, "This event is over");
        const product = await productOf(tx, event.id);
        if (product?.status !== "active")
          throw fail(409, "This event doesn't sell tickets");
        const found = (await tiersOf(tx, event.id)).find(
          (row) => row.tier.id === input.tierId,
        );
        if (!found)
          throw fail(
            409,
            "That ticket isn't sold any more. Reload and choose again.",
          );
        const { tier } = found;
        // The door sells any tier, whatever its sales dates, access code,
        // members or approval say: the staff are the ones saying yes. Its
        // places are the same as online.
        const taken = await countsOf(tx, event.id);
        const eventLeft = await eventLeftOf(tx, event, taken.held);
        const left = remainingOf(tier, taken.byTier.get(tier.id), eventLeft);
        if (left !== null && input.quantity > left)
          throw fail(
            409,
            left === 0
              ? `${tier.name} is sold out`
              : `Only ${left} ${tier.name} ${left === 1 ? "is" : "are"} left`,
          );
        const price = found.price ?? 0;
        const amount = tier.payWhatYouWant ? (input.amount ?? price) : price;
        if (amount < price)
          throw fail(
            400,
            `Take ${formatPrice(price, settings.currency)} at least for ${tier.name}`,
          );
        const total = amount * input.quantity;
        // The order's total is a 32-bit integer of minor units.
        if (total > 2_147_483_647)
          throw fail(400, "That's more than one sale can take: split it");
        const [order] = await tx
          .insert(orders)
          .values({
            id: input.id,
            status: "paid",
            doorPayment: input.payment,
            cartId: null,
            userId: null,
            currency: settings.currency,
            subtotal: total,
            total,
            email: input.email || null,
            name: input.name,
            paidAt: at,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
        if (!order) throw fail(409, "That sale didn't go through. Try again.");
        const itemId = crypto.randomUUID();
        await tx.insert(orderItems).values({
          id: itemId,
          orderId: order.id,
          position: 0,
          productId: product.id,
          variantId: tier.id,
          title: event.title,
          variantTitle: tier.name,
          image: coverOf(event)?.src || null,
          kind: "ticket",
          unitPrice: amount,
          quantity: input.quantity,
        });
        const made: TicketRow[] = [];
        for (let n = 0; n < input.quantity; n++) {
          const [row] = await tx
            .insert(tickets)
            .values({
              id: crypto.randomUUID(),
              eventId: event.id,
              tierId: tier.id,
              tierName: tier.name,
              orderId: order.id,
              orderItemId: itemId,
              buyerEmail: input.email,
              name: input.name,
              email: input.email,
              price: amount,
              status: "valid",
              issuedAt: at,
              code: newCode(),
              // No address: there's nobody to email them to.
              emailedAt: input.email ? null : at,
              ...(input.admit
                ? {
                    checkedInAt: at,
                    checkedInBy: staff.userId,
                    checkedInName: by,
                    checkInKey: `sale:${order.id}:${n}`,
                    checkInRecordedAt: at,
                  }
                : {}),
              createdAt: at,
              updatedAt: at,
            })
            .returning();
          if (row) made.push(row);
        }
        await recordOrderEvent(tx, {
          orderId: order.id,
          kind: "paid",
          message: `Paid at the door ${input.payment === "cash" ? "in cash" : "by card"}, sold by ${by}`,
          actorId: staff.userId,
          at,
        });
        return { order, made, again: false };
      });
      if (!done.again && input.email)
        await deps
          .mailTickets?.({ ids: done.made.map((row) => row.id) })
          .catch(() => undefined);
      return {
        orderId: done.order.id,
        number: done.order.number,
        total: done.order.total,
        currency: done.order.currency,
        tickets: done.made.map(ticketOf),
        counts: await countsFor(eventId),
      };
    },
  };
}

export type Door = ReturnType<typeof createDoor>;
