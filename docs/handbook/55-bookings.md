---
title: Bookings
summary: Paid one-to-one sessions (PRD 153, parts A and B). One host's weekly hours and time off in their own time zone; booking types with a length, a price (or free), a meeting link, a buffer, notice, how far ahead and a cut-off for changes; /book and /book/<slug> in the site's design, with the open times in the booker's time zone. Booking takes the settings row's lock, backed by a partial unique index on a live booking's start, so two people never get one slot. Free bookings are confirmed at once; paid ones are an order of the type's own store product (kind `booking`) through the store's embedded Stripe checkout, the slot held 15 minutes like a ticket's seat and confirmed only by Stripe's webhook. A signed link moves or cancels a booking until its cut-off; a paid one cancelled is refunded what was paid, tax included; a refund Stripe never answers is asked for again with the same key, and one it refuses is left to the host, with an email. Emails carry an .ics file and the meeting link. Admin → Bookings has Bookings, Types and Hours tabs; the read-only demo sees real bookers as initials and masked emails. Part B: the host's private calendar address (iCal), read every 15 minutes through the webhooks' address guard and parsed in a worker thread that's ended after 5 seconds, takes its busy times off the open times, leaves out and counts events it can't read, keeps the last good read when a read fails, and is never returned, logged or audited; reminders per type (up to three, to the booker and optionally the host) go from the ticker once per booking version; agent tools list and read bookings, types and availability, and cancel one with an admin's approval.
area: Product
order: 55
---

## What it does

A site sells one-to-one sessions from its own diary. The host (one per site) sets their
**weekly hours** and **time off** in their own time zone in Admin → Bookings → Hours, and adds
**booking types** in Admin → Bookings → Types: a title, a length, a price (0 for free), a
meeting link, time kept clear after each session, the notice needed, how many days ahead it
can be booked, and how many hours before the start the booker can still move or cancel it.

`/book` lists the types; `/book/<slug>` shows a type's open times, grouped by day, in the
booker's time zone (the browser's, changeable in a list), and says the host's. The booker
picks a time and gives a name, an email and an optional note.

- **Free:** confirmed at once, emailed, and the booker lands on the booking's page.
- **Paid:** the time is held for 15 minutes while Stripe's embedded form takes the payment in a
  dialog. Stripe sends the booker to the booking's page, which polls every 3 seconds until
  the webhook has confirmed it.

The booking's page (`/bookings/<signed token>`, the link in every email) shows when it is in
the booker's zone and the host's, the meeting link, the calendar file, Google Calendar's link,
and **Move it** and **Cancel it** until the cut-off. Moving and booking run the same checks;
a paid booking cancelled by the booker or the host is refunded what was paid, tax Stripe
added included. A held booking's page says it's waiting for the payment, with the hold's end;
once Stripe has said the checkout is complete and the webhook hasn't come yet (`confirming` on
`PublicBooking`: the order's `reserved_until` pushed past the 15 minutes), it says the payment
is being confirmed instead.

Admin → Bookings lists upcoming bookings (or past and cancelled ones) in the host's zone, with
the booker, their note, the status and the store order, and cancels one. The tab and the list
are in the URL (`?tab=types|hours`, `?when=past`).

Part B adds three things:

- **The host's calendar.** Hours → Your calendar takes the private address of the host's own
  calendar (Google's "Secret address in iCal format", Outlook's published ICS link), with no
  sign-in to Google or Microsoft. Its busy times come off the open times. The card shows its
  host only (`calendar.google.com/…`), when it was last read, the next busy times, how many of
  its events couldn't be read (their times stay open), and why the last read failed if it did;
  **Read now**, **Replace the address** and **Remove**.
- **Reminders.** Each type picks up to three reminders (from ten minutes to a week before; a new
  type starts with a day and an hour), emailed to the booker with the time, the meeting link and
  the booking's page, and with **Remind me too** to the host's notify address.
- **Agent tools** for bookings, on the registry (see below and [Agent tools](agent-tools)).

Packages of sessions (part B's third item) are left for a follow-up.

The public guide is `docs/public/74-bookings.md`.

## How it works

### Data

`packages/db/src/schema/bookings.ts`, migration `0171_bookings.sql`:

- `booking_settings`: one row (`id = 'default'`): `time_zone` (Europe/London to begin with),
  `weekly` (JSON, weekday `"1"`–`"7"` to ranges of `HH:MM`; Monday to Friday 09:00–17:00 to
  begin with, read through `readBookingWeekly`) and `notify_email`. Booking locks this row
  `for update`.
- `booking_time_off`: whole days (`starts_on`, `ends_on`) in the host's zone, with a note.
- `booking_types`: the type's fields, `status` (`active` or `hidden`), `position`, and
  `product_id` once it has been paid.
- `bookings`: the type, `starts_at`/`ends_at`, `status` (`held`, `confirmed`, `cancelled`,
  `expired`), the booker's name, email, time zone and note, the price at booking, the store
  order and line, `version` (bumped by a move, for the .ics `SEQUENCE`), `cancel_reason`
  (`booker`, `host`, `refunded`, `taken`), `mail_pending`, and for a paid one cancelled
  `refund_state` (`asking`, `retrying`, `refunded` or `manual`), `refund_key` (the Stripe
  idempotency key, kept while Stripe hasn't answered), `refund_tried_at` and `refunded` (what
  Stripe took, for the booker's email). A booker's reason for cancelling is added to the note.
  `bookings_live_start_idx` is a unique index on `starts_at` where the status is `held` or
  `confirmed`.

Part B, migration `0173_bookings-calendar-reminders.sql`:

- `booking_calendar`: one row (`id = 'default'`) when a calendar is connected: `url` (the
  secret address), `busy` (JSON instants, merged, soonest first), `skipped` (how many of its
  events the last good read left out), `synced_at` (the last good
  read), `tried_at` (the last try, read or not, also the ticker's claim), `error` (why the last
  try failed, in words for the host; null when it worked) and `updated_by`.
- `booking_types.reminders` (JSON minutes before the start, furthest first; `[]` sends none)
  and `remind_host`.
- `bookings.reminded`: the minutes of the nearest reminder dealt with for this time, null until
  one is; a move sets it back to null.

### Slots

`bookingSlots` in `packages/contracts/src/bookings.ts` (pure, unit-tested) walks each day from
now to the type's horizon in the host's zone, skips time off, and steps through each range in
`min(30, length)` minutes. A start inside the notice, or that clashes with a live booking
(keeping the larger of the two buffers between them), isn't offered. The busy times are read
once into sorted, merged spans, each widened by that larger buffer (`bookingBusySpans`), and
each start is checked with a binary search (`bookingSpansClash`), so thousands of calendar busy
times don't make the page slow; `bookingClashes` is the same test for one session. Slots are
instants (ISO); the booker's zone only changes how they read (`bookingSlotDays`,
`bookingClock`, `bookingWhenWords`, all in `en-GB` and the given zone).

`GET /api/book/{slug}` works the slots out on every read, so it's rate limited per address
like the booking itself: 120 reads in ten minutes (`bookingPage` in `routes.ts`), then 429
with `Retry-After`. `POST` keeps its own 10.

### The host's calendar

`apps/server/src/modules/bookings/calendar.ts`. `createCalendarReader` reads the address the
way a webhook is sent (`resolveTarget` from `modules/webhooks/address.ts`): `webcal://` is read
as `https://`; plain http, credentials in the address, ports other than 443 and 8443, and
private, loopback, link-local and metadata addresses are refused; the connection is pinned to
the address that was checked; a redirect (three at most) is checked again before it's
followed; the whole read has 10 seconds and 5 MB. Local addresses are allowed only when
`localWebhooksAllowed(env)` is (`WEBHOOKS_ALLOW_LOCAL=on`, not production, on localhost), which
is how the integration test reads its stub. Every failure is a `CalendarError` with words for
the host and a `detail` for the log; neither ever holds the address.

`busyFromCalendar` in `calendar-parse.ts` parses the file with `ical.js` and returns
`{ busy, skipped }`: every event that isn't `CANCELLED` or `TRANSP:TRANSPARENT` is busy; an
all-day event is the whole day in the host's zone; recurring events (`RRULE` with `EXDATE`, and
moved occurrences by `RECURRENCE-ID`) are expanded over the next 190 days; a time in a
`VTIMEZONE` the file defines is read in it, a `TZID` it doesn't define as that IANA zone, and a
floating time in the host's zone. Overlapping blocks merge; 5,000 are kept.

A calendar file is someone else's text, so the parser doesn't trust it:

- **It runs in a worker.** `parseInWorker` (in `calendar.ts`) parses in a `worker_threads`
  worker (`calendar-worker.ts`, built to `dist/calendar-worker.mjs`) with a 256 MB heap. It
  has 10 seconds to start and `calendarLimits.parseMs` (5 seconds) to read; then it's
  terminated and the read fails ("Your calendar took longer than 5 seconds to read…"). Some
  rules (`FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30`) send ical.js into a loop it never leaves; the
  worker keeps that off the server's own thread. From the source (dev and tests) the worker
  registers tsx's loader itself, since a worker doesn't get it from its parent.
- **Rules that can never match are left out before they're walked** (`neverMatches`: no
  `BYMONTH` and `BYMONTHDAY` pair is a real date), and counted.
- **A series starts near the window.** One `RRULE` of `DAILY`, `WEEKLY`, `HOURLY` or
  `MINUTELY` is fast-forwarded by whole cycles of its `INTERVAL` to just before the window
  (`startNear`), so a daily event from 1970 doesn't spend its steps on the past; with a
  `COUNT` (and no `BY…` parts or `RDATE`) the count is cut by the occurrences passed. Moves
  and cancels (`RECURRENCE-ID`) from before where the walk starts still apply.
- **What still can't reach the window is counted, not dropped quietly.** A series that hits
  its caps (20,000 occurrences an event, 200,000 in all) before the window ends, or the
  parser's own 3 seconds, is counted in `skipped`.
- **One bad event doesn't lose the calendar.** An event ical.js throws on is left out and
  counted. A file ical.js refuses whole (a `BYMONTH=13`) is read again event by event, each
  with the file's `VTIMEZONE`s; it fails only when no event reads.
- **Every event is kept by itself.** An event with no `UID` is read as it is; events sharing a
  `UID` are all kept. A moved occurrence goes to the series with its `UID` that started last
  before it, and only to that series (ical.js alone hands every series every move in the
  file).

The card says "N events in your calendar couldn't be read, so their times are still open to
book" when `skipped` isn't 0.

The service (`service.ts`):

- `saveCalendar` (`PUT /api/admin/bookings/calendar`, `{ url }`) reads the address first. One
  that doesn't read is refused (400, with why) and whatever was saved before stays.
- `syncCalendar` reads it again: `POST …/calendar/sync` now, and the minute ticker once
  `tried_at` is 15 minutes old, claimed by updating `tried_at` so two servers don't both read
  it. A read that fails keeps `busy` and `synced_at` and sets `error`; the next good read
  clears it. A read's result is saved only if the address wasn't replaced or removed
  meanwhile. Saving the hours with a new time zone clears `tried_at`, so the next tick reads
  it again: all-day and floating events move with the zone.
- `DELETE …/calendar` removes the row, and its busy times with it.
- `calendarBusy` feeds the busy times to the slots as clashes with no buffer, for booking,
  moving and the booking page, trimmed to the type's horizon.
- A failed read includes the worker being ended: `busy`, `skipped` and `synced_at` stay, and
  `error` says it took too long. The parser is a dep (`parseCalendar`), so a test can give it
  a shorter time. Confirming a booking held while it's paid for doesn't check
  them: a slot isn't taken back because the calendar filled it meanwhile.

The address never leaves the server: `calendarState` returns `bookingCalendarAddress(url)`
(its host and `/…`), and `calendarShown` in `routes.ts` turns even that into "Hidden in the
demo" for a viewer. The three writes have audit rules with `routeDetails: true`, so only what
the route sets is recorded (`booking.calendar_saved`: host and busy count;
`booking.calendar_synced`: busy count and whether it failed; `booking.calendar_removed`:
nothing), never the request body. The log gets the failure's `detail` only.

### Reminders

`remindDue`, from the minute ticker after the pending emails. For each confirmed booking still
to come (within a week), the nearest of its type's reminders whose time has come and that's
nearer than `reminded` is claimed by setting `reminded` (checked against the booking's
`version` and old `reminded`, so two servers never send one) and sent with
`mailReminder`, kind `bookingReminder`, with the idempotency key
`booking-<id>-reminder-<version>-<minutes>`. Reminders whose time came before the booking was
made or last moved are claimed without sending: the confirmation just went. A cancelled booking
gets none (only `confirmed` ones are read). A move bumps `version` and clears `reminded`, so the
new time gets its own and the old time's never go. If sending fails, `reminded` is put back for
the next tick.

The email says how soon it really starts ("in 1 hour", "in 24 hours", worked out when it's
sent, so a late one doesn't say a day when it's an hour), when in the booker's zone, the meeting
link, and to move or cancel it from its page while it still can. With `remind_host` and a notify
address, the host gets one at the same times, in their zone, with the booker's email and note.
The template is `packages/emails/src/templates/booking-reminder.tsx`, on the account emails list
and the email canvas like every kind.

### Booking and the race

`createBookings` in `apps/server/src/modules/bookings/service.ts`. `POST /api/book/{slug}`:

1. Refuses a bot: the hidden `nickname` field filled, or `elapsedMs` under 1.5 s (400).
2. In one transaction, locks `booking_settings` (`for update`), expires lapsed holds, works
   out the open slots again and refuses a start that isn't one (409, "That time has just
   gone…").
3. Free: inserts the booking `confirmed` with `mail_pending = 'confirmed'`.
   Paid: makes a store order of the type's product (kind `booking`) with `reserved_until` 15
   minutes ahead and the booking `held`, then opens Stripe's embedded Checkout Session with
   `returnUrl` set to the booking's page.
4. A unique violation on `bookings_live_start_idx` (23505) also answers 409.

Two people asking for one slot at once queue on the settings row; the second finds it gone.
The integration test races them.

### Paid bookings and the store

Each paid type has one unlisted store product of kind `booking` (one variant whose id is the
type's), made when the type first gets a price and archived when it's free, hidden or deleted.
The store refuses to create, edit, delete, cart, bundle or bump it, and says to use Admin →
Bookings. See [Store](store#bookings).

Stripe's webhook is the only thing that confirms a paid booking: `storeOrderHooks`' `pay()`
calls `OrderWriterDeps.bookings.issue` in its transaction. A held booking is confirmed; one
whose hold lapsed and whose slot someone else took meanwhile is cancelled (`taken`), its line
taken back and the order refunded. A refund that takes back a booking's line cancels it
(`refunded`) in `revokeGrants`.

The server's minute ticker (`tick`, from `apps/server/src/index.ts`) ends Stripe sessions past
their 15 minutes, expires held bookings whose order lapsed so their slots open again, asks
again for refunds Stripe never answered, and sends emails still pending. When Stripe answers that a
session it was asked to end is already complete, the order's `reserved_until` moves a day on,
so the slot stays held until the webhook confirms it.

### Moving and cancelling

The token is `<id>.<HMAC>` (`links.ts`, the same scheme as a ticket's), so nothing is stored
for it and old emails keep working after a move. `GET /api/bookings/{token}/slots` lists the
type's open times less the booking's own. `POST …/move` and `POST …/cancel` take the same lock
and refuse after `changeUntil` (start less the type's `cutoff_hours`). A move updates the
booking in place and bumps `version`. A paid cancellation takes the order line back and asks
Stripe to refund what's left of the order, `total - amount_refunded` less refunds already asked
for, so tax Stripe added comes back too. The key (`booking-cancel-<id>`, or `booking-taken-<id>`)
is saved in `refund_key` in the same transaction as the cancellation, with `refund_state`
`asking`, and the first ask runs once it commits. What happens next depends on Stripe's answer:

- Stripe takes it: `refunded`, and the key goes.
- Nothing is left to refund: `refunded` too, without asking Stripe. `refunded` is then what
  the order has had refunded (confirmed, plus asked for). This is the case when an ask went
  through but the server stopped before its answer was saved, and the refund's webhook came.
- Stripe doesn't answer (a `StripeConnectionError`, after the SDK's own two retries), or
  turns the ask away as one too many (a `StripeRateLimitError`: Stripe doesn't save a 429
  against the key): `retrying`, and the ticker asks again with the same key every 10 minutes
  for 23 hours, inside the life of Stripe's idempotency key. That recovers a refund whose
  answer was lost without paying it twice. Past 23 hours it's `manual`, but only once its
  last ask is two minutes old. An ask still out, on this server or another, may yet be taken,
  and the host would be told to refund it for nothing.
- Stripe answers with an error, or isn't set up: `manual`, the key goes and it's never asked
  again. Stripe replays the answer it gave a key for a day, errors included, and the amount
  is worked out afresh each time, so asking again could only fail. The order's timeline says
  to refund it there, once. A fresh key is never used, as a refund that went through but
  whose answer was lost would then be paid twice.

The order's timeline says "the booking was cancelled from its page" or "by
the host", never the booker's name or reason, because a read-only account reads it and only
`note` events are hidden there. Admin's cancel does the same with `host`.

### Emails

One email kind, `booking` (`packages/emails/src/templates/booking.tsx`): confirmed, moved and
cancelled, in the booker's zone, with the meeting link, a button to the booking's page and the
.ics attached (`calendarFile`; also served at `GET /api/bookings/{token}/ics`). With
`notify_email` set, the host gets a note of each booking, move and cancellation with the
booker's email and note. Emails are claimed from `mail_pending` and retried on the next tick
if they fail; once a session is over its pending email is dropped, bar a paid booking's
cancellation. A paid booking also gets the store's order confirmation.

A cancellation's emails (the booker's and the host's) wait while `refund_state` is `asking`,
so they say what happened to the money. They say "We've refunded £X" only when Stripe took
the refund, with the amount it took. While the refund is still owed they say it's on its way.
The host's note links the order and says either that Stripe couldn't take it yet and it's
being asked again, or that the refund didn't go through and needs doing from Admin → Store →
Orders. A refund that becomes `manual` after the emails went (Stripe answered no on a later
ask, or never answered for 23 hours) gets the host its own "Refund needed" email. A time
taken while it was paid for isn't the host's news, so the host hears of it only when its
refund is owed.

### Admin

`/api/admin/bookings` (list, `?when=upcoming|past`), `/{bookingId}/cancel`, `/types`
(list, create), `/types/{typeId}` (save, delete: refused while it has upcoming bookings),
`/availability` (get, put) and `/time-off` (add, `/{timeOffId}` remove). All sit behind
`requireAdmin`; viewers read and the demo's read-only middleware refuses their writes. Every
write has an audit rule (`booking.type_created`, `booking.type_saved`, `booking.type_deleted`,
`booking.availability_saved`, `booking.time_off_added`, `booking.time_off_removed`,
`booking.cancelled`). Part B adds `/calendar` (get, put, delete) and `/calendar/sync` (post),
audited as `booking.calendar_saved`, `booking.calendar_synced` and `booking.calendar_removed`
with the route's details only.

### Agent tools

`apps/server/src/modules/agent-tools/booking-tools.ts`, admins only, on the registry with its
settings, call log and audit: `list_bookings`, `get_booking`, `list_booking_types` and
`get_booking_availability` read (on by default); `cancel_booking` has `needsApproval`, so it's
off until enabled and every call then waits for an admin's approval, and runs as that admin
through `admin.cancel` (the booker emailed, a paid booking refunded) with `booking.cancelled`
recorded. A viewer reads bookers through `bookingShown`, and the calendar's address as "Hidden
in the demo".

### The demo

`privacy.ts`'s `bookingShown`: unless a booking, its order or its user is the demo's own or a
sample's, a viewer reads the booker's name as initials, their email masked and their note
hidden. The public booking page answers whoever holds the link and has no viewer case. The
calendar card shows a viewer that a calendar is connected, its busy times and when it was read,
with "Hidden in the demo" for its host and no buttons.

### Pages and crawlers

`/book`, `/book/<slug>` and `/bookings/<token>` are app routes (`appPaths` in `seo.ts`,
`reservedPaths` in `site.ts`) served as the noindex app shell. They render inside
`StoreFrame`, so they take the site's header, footer and type.

## Where it lives

- `apps/server/src/modules/bookings/`: `service.ts` (slots, booking, holds, moves, cancels,
  refunds, emails, reminders, the calendar's state and reads, the ticker, admin), `calendar.ts`
  (the guarded reader and the worker that parses), `calendar-parse.ts` (the iCal parser),
  `calendar-worker.ts`, `routes.ts`, `privacy.ts`, `links.ts`, `site.ts`.
- `apps/server/tsdown.config.ts`: the worker is its own entry, `dist/calendar-worker.mjs`.
- `apps/server/src/modules/agent-tools/booking-tools.ts`.
- `packages/contracts/src/bookings.ts`: limits, schemas, slots, words, paths.
- `packages/db/src/schema/bookings.ts`, `packages/db/drizzle/0171_bookings.sql` and
  `0173_bookings-calendar-reminders.sql`.
- `apps/server/src/modules/store/orders.ts` (the `bookings` dep in `pay()`), `store/bundles.ts`
  (`revokeGrants`), `store/cart.ts` and `store/service.ts` (the kind refused).
- `packages/emails/src/templates/booking.tsx` and `booking-reminder.tsx`.
- `apps/web/src/features/bookings/`: `book-list.tsx`, `book-page.tsx`, `booking-page.tsx`,
  `slot-picker.tsx`, `admin/` (the list, types with their reminders, hours, and
  `calendar.tsx`), `queries.ts`, `routes.ts`.
- `apps/server/src/middleware/request-log.ts` (`loggedPath`) and
  `apps/web/src/lib/analytics-core.ts` (`analyticsPath`): a booking's link is logged and
  tracked as `/bookings/:token` and `/api/bookings/:token/…`.
- Tests: `apps/server/tests/unit/bookings.test.ts` (slots, zones, DST, the spans against
  `bookingClashes`, 5,000 busy times),
  `apps/server/tests/unit/booking-paths.test.ts` (the link kept out of the log),
  `apps/server/tests/integration/bookings.test.ts` (the race, holds, webhook, moves, refunds,
  admin), `apps/server/tests/unit/booking-calendar.test.ts` (the parser, recurrence across a
  clock change, the guarded reader against a stub, and the files under
  `tests/fixtures/calendars/`: rules that never match, the worker ended, series from 1970, bad
  events, shared and missing UIDs), `apps/server/tests/integration/bookings-calendar.test.ts`
  (the calendar end to end against a local stub, events left out, a read ended, the page's
  rate limit, reminders, the agent tools), the demo sweep
  in `demo-privacy.test.ts`, and `apps/web/tests/e2e/bookings.spec.ts`.

## Change it

### Change how slots are laid out

`bookingSlots` in contracts. The step is `min(30, length)`; change it there and the unit test's
expectations. The server and the page both read slots from the server, so nothing else moves.

### Give the host more than one schedule

Part A has one settings row. More hosts means a host id on types, settings, time off and
bookings, and the lock and the unique index per host.

### Read the calendar more or less often

`calendarLimits.everyMinutes` in `calendar.ts` (the card says it, from `everyMinutes` in the
state). The ticker runs every minute, so anything from a minute up works.

### Offer other reminder times

`bookingReminderChoices` in contracts are the boxes the type dialog shows; the API takes any
minutes between `bookingLimits.reminderMin` and `reminderMax`, three at most. A type saved with
another time through the API shows it as a box too.

### Add a field to the booking form

Add it to `bookingCreateInputSchema`, the `bookings` table (a migration), the form in
`book-page.tsx`, the host's email in `service.ts` and `bookingShown` if it can hold anything
personal.

## Rules

- Only Stripe's webhook confirms a paid booking; no route marks one paid.
- Booking, moving and cancelling take the settings row's lock; the partial unique index stays.
- Times are stored and sent as instants; zones only change how they read.
- A booking type's product is changed from Admin → Bookings only.
- Every admin write has an audit rule.
- The demo account never reads a real booker's name, email or note, on Admin → Bookings or
  on the order's timeline.
- A booking's link never reaches the request log or analytics.
- An email says refunded only for an amount Stripe took.
- A cancellation's emails wait for its refund's first answer.
- A refund is asked again only while Stripe hasn't answered, and only with the same key.
- The calendar's address never leaves the server: no response, log line, audit entry or
  analytics event holds it. Only its host is shown, and not that to a viewer.
- The calendar is read only through the address guard; tests read a local stub, never a real
  calendar.
- A failed read keeps the last good busy times.
- A calendar file is parsed only in the worker, which is ended after `parseMs`; nothing in it
  can hold the server's thread.
- A reminder goes once per booking and time; none for a cancelled booking.

## Check it

```bash
cd apps/server
pnpm -s tsx --test tests/unit/bookings.test.ts tests/unit/booking-paths.test.ts tests/unit/booking-calendar.test.ts
TEST_DATABASE_URL=… pnpm -s tsx --test --test-concurrency=1 tests/integration/bookings.test.ts tests/integration/bookings-calendar.test.ts tests/integration/demo-privacy.test.ts
cd ../web
pnpm exec playwright test tests/e2e/bookings.spec.ts
```
