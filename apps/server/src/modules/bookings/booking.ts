/*
 * Public booking pages, booking creation, signed-link views/moves/cancels,
 * and .ics calendar downloads (PRD 153, parts A and B2).
 */
import {
  type BookingCreated,
  type BookingStatus,
  bookingCancelInputSchema,
  bookingCreateInputSchema,
  bookingMoveInputSchema,
  bookingWhenWords,
  bookTypePath,
  calendarFile,
  type PublicBooking,
  storeCheckoutBranding,
} from "@repo/contracts";
import { and, asc, eq, gt, isNull, or, sql } from "@repo/db";
import { revokeGrants } from "../store/bundles.js";
import { readStoreSettings } from "../store/service.js";
import type { BookingEmails } from "./emails.js";
import { bookingHref, bookingIdOf } from "./links.js";
import type { BookingOrdersService } from "./orders.js";
import type { BookingPackages } from "./packages.js";
import type { BookingSchedule } from "./schedule.js";
import {
  type BookingsRuntime,
  bookings,
  type CancelReason,
  cancelWords,
  credits,
  fail,
  goneMessage,
  holdFor,
  icsPath,
  isTakenStart,
  looksAutomated,
  notBooking,
  orderItems,
  orders,
  publicType,
  type Runner,
  refundWhy,
  sentence,
  sessionFor,
  spendable,
  takenMessage,
  types,
} from "./shared.js";
import type { BookingTypes } from "./types.js";

export function createBookingActions(
  runtime: BookingsRuntime,
  schedule: BookingSchedule,
  bookingTypes: BookingTypes,
  packages: BookingPackages,
  emails: BookingEmails,
  bookingOrders: BookingOrdersService,
) {
  const {
    db,
    deps,
    origin,
    now,
    secret,
    logger,
    gateway,
    checkoutOn,
    siteName,
    readSettings,
    lockSettings,
    expireLapsed,
    typeOf,
    creditOf,
    changeUntil,
  } = runtime;

  /* The booking page -------------------------------------------------------- */

  async function list() {
    const [rows, store] = await Promise.all([
      db
        .select()
        .from(types)
        .where(eq(types.status, "active"))
        .orderBy(asc(types.position), asc(types.createdAt)),
      readStoreSettings(db),
    ]);
    return {
      types: rows
        .filter((row) => row.price === 0 || checkoutOn())
        .map(publicType),
      packages: await packages.onSale(),
      currency: store.currency,
    };
  }

  async function page(slug: string, viewer: { id: string } | null = null) {
    const row = await bookingTypes.activeType(db, slug);
    if (!row) throw fail(404, goneMessage);
    const [settings, store, mine] = await Promise.all([
      readSettings(),
      readStoreSettings(db),
      viewer && row.price > 0 ? packages.creditsFor(db, viewer.id, row.id) : [],
    ]);
    // A booker with a package's sessions left books with no checkout.
    const payable = row.price === 0 || checkoutOn() || mine.length > 0;
    return {
      type: publicType(row),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
      slots: payable ? await schedule.slotsFor(db, row, settings) : [],
      payable,
      credits: mine,
    };
  }

  /**
   * Books a slot of a type. Free: confirmed and emailed now. Paid: held
   * for 15 minutes in a store order paid through Stripe's embedded
   * checkout; Stripe's webhook confirms it. From a package (part B2): one
   * of its sessions is spent and it's confirmed now, with no checkout.
   */
  async function book(
    slug: string,
    raw: unknown,
    viewer: { id: string } | null = null,
  ): Promise<BookingCreated> {
    const input = bookingCreateInputSchema.parse(raw);
    if (looksAutomated(input))
      throw fail(400, "That didn't go through. Try again.");
    if (input.creditId && !viewer)
      throw fail(403, "Sign in to book from your package");
    const store = await readStoreSettings(db);
    const startsAt = new Date(input.startsAt);
    const placed = await db
      .transaction(async (tx) => {
        const settings = await lockSettings(tx);
        const row = await bookingTypes.activeType(tx, slug);
        if (!row) throw fail(404, goneMessage);
        if (!input.creditId && row.price > 0 && !checkoutOn())
          throw fail(
            503,
            "Paid sessions can't be booked here yet. Try again later.",
          );
        await expireLapsed(tx);
        const open = await schedule.slotsFor(tx, row, settings);
        if (!open.includes(startsAt.toISOString()))
          throw fail(409, takenMessage);
        const at = now();
        const id = crypto.randomUUID();
        const endsAt = new Date(startsAt.getTime() + row.minutes * 60_000);
        let orderId: string | null = null;
        let orderItemId: string | null = null;
        let creditId: string | null = null;
        let number = 0;
        const reservedUntil = new Date(at.getTime() + holdFor);
        if (input.creditId && viewer && row.price > 0) {
          // One of the booker's sessions of this type, spent only while one
          // is left: the update's condition is checked again under its row
          // lock, so two bookings never spend the last one.
          const [spent] = await tx
            .update(credits)
            .set({ used: sql`${credits.used} + 1`, updatedAt: at })
            .where(
              and(
                eq(credits.id, input.creditId),
                eq(credits.userId, viewer.id),
                eq(credits.typeId, row.id),
                spendable(at),
              ),
            )
            .returning({ id: credits.id });
          if (!spent)
            throw fail(409, "That package has no sessions left to book");
          creditId = spent.id;
        } else if (row.price > 0) {
          if (!row.productId) await bookingTypes.syncProduct(tx, row, null);
          const [fresh] = await tx
            .select({ productId: types.productId })
            .from(types)
            .where(eq(types.id, row.id));
          orderId = crypto.randomUUID();
          orderItemId = crypto.randomUUID();
          const [order] = await tx
            .insert(orders)
            .values({
              id: orderId,
              cartId: null,
              userId: viewer?.id ?? null,
              currency: store.currency,
              subtotal: row.price,
              discount: 0,
              total: row.price,
              promotionCodes: [],
              email: input.email,
              name: input.name,
              reservedUntil,
            })
            .returning({ number: orders.number });
          number = order?.number ?? 0;
          await tx.insert(orderItems).values({
            id: orderItemId,
            orderId,
            position: 0,
            productId: fresh?.productId ?? null,
            variantId: row.id,
            title: row.title,
            variantTitle: bookingWhenWords(
              { startsAt, endsAt },
              settings.timeZone,
            ),
            image: null,
            kind: "booking",
            unitPrice: row.price,
            quantity: 1,
          });
        }
        await tx.insert(bookings).values({
          id,
          typeId: row.id,
          title: row.title,
          minutes: row.minutes,
          bufferMinutes: row.bufferMinutes,
          meetingUrl: row.meetingUrl,
          startsAt,
          endsAt,
          status: orderId ? "held" : "confirmed",
          name: input.name,
          email: input.email.toLowerCase(),
          timeZone: input.timeZone,
          note: input.note,
          // A package's session was paid for with the package.
          price: creditId ? 0 : row.price,
          orderId,
          orderItemId,
          creditId,
          userId: viewer?.id ?? null,
          mailPending: orderId ? null : "confirmed",
          createdAt: at,
          updatedAt: at,
        });
        return { id, row, orderId, number, reservedUntil, startsAt, endsAt };
      })
      .catch((error: unknown) => {
        if (isTakenStart(error)) throw fail(409, takenMessage);
        throw error;
      });
    const href = bookingHref(secret, placed.id);
    if (!placed.orderId) {
      deps.analytics?.capture(
        "booking.booked",
        viewer?.id ?? `booking:${placed.id}`,
        {
          type: placed.row.slug,
          amount: 0,
          currency: store.currency,
        },
      );
      await emails.mailDue([placed.id]).catch(() => undefined);
      return { kind: "booked", href };
    }
    const stripe = gateway();
    if (!stripe || (!deps.publishableKey && !deps.hostedCheckout)) {
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      throw fail(
        503,
        "Paid sessions can't be booked here yet. Try again later.",
      );
    }
    let session: { id: string; clientSecret: string; checkoutUrl?: string };
    try {
      session = await stripe.createSession({
        orderId: placed.orderId,
        orderNumber: placed.number,
        currency: store.currency,
        lines: [
          {
            name: placed.row.title,
            description: bookingWhenWords(placed, input.timeZone),
            image: null,
            unitAmount: placed.row.price,
            quantity: 1,
          },
        ],
        email: input.email,
        returnUrl: `${origin}${href}`,
        expiresAt: new Date(Date.now() + sessionFor),
        shipping: null,
        automaticTax: store.taxMode === "stripe",
        pricesIncludeTax: store.pricesIncludeTax,
        coupon: null,
        phone: false,
        branding: {
          ...storeCheckoutBranding,
          displayName: await siteName(),
        },
      });
    } catch (error) {
      // Nothing to pay: the slot goes back with its order.
      await db.delete(orders).where(eq(orders.id, placed.orderId));
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Opening a booking's checkout failed",
      );
      throw fail(503, "Payment provider didn't answer. Try again in a moment.");
    }
    await db
      .update(orders)
      .set({ stripeSessionId: session.id, updatedAt: new Date() })
      .where(eq(orders.id, placed.orderId));
    return {
      kind: "pay",
      href,
      clientSecret: session.clientSecret,
      publishableKey: deps.publishableKey ?? "",
      ...(session.checkoutUrl ? { checkoutUrl: session.checkoutUrl } : {}),
      reservedUntil: placed.reservedUntil.toISOString(),
      total: placed.row.price,
      currency: store.currency,
    };
  }

  /* A booking by its link --------------------------------------------------- */

  async function byToken(runner: Runner, token: string, lock = false) {
    const id = bookingIdOf(secret, token);
    if (!id) throw fail(404, notBooking);
    const query = runner.select().from(bookings).where(eq(bookings.id, id));
    const [row] = lock ? await query.for("update") : await query;
    if (!row) throw fail(404, notBooking);
    return row;
  }

  async function view(token: string): Promise<PublicBooking> {
    const row = await byToken(db, token);
    const [type, settings, store, credit, order] = await Promise.all([
      typeOf(db, row),
      readSettings(),
      readStoreSettings(db),
      row.creditId ? creditOf(db, row.creditId) : null,
      row.orderId
        ? db
            .select({
              reservedUntil: orders.reservedUntil,
              currency: orders.currency,
            })
            .from(orders)
            .where(eq(orders.id, row.orderId))
            .then((rows) => rows[0] ?? null)
        : null,
    ]);
    const confirmed = row.status === "confirmed";
    const until = changeUntil(row, type);
    // The ticker holds a paid checkout a day for its webhook, past the
    // hold it was booked with: it's being confirmed, not waiting on a clock.
    const confirming =
      row.status === "held" &&
      !!order?.reservedUntil &&
      order.reservedUntil.getTime() > row.createdAt.getTime() + holdFor;
    return {
      title: row.title,
      minutes: row.minutes,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      status: row.status as BookingStatus,
      cancelReason:
        row.status === "cancelled"
          ? (cancelWords[row.cancelReason as CancelReason] ?? null)
          : row.status === "expired"
            ? "The time to pay ran out, so this slot went back. Choose a time again to book."
            : null,
      name: row.name,
      email: row.email,
      timeZone: row.timeZone,
      hostTimeZone: settings.timeZone,
      price: row.price,
      currency: order?.currency ?? store.currency,
      meetingUrl: confirmed ? row.meetingUrl || null : null,
      calendar: confirmed ? icsPath(token) : null,
      changeUntil: until?.toISOString() ?? null,
      reservedUntil:
        row.status === "held" && !confirming
          ? (order?.reservedUntil?.toISOString() ?? null)
          : null,
      confirming,
      typeHref: type?.status === "active" ? bookTypePath(type.slug) : null,
      credit: credit
        ? {
            title: credit.title,
            back: row.creditBack,
            returns:
              row.status === "confirmed" &&
              credit.status === "active" &&
              credit.used > 0 &&
              !(credit.expiresAt && credit.expiresAt <= now()),
          }
        : null,
    };
  }

  /** The times a booking can move to: its type's open slots, less its own. */
  async function moveSlots(token: string) {
    const row = await byToken(db, token);
    const [type, settings] = await Promise.all([
      typeOf(db, row),
      readSettings(),
    ]);
    if (!type || !changeUntil(row, type))
      return { slots: [], hostTimeZone: settings.timeZone };
    return {
      slots: await schedule
        .slotsFor(
          db,
          {
            minutes: row.minutes,
            bufferMinutes: row.bufferMinutes,
            noticeMinutes: type.noticeMinutes,
            horizonDays: type.horizonDays,
          },
          settings,
          row.id,
        )
        .then((slots) =>
          slots.filter((slot) => slot !== row.startsAt.toISOString()),
        ),
      hostTimeZone: settings.timeZone,
    };
  }

  async function move(token: string, raw: unknown) {
    const input = bookingMoveInputSchema.parse(raw);
    const startsAt = new Date(input.startsAt);
    await db
      .transaction(async (tx) => {
        const settings = await lockSettings(tx);
        const row = await byToken(tx, token, true);
        const type = await typeOf(tx, row);
        if (!type || !changeUntil(row, type))
          throw fail(
            409,
            row.status === "confirmed"
              ? "It's too close to the start to move it here. Reply to your booking's email instead."
              : "This booking can't be moved",
          );
        await expireLapsed(tx);
        const open = await schedule.slotsFor(
          tx,
          {
            minutes: row.minutes,
            bufferMinutes: row.bufferMinutes,
            noticeMinutes: type.noticeMinutes,
            horizonDays: type.horizonDays,
          },
          settings,
          row.id,
        );
        if (!open.includes(startsAt.toISOString()))
          throw fail(409, takenMessage);
        const at = now();
        const endsAt = new Date(startsAt.getTime() + row.minutes * 60_000);
        await tx
          .update(bookings)
          .set({
            startsAt,
            endsAt,
            version: row.version + 1,
            movedAt: at,
            mailPending: "moved",
            // The new time gets its own reminders.
            reminded: null,
            updatedAt: at,
          })
          .where(eq(bookings.id, row.id));
        // The order's line says the new time.
        if (row.orderItemId)
          await tx
            .update(orderItems)
            .set({
              variantTitle: bookingWhenWords(
                { startsAt, endsAt },
                settings.timeZone,
              ),
            })
            .where(eq(orderItems.id, row.orderItemId));
      })
      .catch((error: unknown) => {
        if (isTakenStart(error)) throw fail(409, takenMessage);
        throw error;
      });
    const id = bookingIdOf(secret, token) ?? "";
    const moved = await view(token);
    deps.analytics?.capture("booking.rescheduled", `booking:${id}`, {
      type: moved.title,
    });
    await emails.mailDue([id]).catch(() => undefined);
    return moved;
  }

  /**
   * Cancels a confirmed booking: the booker's before its cut-off, or the
   * host's any time. Paid, its order's line is taken back and its price
   * refunded through Stripe once the change is saved. Booked from a
   * package, its session goes back to the package, unless the package's
   * order was refunded since.
   */
  async function cancelRow(
    id: string,
    reason: "booker" | "host",
    note: string,
    actorId: string | null,
  ) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, id))
        .for("update");
      if (!row) throw fail(404, notBooking);
      if (row.status !== "confirmed")
        throw fail(409, "Only a confirmed booking can be cancelled");
      if (reason === "booker" && !changeUntil(row, await typeOf(tx, row)))
        throw fail(
          409,
          "It's too close to the start to cancel it here. Reply to your booking's email instead.",
        );
      const at = now();
      const refundKey = row.orderId ? `booking-cancel-${row.id}` : null;
      const [back] = row.creditId
        ? await tx
            .update(credits)
            .set({ used: sql`${credits.used} - 1`, updatedAt: at })
            .where(
              and(
                eq(credits.id, row.creditId),
                eq(credits.status, "active"),
                gt(credits.used, 0),
                // A package that has run out gets nothing back: it
                // couldn't be booked from.
                or(isNull(credits.expiresAt), gt(credits.expiresAt, at)),
              ),
            )
            .returning({ id: credits.id })
        : [];
      await tx
        .update(bookings)
        .set({
          status: "cancelled",
          cancelledAt: at,
          cancelReason: reason,
          creditBack: !!back,
          // The booker's reason is kept as their note's postscript only on
          // the booking, never on the order's timeline.
          note: note
            ? [row.note, `Cancelled: ${note}`].filter(Boolean).join("\n\n")
            : row.note,
          // Its emails wait for the refund's first ask (`asking`).
          mailPending: "cancelled",
          refundState: refundKey ? "asking" : null,
          refundKey,
          refundTriedAt: refundKey ? at : null,
          updatedAt: at,
        })
        .where(eq(bookings.id, row.id));
      if (row.orderId && row.orderItemId)
        await revokeGrants(tx, {
          orderId: row.orderId,
          ids: [row.orderItemId],
          why: sentence(refundWhy[reason]),
          actorId,
          at,
        });
      return { row, refundKey };
    });
    // Should this fail, the ticker asks again in 10 minutes.
    if (done.refundKey)
      await bookingOrders.settleRefund(done.row.id).catch(() => undefined);
    deps.analytics?.capture(
      "booking.cancelled",
      done.row.userId ?? `booking:${done.row.id}`,
      done.row.typeId ? { type: done.row.typeId } : undefined,
    );
    await emails.mailDue([done.row.id]).catch(() => undefined);
  }

  async function cancel(token: string, raw: unknown) {
    const input = bookingCancelInputSchema.parse(raw);
    const id = bookingIdOf(secret, token);
    if (!id) throw fail(404, notBooking);
    await cancelRow(id, "booker", input.reason, null);
    return view(token);
  }

  async function ics(token: string) {
    const row = await byToken(db, token);
    if (row.status !== "confirmed" && row.status !== "cancelled")
      throw fail(404, "This booking isn't confirmed");
    const name = await siteName();
    const pageUrl = `${origin}${bookingHref(secret, row.id)}`;
    return {
      file: calendarFile(
        [
          {
            id: `booking-${row.id}`,
            title: `${row.title} with ${name}`,
            description: [
              row.meetingUrl ? `Join: ${row.meetingUrl}` : "",
              `Move or cancel it: ${pageUrl}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
            startsAt: row.startsAt,
            endsAt: row.endsAt,
            location: row.meetingUrl,
            url: pageUrl,
            cancelled: row.status === "cancelled",
            updatedAt: row.cancelledAt ?? row.movedAt ?? row.createdAt,
          },
        ],
        { name, host: new URL(origin).host, now: now() },
      ),
      name: row.title,
    };
  }

  return {
    list,
    page,
    book,
    view,
    moveSlots,
    move,
    cancelRow,
    cancel,
    ics,
  };
}

export type BookingActions = ReturnType<typeof createBookingActions>;
