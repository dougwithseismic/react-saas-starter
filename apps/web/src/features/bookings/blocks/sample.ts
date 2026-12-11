/*
 * The made-up booking type the editor designs the Booking type page with
 * (PRD 156, part D) when there's none to show, and the made-up times its
 * Times block shows in the editor, where nothing is booked.
 */
import type { BookingPage, SiteBooking } from "@repo/contracts";
import { browserZone } from "../slot-picker";

export const sampleBooking: SiteBooking = {
  type: {
    // The editor's `sampleChoice`: no type's address starts with `_`.
    slug: "_sample",
    title: "Intro call",
    description:
      "A first chat about where you are and what you need, and whether working together makes sense.",
    minutes: 30,
    price: 0,
  },
  currency: "USD",
  meeting: "Video call",
  host: { name: "Sam Rivera", photo: null, href: null },
};

/**
 * A type's page with made-up times: the next three days at 10:00, 11:30,
 * 14:00 and 16:30 in the browser's zone.
 */
export function sampleTimes(booking: SiteBooking): BookingPage {
  const slots: string[] = [];
  for (let day = 1; day <= 3; day++)
    for (const [hour, minute] of [
      [10, 0],
      [11, 30],
      [14, 0],
      [16, 30],
    ] as const) {
      const at = new Date();
      at.setDate(at.getDate() + day);
      at.setHours(hour, minute, 0, 0);
      slots.push(at.toISOString());
    }
  return {
    type: booking.type,
    currency: booking.currency,
    hostTimeZone: browserZone(),
    slots,
    payable: true,
    credits: [],
  };
}
