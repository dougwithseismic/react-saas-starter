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

### Part B2 built: packages of sessions (item 3)

- Migration `0176_booking-packages`: `booking_packages` (type restricted, so a type a package
  sells can't be deleted) and `booking_credits` (one per package bought: `pending` while its
  checkout is open, `active` once paid, `refunded`, or `lapsed`), plus `bookings.credit_id`
  and `bookings.credit_back`.
- A package is an unlisted store product of kind `booking` whose variant id is the package's,
  bought signed in through the store's embedded checkout. Only Stripe's webhook turns its
  credit on (`orderSide.issue` → `issueCredits`); the ticker lapses one whose checkout closed
  unpaid, and a late payment still turns it on.
- A session booked from a credit skips checkout and is spent by one conditional update
  (`used + 1` where the credit is the booker's, of the type, active, with one left and not run
  out) inside the booking's settings lock. The integration test races two bookings for the
  last session: one 200, one 409.
- Cancelling (booker within the cut-off, or host) gives the session back if the credit is
  still active and hasn't run out, and records `credit_back`; a move keeps it. A full refund (`revokeGrants`) sets
  the credit `refunded` and voids what was left; booked sessions stay booked.
- Admin → Bookings → Packages: name, type (locked once bought), sessions, price, optional days
  from purchase, on sale. Only paid types have packages, and a type a package sells can't be
  made free. A package with any purchase, lapsed ones too, can only be switched off. Its buyers list has + and
  − per buyer (`booking.credits_adjusted`, audited with `change`, `before` and `left`, never the
  buyer).
- Buyer: a package email (with the host told), Account → Orders → Packages with what's left
  and **Book a session**, and the type's page booking from the package with nothing to pay.
- Agent tools: `list_bookings` and `get_booking` carry `creditId`, `packageTitle` and
  `creditBack`; new read-only `list_booking_packages` (packages, or one's buyers). No webhook
  events (part B added none for bookings).
- Demo: buyers through `creditShown` (initials, masked emails), the Packages tab's controls off
  with the read-only title.

### Part B2 in production (2026-12-10, 5711ffe0a, #343)

- Migration 0176_booking-packages. A package sells several sessions of one paid type; credits are
  issued only by the paid order's webhook (one per order line, replays grant nothing), spent under
  a row lock so two bookings never take the last one, and given back on cancel only while the
  package hasn't run out. A full refund voids what's left; booked sessions stay for the host.
- Review fixes before merge: no give-back to an expired package (emails and the booking page say
  so only when it happens), no admin adjustments on an expired one, the package routes' middleware
  no longer catches a type whose address is `packages`, `processing` orders show as being paid for
  in Account, no packages for free types (and a sold type can't be made free), and any purchase,
  lapsed ones included, blocks deleting a package.
- Checked as the demo viewer: Admin → Bookings → Packages shows the empty state and New package
  disabled with the read-only title; `/api/book` answers 200.
- With B2, every part of PRD 153 is live. Open: a package covers one type (handbook 55 sketches
  several).

