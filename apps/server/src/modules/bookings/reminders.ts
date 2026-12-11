/*
 * Booking reminders before confirmed sessions (PRD 153, part B).
 */
import { bookingLimits, bookingWhenWords } from "@repo/contracts";
import { and, asc, eq, gt, isNull, lte, sql } from "@repo/db";
import type { BookingEmails } from "./emails.js";
import { bookingHref, bookingToken } from "./links.js";
import {
  type BookingRow,
  type BookingsRuntime,
  bookings,
  firstName,
  types,
} from "./shared.js";

/** How soon a session starts: "in 45 minutes", "in 1 hour", "in 2 days". */
const startsIn = (ms: number) => {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 55) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `in ${hours} hour${hours === 1 ? "" : "s"}`;
  return `in ${Math.round(hours / 24)} days`;
};

export function createBookingReminders(
  runtime: BookingsRuntime,
  emails: BookingEmails,
) {
  const {
    db,
    deps,
    origin,
    now,
    secret,
    logger,
    readSettings,
    typeOf,
    changeUntil,
  } = runtime;

  /**
   * A reminder of a booking, to its booker and, when its type says, the
   * host. The words say how soon it really starts, so one sent late
   * (the server was down) doesn't say a day when it's an hour.
   */
  async function mailReminder(
    row: BookingRow,
    minutes: number,
    alsoHost: boolean,
  ) {
    if (!deps.sendEmail) return;
    const token = bookingToken(secret, row.id);
    const page = `${origin}${bookingHref(secret, row.id)}`;
    const soon = startsIn(row.startsAt.getTime() - now().getTime());
    const key = `booking-${row.id}-reminder-${row.version}-${minutes}`;
    const changeable = !!changeUntil(row, await typeOf(db, row));
    await deps.sendEmail(
      {
        kind: "bookingReminder",
        email: row.email,
        name: firstName(row.name),
        subject: `Reminder: ${row.title} ${soon}`,
        body: [
          `Your ${row.title} starts ${soon}, on ${bookingWhenWords(row, row.timeZone)}.`,
          row.meetingUrl ? "Join with the link below at the time." : "",
          changeable
            ? "If you can't make it, move or cancel it from your booking's page."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        blocks: emails.blocksOf(row, row.timeZone, token),
        title: "See your booking",
        url: page,
      },
      { idempotencyKey: key },
    );
    if (!alsoHost) return;
    const settings = await readSettings();
    if (!settings.notifyEmail) return;
    await deps.sendEmail(
      {
        kind: "bookingReminder",
        email: settings.notifyEmail,
        name: "there",
        subject: `Reminder: ${row.title} with ${row.name} ${soon}`,
        body: [
          `${row.title} with ${row.name} starts ${soon}, on ${bookingWhenWords(row, settings.timeZone)}.`,
          `Their email: ${row.email}`,
          row.note ? `Their note: ${row.note}` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
        blocks: row.meetingUrl
          ? [{ type: "link", href: row.meetingUrl, label: "Join the call" }]
          : undefined,
        title: "Open bookings",
        url: `${origin}/admin/bookings`,
      },
      { idempotencyKey: `${key}-host` },
    );
  }

  /**
   * Sends the reminders that are due: for each confirmed booking still to
   * come, the nearest of its type's reminders whose time has come and that
   * wasn't dealt with for this time. It's claimed first (`reminded`), so
   * two servers never send one, and put back if sending fails. One whose
   * time came before the booking was made or moved isn't sent: its
   * confirmation just went. Cancelled bookings get none, and a move
   * clears `reminded`, so the new time gets its own.
   */
  async function remindDue() {
    if (!deps.sendEmail || !deps.emailReady) return 0;
    const at = now();
    const atSql = sql`${at.toISOString()}::timestamptz`;
    const due = await db
      .select({
        booking: bookings,
        reminders: types.reminders,
        remindHost: types.remindHost,
      })
      .from(bookings)
      .innerJoin(types, eq(types.id, bookings.typeId))
      .where(
        and(
          eq(bookings.status, "confirmed"),
          gt(bookings.startsAt, at),
          lte(
            bookings.startsAt,
            new Date(at.getTime() + bookingLimits.reminderMax * 60_000),
          ),
          sql`exists (select 1 from jsonb_array_elements_text(${types.reminders}) as r(minutes) where ${bookings.startsAt} - make_interval(mins => r.minutes::int) <= ${atSql} and (${bookings.reminded} is null or r.minutes::int < ${bookings.reminded}))`,
        ),
      )
      .orderBy(asc(bookings.startsAt))
      .limit(50);
    let sent = 0;
    for (const { booking: row, reminders, remindHost } of due) {
      const start = row.startsAt.getTime();
      const offsets = reminders.filter(
        (minutes) =>
          Number.isInteger(minutes) &&
          start - minutes * 60_000 <= at.getTime() &&
          (row.reminded === null || minutes < row.reminded),
      );
      if (!offsets.length) continue;
      const minutes = Math.min(...offsets);
      const [claimed] = await db
        .update(bookings)
        .set({ reminded: minutes })
        .where(
          and(
            eq(bookings.id, row.id),
            eq(bookings.status, "confirmed"),
            eq(bookings.version, row.version),
            row.reminded === null
              ? isNull(bookings.reminded)
              : eq(bookings.reminded, row.reminded),
          ),
        )
        .returning();
      if (!claimed) continue;
      const since = (row.movedAt ?? row.createdAt).getTime();
      if (start - minutes * 60_000 < since) continue;
      try {
        await mailReminder(claimed, minutes, remindHost);
        sent += 1;
      } catch (error) {
        logger?.warn(
          {
            bookingId: row.id,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "A booking's reminder failed; it's tried again on the next tick",
        );
        await db
          .update(bookings)
          .set({ reminded: row.reminded })
          .where(
            and(
              eq(bookings.id, row.id),
              eq(bookings.version, row.version),
              eq(bookings.reminded, minutes),
            ),
          );
      }
    }
    return sent;
  }

  return { remindDue };
}

export type BookingReminders = ReturnType<typeof createBookingReminders>;
