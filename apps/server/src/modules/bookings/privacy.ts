/*
 * Bookings as a read-only account reads them (PRD 114, PRD 153): the
 * demo's own sample bookings whole, everyone else's booker by their
 * initials, their email masked and their note hidden. Times, types,
 * prices and statuses stay, so the screen still reads true.
 */
import type { AdminBooking } from "@repo/contracts";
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
