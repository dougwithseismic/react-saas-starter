/*
 * Admin → Bookings list, single booking read, and host cancellation
 * (PRD 153, part A).
 */
import type { AdminBooking, BookingStatus } from "@repo/contracts";
import { and, asc, desc, eq, gt, lte, ne, or, type SQL } from "@repo/db";
import { readStoreSettings } from "../store/service.js";
import type { BookingActions } from "./booking.js";
import {
  type BookingRow,
  type BookingsRuntime,
  bookings,
  credits,
  fail,
  live,
  orders,
} from "./shared.js";

export function createBookingAdmin(
  runtime: BookingsRuntime,
  booking: Pick<BookingActions, "cancelRow">,
) {
  const { db, now, readSettings } = runtime;

  const adminRow = (
    row: BookingRow,
    number: number | null,
    packageTitle: string | null = null,
  ): AdminBooking & { userId: string | null } => ({
    id: row.id,
    title: row.title,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status as BookingStatus,
    cancelReason: row.cancelReason,
    name: row.name,
    email: row.email,
    timeZone: row.timeZone,
    note: row.note,
    price: row.price,
    orderId: row.orderId,
    orderNumber: number ?? null,
    creditId: row.creditId,
    packageTitle: row.creditId ? packageTitle : null,
    creditBack: row.creditBack,
    createdAt: row.createdAt.toISOString(),
    userId: row.userId,
  });

  async function adminList(when: "upcoming" | "past") {
    const at = now();
    const where: SQL | undefined =
      when === "upcoming"
        ? and(live, gt(bookings.endsAt, at))
        : and(
            ne(bookings.status, "expired"),
            or(lte(bookings.endsAt, at), eq(bookings.status, "cancelled")),
          );
    const [rows, settings, store] = await Promise.all([
      db
        .select({
          booking: bookings,
          number: orders.number,
          packageTitle: credits.title,
        })
        .from(bookings)
        .leftJoin(orders, eq(orders.id, bookings.orderId))
        .leftJoin(credits, eq(credits.id, bookings.creditId))
        .where(where)
        .orderBy(
          when === "upcoming"
            ? asc(bookings.startsAt)
            : desc(bookings.startsAt),
        )
        .limit(200),
      readSettings(),
      readStoreSettings(db),
    ]);
    return {
      bookings: rows.map(({ booking: row, number, packageTitle }) =>
        adminRow(row, number, packageTitle),
      ),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
    };
  }

  /** One booking as Admin → Bookings lists it (an agent's read). */
  async function adminGet(id: string) {
    const [found] = await db
      .select({
        booking: bookings,
        number: orders.number,
        packageTitle: credits.title,
      })
      .from(bookings)
      .leftJoin(orders, eq(orders.id, bookings.orderId))
      .leftJoin(credits, eq(credits.id, bookings.creditId))
      .where(and(eq(bookings.id, id), ne(bookings.status, "expired")));
    if (!found) throw fail(404, "That booking doesn't exist");
    const [settings, store] = await Promise.all([
      readSettings(),
      readStoreSettings(db),
    ]);
    return {
      booking: adminRow(found.booking, found.number, found.packageTitle),
      currency: store.currency,
      hostTimeZone: settings.timeZone,
    };
  }

  async function hostCancel(id: string, actorId: string) {
    await booking.cancelRow(id, "host", "", actorId);
    return { ok: true as const };
  }

  return {
    adminList,
    adminGet,
    hostCancel,
  };
}

export type BookingAdmin = ReturnType<typeof createBookingAdmin>;
