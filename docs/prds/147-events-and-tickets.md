# PRD 147: Events and tickets

## Goal

The user, 2026-12-09:

- "I think events, maybe we should want to actually do more of a Ticket Tailor/Eventbrite thing
  instead of it being in community. Maybe it can be in community, I don't know. Maybe it
  shouldn't be. Maybe we just need to overhaul it."
- "I want to make it really easy so that we can sell events... It's going to have a venue or
  online links, all of this content, whatever. They might have a booking page as well, like an
  events page, so it's not really inside community, but community does have this events thing."
- "I want to enable a real events business to be able to run with tickets and whatnot, with
  ticketing tiers, discounting, etc."

Where things stand on 2026-12-09:

- **Events live inside community spaces** (PRD 102 parts B and E, PRD 118 part C,
  [Community](../handbook/45-community.md#events)):
  - every event belongs to a space (`community_events.space_id` is required) and only that space's
    members see it, at `/community/events`;
  - members answer going, maybe or can't go, with a capacity and a waitlist;
  - an online event has a meeting link shown 15 minutes before, or a live room with a stream,
    chat and Q&A;
  - events repeat weekly or monthly, send reminders, give calendar files and a private feed, and
    a recording can become a course lesson.
- **Nothing can be sold for an event.** A stranger can't see one, register or buy a ticket.
- **The store already sells things** ([Store](../handbook/39-store.md)): products of several kinds
  (physical, digital, bundle, course, page) through one cart and Stripe's embedded checkout.
  Only the webhook marks an order paid or refunded. The store also has orders, refunds, discount
  codes, payment plans, an order bump and affiliate commissions on each paid line.

Done means a real events business can run on the site:
- publish an event page (a venue or an online link, and everything a buyer wants to know);
- sell ticket tiers with discounts through the site's own checkout;
- get people in at the door;
- follow up afterwards.

It runs on its own domain and in its own design, with no per-ticket platform fee, and attendees
flow into the newsletter, community and courses.

## Locked decisions

### Where events live
- **One events system, not two.** Events become their own part of the product: **Admin → Events**
  in the admin nav, and a public events page at `/events`. A community event is an event whose
  audience is a space's members. It is not a separate feature. The user asked whether events
  belong in community; the answer is both:
  - one event model and one editor;
  - one page per event;
  - **who it's for** chosen per event:
    - **Anyone**: listed on `/events`, free registration or tickets;
    - **Unlisted**: only people with the link;
    - **Members of a space**: today's community event, shown in that space's calendar with
      going, maybe and can't go.
- **Everything community events do keeps working**, and works for every event:
  - the live room, recurring series, reminders, calendar files and the feed;
  - replays as lessons, levels points and the automation trigger "Attends an event".
  - Existing community events become events whose audience is their space, with no change for
    members.
  - `/community/events` stays as the space view of the same events.
- **Tickets are store products.** A ticketed event sells through the store's cart and Stripe's
  embedded checkout as a new product kind, `ticket`, one variant per ticket tier. That gives it,
  with nothing rebuilt:
  - orders, refunds, the webhook as the only writer of payment;
  - discount codes, payment plans, the order bump;
  - affiliate commissions, analytics and tax.
  - A ticket is the order line's grant, like a course's enrolment.
- **No platform fee.** The site pays Stripe's fee and nothing else. That is the line against
  Eventbrite and its peers.

### The event
- **What an event has:**
  - a title, a cover, a rich description, and a short summary for cards and sharing;
  - when it starts and ends, in its own time zone (with "doors open" optional);
  - **where**:
    - a venue: name, address, a map link, directions and accessibility notes;
    - online: a link hidden until you have a ticket or registration;
    - or both (hybrid);
  - hosts or speakers, each with a photo, name and line;
  - an agenda;
  - FAQs;
  - a refund policy in plain words;
  - its category and tags.
- **An event's page** at `/events/<slug>`:
  - server-rendered, in the site's design;
  - designed once in the site editor like a store product page, with Event structured data
    (schema.org `Event` with `offers`) for Google's event results;
  - in the sitemap and site search;
  - a share image;
  - "Add to calendar".
- **The events page** `/events`:
  - upcoming events as cards, with filters by category, online or in person, and month;
  - past events below;
  - a page in the editor with Event card, Event list and Event details blocks, so an events
    business can make it its home page.
- **Free events** take a registration: name and email (and the event's questions).
  - No account is needed.
  - The confirmation email carries the ticket and the calendar file.
  - Registering with the newsletter box ticked subscribes them (double opt-in as today).

### Tickets (part B)
- **Ticket tiers:**
  - a name, a price (or free), a description;
  - a capacity per tier and one for the event;
  - a sale window (opens/closes: early bird is a tier that closes on a date or after N sold);
  - min and max per order;
  - hidden tiers that only an **access code** reveals;
  - **pay what you want** with a minimum.
- **Discounts** are store discount codes that can be limited to events or tiers.
  - A **group discount** applies on its own: a percentage off from N tickets in one order.
- **Attendees:**
  - each ticket names a person (the buyer by default, others named at checkout or later from the
    ticket email);
  - the event's questions are asked per order or per ticket;
  - a ticket can be transferred to someone else until the event starts, if the event allows it.
- **The ticket:**
  - an email per attendee with a QR code;
  - a ticket page at a signed link (no account needed);
  - the venue or link and the calendar file;
  - tickets also in Account → Orders for signed-in buyers.
- **Members' tiers.** A tier can be for members only (of a space, a plan or a course), so a
  community gets a members' price or a free seat at a public event.
- **Approval tickets.** A tier can need the host's yes: the card is authorised at checkout and
  only captured on approval (declined or not answered in 7 days, the hold is released).
- **Who pays the fee.** The site absorbs Stripe's fee by default, or passes a booking fee to the
  buyer (a fixed amount, a percentage, or both), shown on the event page before checkout.
- **Several tickets, named later.** One order can buy many tickets; the buyer names each
  attendee at checkout or later from the ticket email, and each attendee can fix their own name
  and answers from their ticket page without an account.
- **Sold out** offers the waitlist.
  - A freed ticket is offered to the next person for 24 hours with a reserved checkout link.
- **Refunds and cancellation:**
  - a refund in Admin → Store → Orders voids its tickets;
  - cancelling an event offers "refund everyone" (through Stripe) and emails each attendee;
  - buyers can cancel themselves only when the event's policy allows it, before its cut-off.
- **Stock is held at checkout**, so two buyers can't take the last ticket:
  - a ticket reserved for 15 minutes while the checkout is open;
  - released when it lapses;
  - checked again by the webhook, which refunds the order if the event filled in the meantime.

### Running it (part C)
- **Check-in:**
  - a door page for staff (an admin role or a "door staff" invite link per event) that scans QR
    codes with the phone camera;
  - search by name as a fallback;
  - each ticket admitted once, with live counts;
  - it keeps working through a dropped connection and syncs after.
- **At the door:**
  - sell a ticket on the door page (cash or card, recorded as a door sale), which the store keeps
    as a paid order.
- **Attendees:**
  - the list with tier, answers and check-in, filtered and exported as CSV;
  - email attendees of the whole event or a tier, through the newsletter's sending;
  - reminders 1 day and 1 hour before, with the venue or link.
- **After it:**
  - a thank-you email with the replay, a feedback question and what's next;
  - attendees can be tagged, added to a segment or started on an automation:
    - new triggers "Buys a ticket" and "Checks in";
    - "Attends an event" fires on check-in for ticketed events.
- **Reports** per event and across events:
  - tickets sold by tier and day, revenue, discount use, where buyers came from (UTM and
    referrer);
  - the check-in rate and no-shows.
- **Receipts and invoices** for each order, with the buyer's company and VAT number when given
  (the store's tax settings decide the VAT).
  - Agents get event tools (create, publish, read sales and attendees).

### Receipts, reports and agent tools (part C3, locked 2026-12-10)
- **Built on the store, for every order.** The store already sends a receipt (the "Order #N
  confirmed" email); it had no invoice. Invoices are the store's, for any paid order of one
  payment (tickets, products, door sales), not a ticket-only copy.
  - One page per order at a signed link, `/invoices/<token>`: the seller, the buyer, the lines,
    discount, shipping, tax and total, paid on what date and how, and any refund under it. It's
    HTML with a Print button (the browser saves it as a PDF); there's no PDF library to add.
  - Linked from the confirmation email, Account → Orders and Admin → Store → Orders.
  - Its number is given when it's first opened (`INV-0001`, one sequence, never reused), with the
    seller's details as they were then, so a later settings change doesn't rewrite it. Its date is
    the day it was issued and its date of supply the day it was paid.
  - Orders on a plan or in instalments keep Stripe's invoices, one per payment, as now. Pending
    and expired orders have none. Free tickets have no order, so no invoice.
  - Credit notes are parked: a refund shows on the invoice, which isn't reissued.
- **The seller** is new store settings: a legal name, an address, a VAT (tax) number and a note
  printed at the foot (for reverse-charge or payment wording). Without a name the site's name is
  used.
- **The buyer's company and VAT number** come from Stripe's checkout: a store setting, "Ask for a
  company and VAT number", turns on Stripe's tax ID collection for one-off payments (off by
  default, so existing checkouts don't change). The webhook keeps the business name, the tax ID
  and the billing address on the order. An admin can correct the company, VAT number and address
  on an invoice (for a door sale, say), audited; the invoice shows it was amended.
- **The VAT is the store's tax settings'.** With Stripe Tax, the invoice shows the tax Stripe
  charged (included in the prices or added); titled "VAT invoice" when the seller has a VAT
  number and tax was charged. With tax off it shows no tax. No reverse-charge wording is worked
  out (Stripe's reason isn't in the webhook): the seller's note can say it.
- **Where buyers came from.** Ticket checkout records the same attribution as the store's (the
  visitor, consented click IDs, the page), plus this visit's referrer and UTM tags, which the
  browser already keeps for overlay rules (as forms send them). The store's checkout records the
  visit too. An order's source is its UTM source, else its referrer's source, else the visitor's
  first touch, else direct.
- **Reports:**
  - a Report tab on each event: tickets sold by tier and by day, revenue (what buyers paid for
    tickets and fees, less refunds), discount codes and the group discount with tickets and money
    off, sources (orders, tickets, revenue), door sales, and the check-in rate with no-shows
    (valid tickets not let in once the event has ended);
  - across events: Admin → Analytics → Events, in the house 7/30/90-day windows, with the same
    sections over the window and a row per event linking to its Report tab;
  - a CSV of an event's report; the demo viewer sees the numbers but no buyer.
- **Agent tools** live in `agent-tools/event-tools.ts`: `create_event` (a draft, never published),
  `publish_event`, `get_event_report` and `list_event_attendees`. The writers are off by default
  and go through Off / Approval / On like every other; the readers mask people for the demo
  viewer.

### Not now (parked)
- Reserved seating plans.
- Apple and Google Wallet passes: table stakes at Ticket Tailor, Luma, Tito and pretix, so the
  first follow-up after part C. They need an Apple Pass Type ID certificate and a Google Wallet
  issuer account (Needs you).
- Timeslot booking.
- An embeddable widget for other sites.
- Selling tickets for other organisers (a marketplace).
- Multiple currencies.

## Parts

- **Part A: events of their own.**
  - the event model with audience (anyone, unlisted, members of a space);
  - the venue/online/hybrid fields;
  - Admin → Events (built on the Pages list and grid);
  - the editor for an event;
  - `/events` and `/events/<slug>` in the site's design with the editor blocks, structured data,
    sitemap and search;
  - free registration without an account, with the confirmation email and calendar file;
  - moving every community event over unchanged;
  - sample events, the handbook, the public doc and the changelog.
- **Part B: tickets.**
  - the `ticket` product kind with tiers;
  - capacity, sale windows, access codes, pay what you want, min/max;
  - per-attendee details and questions;
  - checkout holds;
  - ticket emails and pages with QR;
  - waitlist offers;
  - discount codes limited to events and tiers, and the group discount;
  - members' tiers, approval tickets, the booking fee and attendees named later;
  - transfers, self-serve cancellation and refund everyone.
- **Part C: running it.**
  - the door page with QR scanning offline and door sales;
  - the attendee list and export;
  - messaging and reminders;
  - after-event email;
  - automation triggers;
  - receipts and VAT invoices;
  - reports and agent tools.

## Market

See `docs/MARKET.md`, "Events and ticketing (scanned 2026-12-09)". In short: on a $50 ticket a
buyer pays about $5.09 in fees on Eventbrite, $3.79 on Humanitix and $4.25 on Luma's free plan;
on the site's own checkout they pay only Stripe's $1.75, and the money lands in the organiser's
Stripe at purchase rather than after the event. Per-attendee questions, offline scanning, Wallet
passes, the waitlist, transfers and VAT invoices are what make a ticketing tool credible.

## Implementation notes

### Part A (LIVE 2026-12-09, 59a93564c, #314)

- Migration `0157_events`: `community_events` gains an audience (anyone, unlisted, a space's members), a slug and the page parts (agenda, hosts, FAQ, getting there, accessibility, refund policy). Community events carry on as the space view.
- Admin → Events lists every event (upcoming, past, drafts, by audience); each is edited on its own page. `/events` and `/events/<slug>` are server-rendered from the site editor's Event list, Event details and Event card blocks.
- Free registration without an account: places, a waitlist that promotes on cancel, a confirmation with the calendar file, a signed link to see or cancel the place, reminders, and the newsletter's double opt-in. A member's registration links to their account only with a verified email.
- Production: the site patch added the two pages and the sample workshop and meetup, and replaced five untouched template pages. `/events` lists both samples; Admin → Events lists 11 (nine weekly office hours and the two samples).
- Fixed at merge: the community events view hid an event's `address` from the read-only demo but not the new `venue` block (its name, address, map link, directions and accessibility); the demo-privacy sweep caught it on the merged tree and the venue is now masked like the address.
- Open: the two sample events read "Hidden in the demo" to the demo viewer in Admin → Events (they aren't in the sample allowlist), and handbook page 52 is shared with short links.

### Part B1 (LIVE 2026-12-09, 1b6284282, #321)

- Ticket kinds per event for anyone (price, places, sales dates), set in Admin → Events → Tickets;
  paid ones go through the store's Stripe checkout (`store_products.event_id`), free ones register
  as before. Each person gets a ticket email and a ticket page with a QR code for the door.
- Migration `0162_tickets.sql` (`event_ticket_tiers`, `event_tickets`, `store_products.event_id`);
  regenerated from 0161 after PRD 148 B1 took that number, same SQL.
- On a phone the event editor's tabs sit on their own row: main's Share button had pushed the top
  bar 29px past 390px once both landed.
- Gates on the merge with #324: web unit 1648, e2e 137 passed (events, community-events,
  store-checkout, store-orders, the email specs, admin, page-folders); the tickets session's full
  server suite on the same base 1699/1700 (one timing race in `support-data.test.ts`, passing alone).
- Production: the sample workshop's Tickets tab reads "No tickets: the event takes free
  registrations", with no sideways scroll; no tickets are made in production by the lead.
- Next (as planned then): part B2 (the "Left for B2" list in #321, seams in `docs/handbook/52-events.md`), then C.

### Part B2a (LIVE 2026-12-09, c2a533b6d, #326)

- Discount codes scoped to an event or some of its tiers (`store_discounts.event_id`, `tier_ids`;
  Works on in Admin → Store → Discounts), a group discount, a booking fee (fixed and/or percent),
  questions per order or per ticket, names given later, all in Ticket options under an event's
  tickets (`event_ticket_settings`; `event_tickets.fee`, `answers`, `discount_code`, `version`).
- `priceTickets` in contracts prices on the event page and the server: the better of a code and
  the group discount (only paid tickets count towards its minimum); an amount off shared by price;
  no fee on a ticket that comes to nothing (the waived fee goes into the coupon, so Stripe's lines
  minus the coupon equal the server's total). A paid order gets a one-use coupon
  `ticket-order-<order id>`.
- The ticket page (token-addressed): `PATCH /api/tickets/<token>`, `POST …/transfer` (the version
  moves on, so the old link 410s, and the ticket gets a new door code), `POST …/cancel` (the price
  paid for that ticket, not the fee, refunded at Stripe with key `ticket-cancel-<id>`), all until
  the event starts or the cut-off.
- Review on the merge (money, refunds, token endpoints) found three to fix, all fixed in 687249ca8:
  a code's usage limit didn't count checkouts being paid for (two buyers could take a 1-use code);
  the buyer's completion page signed the current version, so after passing a ticket on they could
  still open, cancel or pass on the new holder's ticket; the door code didn't change on transfer.
  Also fixed: free tickets counted towards the group discount, the fee/handbook mismatch, a
  holder's cancel that would void the order's other tickets is held back with a note.
- Re-review found the new rate limits keyed on the ticket id before the link was checked, so an
  old holder's dead link could spend the new holder's budget; fixed by the lead in c2a533b6d's
  merge: per-link budgets keyed on the whole token, and an address gets 60 changes per ten
  minutes and 10 transfers an hour, enough for a group booking.
- Left as is: an order still settling (`processing`) isn't counted against a code's limit; the
  cancel note reads "refunding" before Stripe answers, so a crash in between leaves it to a person;
  cancel and the refund webhook lock ticket and order in opposite orders, so Postgres can abort one
  (the cancel 500s or Stripe retries).
- Gates on the merge: web unit 1650, e2e 127 (events, community-events, store-checkout,
  store-orders, store-admin, store-bundles, event-room), 36 ticket/store/event/docs/audit server
  files; the tickets session's full server suite 1717/1717.
- Production (server and web live 21:45Z, site patch dry run 0 to add, 0 to replace): as the demo
  viewer, every event's `/api/admin/events/{id}/tickets` returns the new `settings` and `codes`
  (migration 0164 applied); the sample workshop's Tickets tab still reads "No tickets: the event
  takes free registrations" with no sideways scroll (Ticket options shows once an event has
  tickets); a malformed ticket link answers 400. No tickets were made in production by the lead.

### Part B2b (LIVE 2026-12-10, 18b160c3d, #329)

- Verified in production as the demo viewer: every event's tickets answer with `requests`,
  `waitlist`, `memberChoices` and `refundable`; the Tickets tab fits a 375px phone. Site patch dry
  run: 0 to add, 0 to replace. Production has no Stripe keys, so paid and approval tickets are
  exercised only by the tests and the local screenshots.
- Fixed at the merge, from the review: members-of-a-space tiers now work on the real server
  (`index.ts` built its own events service without `opensSpace`; one factory,
  `createPublicEvents`, now builds it everywhere, with a test that goes through the production
  path); an approved payment Stripe hasn't confirmed stays on the host's list as "Charging" and,
  after 30 minutes, says which webhook events are missing (only the webhook pays the order);
  approve and the webhook lock the event row and refuse a cancelled event; approve checks the
  places still fit before capturing; each approve gets its own capture key; 0166 marks tickets on
  already-cancelled events as told, so the first tick doesn't email them again.
- Open: the cancel request does its Stripe releases and refunds inline (a very large event could
  outlast the proxy's timeout; Refund everyone recovers); a paid request waiting on the host shows
  its order as `processing`.


- Migration `0166_ticket-approvals`: `event_ticket_tiers.members` (a space, plans or a course)
  and `approval`; `event_tickets.request_id`, `approval_until`, `cancel_told_at` and the
  `pending` status; `event_ticket_waitlist` (one open place per email per event).
- Members' tiers: shown to everyone with whose they are, bought only by a signed-in member
  (403 otherwise); space membership is the community's own read rule, plans are a paywall's,
  courses an enrolment. A rule naming a space or course that isn't there can't be saved.
- Approval: requests are bought on their own. Free ones are `pending` at once; paid ones use
  manual capture, so the completed session leaves the order `processing` and its tickets
  `pending`. Approve captures (`ticket-approve-<order>`), decline and the 7-day lapse release
  (`cancelPayment`); `payment_intent.succeeded`/`.canceled` reach the store's session listener
  through `sessionForPayment`, only for a store order's manual-capture payment.
- Waitlist: joined when sold out (needs email), the first in line offered a public tier with no
  code, members' rule or minimum above one for 24 hours, held for them, by a signed `?offer=` link that buys one
  ticket or passes it on; the tick lapses offers, closes the lines of ended or cancelled events
  and offers freed places.
- Cancel: the community cancel (one date or the rest of a series) releases requests, closes the
  waitlist, emails holders once (`cancel_told_at`, the tick catches a crash) and, with
  `refundTickets=true`, refunds every paid order in full; **Refund everyone** does the same
  later, keyed `event-cancelled-<order>-<refunded or on its way>`. A checkout still open as it's
  cancelled issues nothing (a held card is released, a paid one refunded), and a payment taken
  after its request ended is refunded in full (`ticket-unissued-<order>`).
- B2a's three leftovers fixed: a `processing` order counts against a code's limit; the cancel
  note reads "asking Stripe to refund it"; cancel locks the order before the ticket, as the
  refund webhook does.
- Demo: the Tickets tab's requests and waitlist mask a real person's name and email (the
  demo-privacy sweep covers both).

### Part C1 (in review)

- Migration `0168_ticket-door`: `event_tickets.checked_in_at`, `checked_in_by` (an admin),
  `checked_in_name` (who let them in), `check_in_key`, an `(event_id, updated_at)` index;
  `event_ticket_settings.door_version`; `store_orders.door_payment` (`cash` or `card`).
- The door page `/door/<event id>` for an admin, or a door staff link signed over the event and
  `door_version` (a new link or turning it off shuts the old one, and an old link never comes
  back). The demo opens it masked and can't admit, sell or read the staff link.
- QR check-in from the phone's camera (`BarcodeDetector`, else `jsqr`), matched on the phone by
  the SHA-256 of the ticket link's token; search by name or door code. Each ticket admitted
  once by a conditional update, a scan's key making a re-send the same scan; a second phone is
  told when and by whom; undo.
- Offline: the last read and the queued scans are kept in `localStorage` per door (7 days),
  sent in order when the server answers; differences come back as notices. Reads every 5
  seconds since the last (2 minutes of overlap), all of them every 2 minutes and on reconnect.
  No service worker: a phone must open the page online once.
- Door sales: one tier, a phone-made uuid as the order id (idempotent), the event row held and
  places checked as checkout does, sales dates and access codes ignored; a paid order with
  `door_payment`, no Stripe, no fee or tax, tickets let in at once (or not) and emailed when an
  email is given. Admin → Store → Orders shows it as paid at the door with no Stripe refund.
  No `order.paid` app event (automation triggers are C2).
- The People tab: filters (name, email or door code, tier, who's in) in the address, check-in
  time and who let them in, door-sale badges, the Door card, and the CSV at
  `/api/admin/community/events/<id>/attendees.csv` (a people export, refused to the demo).
- A checked-in ticket can't be edited, passed on or cancelled by its holder.


**Part C1 in production (2026-12-10, 829e5b637, #332):** deployed at 01:56Z with migration
0168_ticket-door (journal idx 167; 0167 was left free for PRD 150), site patch 0/0. Rebased onto
the copy follow-up (#330, a97e0f551) at merge; on the combined base the gates passed (lint, types,
web unit 1660, build, community-events and event-door e2e 20/20, event, ticket, demo-privacy and
audit server suites 24/24), and the session's full e2e on the earlier base passed 2116/2116. As
the demo viewer: the door page renders read-only with its notice, `GET /api/door/<id>` answers
`access: viewer`, `sells: false`, and the staff link answers 403. Open: the overflow guard on a
door sale has no test (the fixture's event has too few places). Next: C2 (messages, reminders,
the after-event email, automation triggers), then C3 (receipts and VAT invoices, reports, agent
tools).

### Part C2

- Migration `0170_event-messages`: `event_messages`, `event_message_deliveries`,
  `event_message_stops`, `event_feedback`, `event_ticket_notices`; `event_tickets.issued_at`
  (when it became valid), `check_in_recorded_at` (when the server took the scan) and
  `buyer_user_id` (the account signed in when it was bought). PRD 151 merged first, so it sits at
  journal idx 170, after `0171_checkout-recovery` (idx 169), with a later `when`; its snapshot
  chains on 0171's.
- Messages to attendees: People → **Email attendees** makes a draft that opens as itself on the
  email canvas, full window (`/admin/events/<id>/messages/<id>`), saved as it's made with
  compare-and-set. **Who gets it** in its right panel: tiers (none is everyone, free
  registrations too) and who was or wasn't let in, counted as it changes. Send asks with the
  count, goes once through the newsletter's provider, batches and pause, from its sender, with
  `List-Unsubscribe` one-click and a link (`/email/events`) that stops that event's messages;
  suppressed and stopped addresses are skipped, refusals tried twice more, then failed. A sent
  message shows its results. No sample content and no settings forms.
- Ticket holders get a reminder a day and an hour before (QR codes at a venue, the ticket
  page's link online) and a new time when the start moves, once per address, as the `ticket`
  account email; a member who also RSVP'd gets the community's reminder only.
- Two hours after it ends, `eventFollowUp` (a new account kind, so it opens on the canvas in
  Admin → Emails): thanks for coming (or joining), or a sorry we missed you to a ticket holder
  the door didn't let in; the replay or the event's page; up to three events coming up; "How was
  it?" as five signed links to `/feedback/<token>?score=n`, which shows the score chosen, keeps it
  on a click and takes a comment. People shows the average, the spread and the comments, and each attendee's.
- Automations: "Buys a ticket" and "Checks in" (an event or any), read from `issued_at` and
  `check_in_recorded_at`; "Attends an event" fires on check-in for ticketed events, and at the
  end for a ticketed event nobody was let in at. A ticket's address starts someone only when
  it's confirmed (the buying account's verified email, the paid order's Stripe email, or let in
  at the door).
- Not built: a "tag attendees" button. Tagging, segments and automations come from the two
  triggers with an automation's tag step, so the button would only repeat them.
- Fixed in review:
  - A paused newsletter now stops event messages. The tick read only the newsletter's block
    (provider, domain, address), never its pause, so a message went out while sending was paused
    for complaints. It now reads the pause and the warm-up's daily cap, which event messages
    share with broadcasts and welcome emails (`sentTodayFromSender`, `warmupLeftToday`); a first
    send starts the warm-up's days.
  - "Buys a ticket" no longer trusts any account with the holder's address. Anyone, signed out,
    could take a free ticket for a member's verified email and start them. Now only the verified
    email of the account that bought it counts (`buyer_user_id` for a free ticket taken signed
    in, or the paid order's `user_id`); other holders start "Checks in" at the door.
  - The feedback page no longer keeps the link's score as it opens. Mail scanners open every
    link, so the last one opened set the score. It shows that score chosen and keeps it only on
    a click (it, another, or **Send my score** with the comment).
  - The one-click stop isn't rate-limited any more (mail providers post them from a few shared
    addresses, often at once after a big send). The stop page's button still is.
  - Deleting a draft checks it's still a draft in the DELETE itself, so a send in between isn't
    cascaded away.
  - Cancelling an event mid-send stops the rest: unclaimed deliveries are skipped with "the event
    was cancelled", and a cancelled event's deliveries aren't claimed.
  - The provider's idempotency key is a sha256 of the batch's sorted delivery ids, not its first
    255 characters, so a batch tried again with others in it isn't refused as a repeat.
  - The migration no longer backfills `issued_at` and `check_in_recorded_at`: nothing reads the
    old rows' values (the triggers' cursors start at their first run, after the migration), and it
    rewrote every valid ticket under the ADD COLUMN lock.
  - New tests (`event-messages-sending.test.ts`): the pause and the warm-up cap, a stranger's free
    ticket for a member's address, two sends at once, a claim left past its lease, a batch tried
    again under its own key, a delete racing a send, a cancellation mid-send, a ticket refunded
    before its reminder, and the demo calling test and send.

**Part C2 in production (2026-12-10, 641991763, #335):** merged with migration
0170_event-messages at journal idx 170. The same push renamed 0168_ticket-door, 0169_license-keys
and 0171_checkout-recovery to 0167, 0168 and 0169. Each migration's number now matches its place
in the journal, so drizzle-kit diffs against the right snapshot. A database at main's 170
migrations applied only 0170. Gates on the merged head:
- lint, types, web unit 1670, build;
- e2e 46 (event-messages, automation-flows, store-recovery);
- server integration 319/319 on a fresh database;
- server unit 1428/1428.

Checked live as the demo viewer: an event's People tab shows "Messages to attendees" with no
Email attendees button, and "After an event" opens on the canvas in Admin → Emails. Found while
checking:
- the account-email canvas drew a button's `{{title}}` raw, on the ticket email too; fixed
  separately;
- the canvas's Message block doesn't draw the server-built blocks (the "How was it?" scores,
  the ticket QR codes); logged as a UX row;
- C1 and C2 had no changelog entries; added in bff3afa32.

Next: C3 (receipts and VAT invoices, reports, agent tools).

**Part C3 built (2026-12-10, branch `claude/147c3-reports`):** migration 0173_store-invoices
at journal idx 173, after 0171_bookings and 152A's 0172_agent-jobs. Built as locked above:
- invoices on the store for every order of one payment, at `/invoices/<token>`, numbered when
  first opened, with the seller's settings, Stripe's tax ID collection behind a store setting,
  and an admin's audited correction of the buyer's details;
- each ticket's and order's visit (referrer host and UTM tags) beside the store's attribution;
- the event's Report tab with its CSV, and Admin → Analytics → Events;
- `create_event`, `publish_event`, `get_event_report` and `list_event_attendees` in
  `agent-tools/event-tools.ts`.

Not built: credit notes (a refund shows on the invoice), reverse-charge wording worked out from
Stripe, and reports of free registrations without tickets or of members' answers to a space's
event: the report counts tickets, and a space's event has no Report tab.

### Part C3 in production (2026-12-10, b66386ee0, #339)

- Migration `0173_store-invoices`, journal idx 173 after `0172_agent-jobs`.
- Verified as the demo viewer: an event's Report tab (Operators' meetup: tickets sold, revenue,
  orders, check-in, tiers, sources, discounts, Export CSV), Admin → Analytics → Events, and Store →
  Settings → Invoices (seller name, address, VAT number, note, the company/VAT question at
  checkout). The sample order #1001 shows no invoice link, as intended: sample orders are deleted
  with their invoices, which would free a number.
- With C3, every part of PRD 147 is live.

