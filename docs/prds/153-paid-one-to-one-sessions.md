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
