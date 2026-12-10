/*
 * Bookings as a read-only account reads them (PRD 114, PRD 153): the
 * demo's own sample bookings whole, everyone else's booker by their
 * initials, their email masked and their note hidden. Times, types,
 * prices and statuses stay, so the screen still reads true.
 */
import type { AdminBooking, AdminBookingCredit } from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

export function bookingShown(
  row: AdminBooking & { userId: string | null },
  privacy: Privacy,
): AdminBooking {
  const { userId, ...booking } = row;
  const ids = [row.id, row.orderId, userId];
  if (privacy.shows(...ids)) return booking;
  return {
    ...booking,
    name: privacy.name(row.name, ...ids),
    email: privacy.email(row.email, ...ids),
    note: privacy.text(row.note, ...ids),
  };
}

/**
 * A package's buyer as a read-only account reads them (part B2): the
 * demo's own whole, anyone else by their initials and their email masked.
 * Sessions, dates and order numbers stay.
 */
export function creditShown(
  row: AdminBookingCredit & { userId: string },
  privacy: Privacy,
): AdminBookingCredit {
  const { userId, ...credit } = row;
  const ids = [row.id, row.orderId, userId];
  if (privacy.shows(...ids)) return credit;
  return {
    ...credit,
    name: privacy.name(row.name, ...ids),
    email: privacy.email(row.email, ...ids),
  };
}
