# PRD 153: Sell paid 1:1 sessions from your own availability

## Goal

Planned 2026-12-10 from a gap scan. Our Wix comparison marks bookings "partly: a Cal.com booking
block". Kajabi has its own scheduler with availability, calendar sync and a slot held at
checkout; Podia sells coaching but hands scheduling to Calendly.

Done means a coach or consultant on the site can offer booking types (30-minute call, 60-minute
session), set weekly availability, and take free or paid bookings with the slot held through
checkout, a confirmation with a calendar file and their meeting link, and cancel or reschedule by
link.

## Parts

- **Part A:** booking types, weekly availability and time off, the booking page in the site's
  design, free or paid booking (a `booking` product kind through the store's checkout, the slot
  held like a ticket), the confirmation email and calendar file, cancel and reschedule by link.
- **Part B:** busy times read from the host's private calendar address (an iCal feed, no OAuth),
  reminders, packages of sessions, Admin → Bookings, agent tools.

## Lanes

Owns a new `modules/bookings` and `features/bookings`, plus a `booking` entry in `productKinds`.
Stays out of the events module (PRD 147).

## Implementation notes

### Part A in production (2026-12-10, afef49863, #336)
- Migration `0171_bookings` (journal idx 171): booking types, hours, time off, bookings, with
  `refund_key`, `refund_state`, `refund_tried_at` and `refunded` for cancelled paid bookings.
- Checked as the demo viewer: Admin → Bookings lists upcoming and past bookings (none yet),
  Types and Hours read as "The read-only demo can't change these", `/book` says there's nothing
  to book until a type exists. Production billing is off (no Stripe keys), so paid types can't
  take checkout there yet; free types book at once.
- Three review rounds before merge:
  - booking link tokens are masked in the request log and analytics (`/bookings/:token`);
  - order timeline events no longer carry the booker's name or reason (the reason lives in the
    booking's note, hidden from the viewer);
  - refunds use what's left of the order, tax included;
  - a checkout Stripe calls complete keeps its hold 24h until the webhook;
  - refunds retry with the same idempotency key only after a connection error or a 429. Any
    other Stripe answer, or 23 hours, hands it to the host with the order link, and
    cancellation emails wait for the first attempt's outcome.
- Open for part B: busy times from an iCal feed, reminders, packages.

