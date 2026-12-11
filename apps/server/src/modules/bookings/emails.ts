/*
 * Booking and package emails: confirmations, moves, cancellations,
 * host notifications, manual-refund alerts, and package purchase emails
 * (PRD 153, parts A and B2).
 */
import {
  bookingCreditsLeftWords,
  bookingDayWords,
  bookingWhenWords,
  bookTypePath,
  calendarLinks,
  type EmailBlock,
  formatPrice,
} from "@repo/contracts";
import {
  and,
  asc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "@repo/db";
import { bookingHref, bookingToken } from "./links.js";
import {
  accountHref,
  type BookingRow,
  type BookingsRuntime,
  bookings,
  type CancelReason,
  type CreditRow,
  credits,
  firstName,
  icsPath,
  leftOf,
  type MailKind,
  orders,
  type RefundState,
  type TypeRow,
  types,
} from "./shared.js";

export function createBookingEmails(runtime: BookingsRuntime) {
  const {
    db,
    deps,
    origin,
    now,
    secret,
    logger,
    orderUrl,
    readSettings,
    creditOf,
    owedOn,
  } = runtime;

  function blocksOf(row: BookingRow, zone: string, token: string) {
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const calendar = calendarLinks({
      id: row.id,
      title: row.title,
      description: row.meetingUrl ? `Join: ${row.meetingUrl}` : "",
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      location: row.meetingUrl,
      url: page,
    });
    const blocks: EmailBlock[] = [
      {
        type: "table",
        rows: [
          ["When", bookingWhenWords(row, zone)],
          [
            "Where",
            row.meetingUrl || "The host will send the details before it starts",
          ],
        ],
        strong: 0,
      },
    ];
    if (row.meetingUrl)
      blocks.push({
        type: "link",
        href: row.meetingUrl,
        label: "Join the call",
      });
    blocks.push(
      {
        type: "link",
        href: `${origin}${icsPath(token)}`,
        label: "Add to your calendar",
      },
      { type: "link", href: calendar.google, label: "Add to Google Calendar" },
    );
    return blocks;
  }

  /**
   * A cancelled paid booking's money, in words: what Stripe took to
   * refund, or what's still owed while Stripe is being asked again or the
   * host is to refund it.
   */
  async function refundOf(row: BookingRow) {
    const state = row.refundState as RefundState | null;
    if (!row.orderId || !state) return null;
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, row.orderId));
    if (!order) return null;
    const owed = state === "refunded" ? 0 : (await owedOn(order)).owed;
    return {
      state,
      number: order.number,
      orderId: order.id,
      refunded:
        state === "refunded" && row.refunded > 0
          ? formatPrice(row.refunded, order.currency)
          : "",
      owed: owed > 0 ? formatPrice(owed, order.currency) : "",
    };
  }

  /** The host's email when a refund Stripe was being asked again for
   * needs doing by hand after all. */
  async function refundByHandMail(row: BookingRow) {
    if (!deps.sendEmail || !deps.emailReady) return;
    const money = await refundOf(row);
    const settings = await readSettings();
    if (!money?.owed || !settings.notifyEmail) return;
    const when = bookingWhenWords(row, settings.timeZone);
    await deps
      .sendEmail(
        {
          kind: "booking",
          email: settings.notifyEmail,
          name: "there",
          subject: `Refund needed: ${row.title} with ${row.name}`,
          body: [
            `The refund of ${row.name}'s ${money.owed} for ${row.title} on ${when} didn't go through: refund order #${money.number} from Admin → Store → Orders.`,
            `Their email: ${row.email}`,
          ].join("\n\n"),
          title: "Open the order",
          url: orderUrl(money.orderId),
        },
        { idempotencyKey: `booking-${row.id}-refund-by-hand` },
      )
      .catch((error: unknown) =>
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's refund email to the host failed; its order's timeline says to refund it",
        ),
      );
  }

  /**
   * The host's note of a booking, a new time or a cancellation. A time
   * taken while it was paid for isn't the host's news, unless its refund
   * didn't go through.
   */
  async function notifyHost(
    row: BookingRow,
    kind: MailKind,
    key: string,
    money: Awaited<ReturnType<typeof refundOf>>,
    credit: CreditRow | null = null,
  ) {
    const taken = kind === "cancelled" && row.cancelReason === "taken";
    if (taken && !money?.owed) return;
    // `owed` is only ever set once the first ask had its answer.
    const settings = await readSettings();
    if (!settings.notifyEmail || !deps.sendEmail) return;
    const when = bookingWhenWords(row, settings.timeZone);
    const lead =
      kind === "confirmed"
        ? `${row.name} booked ${row.title} for ${when}.`
        : kind === "moved"
          ? `${row.name} moved ${row.title} to ${when}.`
          : taken
            ? `${row.name} paid for ${row.title} on ${when}, but the time was taken while they were paying, so it isn't booked.`
            : `${row.title} with ${row.name} on ${when} is cancelled.`;
    const owed = !money?.owed
      ? ""
      : money.state === "retrying"
        ? `Stripe couldn't take the refund of their ${money.owed} yet. It's asked again every 10 minutes, and you'll get an email if it needs refunding by hand.`
        : `The refund of their ${money.owed} didn't go through: refund order #${money.number} from Admin → Store → Orders.`;
    await deps.sendEmail(
      {
        kind: "booking",
        email: settings.notifyEmail,
        name: "there",
        subject:
          kind === "confirmed"
            ? `New booking: ${row.title} with ${row.name}`
            : kind === "moved"
              ? `Moved: ${row.title} with ${row.name}`
              : taken
                ? `Refund needed: ${row.title} with ${row.name}`
                : `Cancelled: ${row.title} with ${row.name}`,
        body: [
          lead,
          owed,
          credit
            ? kind === "cancelled"
              ? row.creditBack
                ? `The session went back to their ${credit.title}.`
                : ""
              : `Booked from their ${credit.title}.`
            : "",
          `Their email: ${row.email}`,
          row.note ? `Their note: ${row.note}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        title: owed ? "Open the order" : "Open bookings",
        url:
          owed && money ? orderUrl(money.orderId) : `${origin}/admin/bookings`,
      },
      { idempotencyKey: `${key}-host` },
    );
  }

  async function mailOne(row: BookingRow, kind: MailKind) {
    if (!deps.sendEmail) return;
    const token = bookingToken(secret, row.id);
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const zone = row.timeZone;
    const when = bookingWhenWords(row, zone);
    const key = `booking-${row.id}-${kind}-${row.version}`;
    const money = kind === "cancelled" ? await refundOf(row) : null;
    const credit = row.creditId ? await creditOf(db, row.creditId) : null;
    // Booked from a package (part B2): what's left of it.
    const fromPackage = !credit
      ? ""
      : kind === "cancelled"
        ? row.creditBack
          ? `The session is back in your ${credit.title}: ${bookingCreditsLeftWords(leftOf(credit))}.`
          : ""
        : kind === "confirmed"
          ? `It's from your ${credit.title}: ${bookingCreditsLeftWords(leftOf(credit))}.`
          : "";
    if (kind === "cancelled") {
      const reason = (row.cancelReason ?? "host") as CancelReason;
      const [type] = row.typeId
        ? await db.select().from(types).where(eq(types.id, row.typeId))
        : [];
      const again =
        type?.status === "active"
          ? `${origin}${bookTypePath(type.slug)}`
          : page;
      const body = [
        reason === "taken"
          ? `The time you chose for ${row.title} (${when}) was taken while you were paying, so it isn't booked.`
          : `Your ${row.title} on ${when} is cancelled${reason === "host" ? " by the host" : ""}.`,
        // Only what Stripe took is called refunded.
        money?.refunded
          ? `We've refunded ${money.refunded} to your card: it shows on your statement in 5 to 10 days.`
          : money?.owed
            ? `Your ${money.owed} refund is on its way.`
            : "",
        fromPackage,
        type?.status === "active"
          ? "You can book another time whenever suits you."
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      await deps.sendEmail(
        {
          kind: "booking",
          email: row.email,
          name: firstName(row.name),
          subject:
            reason === "taken"
              ? "That time was taken: your payment is coming back"
              : `Cancelled: ${row.title}`,
          body,
          title:
            type?.status === "active"
              ? "Book another time"
              : "See your booking",
          url: again,
        },
        { idempotencyKey: key },
      );
    } else {
      const moved = kind === "moved";
      await deps.sendEmail(
        {
          kind: "booking",
          email: row.email,
          name: firstName(row.name),
          subject: moved
            ? `New time: ${row.title}`
            : `You're booked: ${row.title}`,
          body: moved
            ? `Your ${row.title} has moved to ${when}. The calendar file below replaces the old one.`
            : [
                `Your ${row.title} is booked for ${when}.${row.meetingUrl ? " Join with the link below at the time." : ""} If your plans change, move or cancel it from your booking's page.`,
                fromPackage,
              ]
                .filter(Boolean)
                .join("\n\n"),
          blocks: blocksOf(row, zone, token),
          title: "See your booking",
          url: page,
        },
        { idempotencyKey: key },
      );
    }
    await notifyHost(row, kind, key, money, credit);
  }

  /**
   * Sends bookings' emails still to send (or only these). Each is claimed
   * first, so two servers never send one; a failure puts it back for the
   * next tick.
   */
  async function mailDue(ids?: string[]) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    // A session that's over gets no more emails, bar a paid booking's
    // cancellation, which tells its booker about their money.
    await db
      .update(bookings)
      .set({ mailPending: null })
      .where(
        and(
          isNotNull(bookings.mailPending),
          lte(bookings.endsAt, now()),
          or(
            ne(bookings.mailPending, "cancelled"),
            isNull(bookings.orderId),
            eq(bookings.cancelReason, "refunded"),
          ),
        ),
      );
    const due = await db
      .select({ id: bookings.id, kind: bookings.mailPending })
      .from(bookings)
      .where(
        and(
          isNotNull(bookings.mailPending),
          // A cancellation's emails wait for its refund's first ask, so
          // they say what really happened to the money.
          or(isNull(bookings.refundState), ne(bookings.refundState, "asking")),
          ids ? inArray(bookings.id, ids) : undefined,
        ),
      )
      .orderBy(asc(bookings.updatedAt))
      .limit(50);
    let sent = 0;
    let failed = 0;
    for (const item of due) {
      const kind = item.kind as MailKind;
      const [row] = await db
        .update(bookings)
        .set({ mailPending: null })
        .where(and(eq(bookings.id, item.id), eq(bookings.mailPending, kind)))
        .returning();
      if (!row) continue;
      try {
        await mailOne(row, kind);
        await db
          .update(bookings)
          .set({ mailedAt: now() })
          .where(eq(bookings.id, row.id));
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's email failed; it's tried again on the next tick",
        );
        await db
          .update(bookings)
          .set({ mailPending: kind })
          .where(
            and(eq(bookings.id, row.id), sql`${bookings.mailPending} is null`),
          );
      }
    }
    return { sent, failed };
  }

  /**
   * A bought package's email: its sessions, until when, and where to book
   * one. The host hears of it too.
   */
  async function mailCredit(row: CreditRow) {
    if (!deps.sendEmail) return;
    const [[type], [order], settings] = await Promise.all([
      row.typeId
        ? db.select().from(types).where(eq(types.id, row.typeId))
        : Promise.resolve([] as TypeRow[]),
      db
        .select({ email: orders.email, name: orders.name })
        .from(orders)
        .where(eq(orders.id, row.orderId)),
      readSettings(),
    ]);
    if (!order?.email) return;
    const left = leftOf(row);
    const until = row.expiresAt
      ? bookingDayWords(row.expiresAt, settings.timeZone, true)
      : null;
    const sessions = `${left} ${type ? `${type.title} ` : ""}session${left === 1 ? "" : "s"}`;
    await deps.sendEmail(
      {
        kind: "booking",
        email: order.email,
        name: firstName(order.name ?? ""),
        subject: `Your ${row.title}: ${bookingCreditsLeftWords(left)}`,
        body: [
          `Thanks for buying ${row.title}. You have ${sessions} to book${until ? ` by ${until}` : ""}.`,
          "Choose a time on the booking page while you're signed in, and it's taken from your package: there's nothing more to pay. Your account shows how many you have left.",
        ].join("\n\n"),
        blocks: [
          {
            type: "table",
            rows: [
              ["Sessions", `${left} of ${row.sessions + row.added} left`],
              ["Book by", until ?? "They don't run out"],
            ],
            strong: 0,
          },
          {
            type: "link",
            href: `${origin}${accountHref}`,
            label: "See your packages",
          },
        ],
        title: "Book a session",
        url:
          type?.status === "active"
            ? `${origin}${bookTypePath(type.slug)}`
            : `${origin}${accountHref}`,
      },
      { idempotencyKey: `booking-credit-${row.id}-bought` },
    );
    if (!settings.notifyEmail) return;
    await deps.sendEmail(
      {
        kind: "booking",
        email: settings.notifyEmail,
        name: "there",
        subject: `Package bought: ${row.title} by ${order.name || order.email}`,
        body: [
          `${order.name || order.email} bought ${row.title}: ${sessions} to book${until ? ` by ${until}` : ""}.`,
          `Their email: ${order.email}`,
        ].join("\n\n"),
        title: "Open bookings",
        url: `${origin}/admin/bookings?tab=packages`,
      },
      { idempotencyKey: `booking-credit-${row.id}-bought-host` },
    );
  }

  /** Bought packages' emails still to send (or only these), claimed first
   * as bookings' are. */
  async function mailCredits(ids?: string[]) {
    if (!deps.sendEmail || !deps.emailReady) return { sent: 0, failed: 0 };
    const due = await db
      .select({ id: credits.id })
      .from(credits)
      .where(
        and(
          eq(credits.mailPending, "bought"),
          ids ? inArray(credits.id, ids) : undefined,
        ),
      )
      .orderBy(asc(credits.updatedAt))
      .limit(50);
    let sent = 0;
    let failed = 0;
    for (const item of due) {
      const [row] = await db
        .update(credits)
        .set({ mailPending: null })
        .where(and(eq(credits.id, item.id), eq(credits.mailPending, "bought")))
        .returning();
      if (!row) continue;
      try {
        await mailCredit(row);
        await db
          .update(credits)
          .set({ mailedAt: now() })
          .where(eq(credits.id, row.id));
        sent += 1;
      } catch (error) {
        failed += 1;
        logger?.warn(
          {
            creditId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A package's email failed; it's tried again on the next tick",
        );
        await db
          .update(credits)
          .set({ mailPending: "bought" })
          .where(and(eq(credits.id, row.id), isNull(credits.mailPending)));
      }
    }
    return { sent, failed };
  }

  return {
    blocksOf,
    refundByHandMail,
    mailDue,
    mailCredits,
  };
}

export type BookingEmails = ReturnType<typeof createBookingEmails>;
