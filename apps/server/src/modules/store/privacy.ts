/*
 * Orders as a read-only account reads them (PRD 114): a real buyer by their
 * initials, their email masked, and their phone, address, note and parcel
 * hidden. Items, amounts, statuses and dates stay, and so do the demo's own
 * orders.
 */
import type { AdminOrder, AdminOrderRow, OrderRecovery } from "@repo/contracts";
import type { Privacy } from "../../lib/demo-privacy.js";

export function orderRowShown(row: AdminOrderRow, privacy: Privacy) {
  if (privacy.shows(row.id)) return row;
  return {
    ...row,
    name: privacy.name(row.name),
    email: privacy.email(row.email),
  };
}

/** Abandoned checkouts (PRD 151): the people who left them, masked. */
export function orderRecoveryShown(
  recovery: OrderRecovery,
  privacy: Privacy,
): OrderRecovery {
  return {
    ...recovery,
    recent: recovery.recent.map((row) => ({
      ...row,
      email: privacy.email(row.email, row.orderId),
    })),
  };
}

export function orderShown(order: AdminOrder, privacy: Privacy): AdminOrder {
  if (!privacy.masks) return order;
  // Its invoice is the buyer's own page, and opening it issues it.
  order = { ...order, invoiceUrl: null };
  const ids = [order.id, order.customer.userId];
  if (privacy.shows(...ids)) return order;
  const address = order.shippingAddress;
  return {
    ...order,
    customer: {
      ...order.customer,
      name: privacy.name(order.customer.name),
      email: privacy.email(order.customer.email),
      phone: privacy.text(order.customer.phone),
    },
    shippingAddress: address && {
      ...address,
      name: privacy.name(address.name),
      line1: privacy.text(address.line1),
      line2: privacy.text(address.line2),
      city: privacy.text(address.city),
      state: privacy.text(address.state),
      postalCode: privacy.text(address.postalCode),
    },
    note: privacy.text(order.note),
    trackingNumber: privacy.text(order.trackingNumber),
    trackingUrl: privacy.text(order.trackingUrl),
    timeline: order.timeline.map((event) => ({
      ...event,
      // "Emailed jo@example.com their receipt", an admin's note.
      message:
        event.kind === "note"
          ? privacy.text(event.message)
          : privacy.emailsIn(event.message),
      actor: event.actor && {
        ...event.actor,
        name: privacy.name(event.actor.name, event.actor.id),
      },
    })),
  };
}
