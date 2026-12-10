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

### Part B, first PR: the calendar, reminders, agent tools (items 1, 2 and 4)
- Migration `0175_bookings-calendar-reminders`: `booking_calendar` (one row), and
  `booking_types.reminders`, `booking_types.remind_host`, `bookings.reminded`.
- The calendar address is read through the webhooks' address guard (https on 443 or 8443,
  public addresses only, pinned, redirects re-checked, 10 s, 5 MB); `webcal://` is https.
  Saving reads it first and refuses one that doesn't read. The ticker reads it every 15
  minutes with a claim; a failed read keeps the last busy times and records why. The address
  is never returned (host only; "Hidden in the demo" for a viewer), logged or audited (audit
  rules record only the route's details).
- Busy times apply to booking and moving, not to confirming a held paid booking.
- Reminders: none by default in the API, a day and an hour for a new type in the admin; up to
  three, 10 minutes to a week; once per booking version; stale ones (before booking or move)
  claimed without sending; the host's copy needs `remind_host` and the notify address.
- `cancel_booking` is `needsApproval` and runs as the approving admin through the host cancel.
- Open: packages of sessions (item 3), in a follow-up PR.

### Part B in production (2026-12-10, 1be051dc0, #341)

- Migration 0175_bookings-calendar-reminders. The host's calendar is a private iCal address held on
  the server (only its site is shown once saved); busy times are parsed in a worker, unreadable
  events are counted rather than failing the read, and only start and end times are kept.
- Reminders go out before each booking; `cancel_booking` and the booking readers are agent tools,
  with `cancel_booking` off by default.
- Checked as the demo viewer: Admin → Bookings → Hours shows "Your calendar" with "No calendar is
  connected" between the email setting and Time off, and the read-only notice.
- Open: packages of sessions (part B item 3) ship as part B2.

