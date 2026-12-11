---
title: Events
summary: One event model with an audience (anyone at /events, unlisted by link, or a community space's members). Admin → Events lists every event in a list or grid and edits each on its own page. Events for anyone have server-rendered pages at /events and /events/<slug> designed in the site editor (Event list, Event card and Event details blocks, and the event blocks of PRD 155 part B: Register, Add to calendar, Hosts, Agenda, Venue, Questions, Event text and Event countdown, which the template's Event page is built from, with workshop and conference starting designs), schema.org Event, the sitemap and site search, and free registration by name and email with a waitlist, a confirmation with the calendar file, a signed registration link that cancels, reminders and the newsletter's double opt-in. Part B1 sells tickets instead: tiers set on the event's Tickets tab (free, fixed or pay what you want, places, sales dates, an access code), bought on the event's page through the store's Stripe checkout with a 15-minute hold, each emailed with a QR code and its own page at /tickets/<token>. Part B2a adds the ticket options: discount codes for an event or its tiers, a group discount, a booking fee, questions per order or ticket, attendees named later, transfers and self-serve cancellation from the ticket's page. Part B2b adds tiers for members only (of a space, a plan or a course), tiers that need the host's yes (a paid one's card only authorised until then), a waitlist once it's sold out whose first in line is offered a freed place for 24 hours, and refunding everyone when an event is cancelled. Part C1 adds the door page at /door/<event id> (or a door staff link): QR check-in from the phone's camera, search by name or door code, each ticket admitted once with live counts, working offline and syncing after, and door sales kept as paid orders; and the People tab's filters, check-ins and CSV. Part C2 adds messages to attendees (designed on the email canvas, to everyone or some tiers, sent through the newsletter's provider with a link that stops them), ticket holders' reminders a day and an hour before and a new time when it moves, the email two hours after it ends (thanks or sorry we missed you, the replay, "How was it?" from 1 to 5 at /feedback/<token>, and what's next), and the automation triggers "Buys a ticket" and "Checks in", with "Attends an event" firing at the door for ticketed events. Part C3 gives each paid order an invoice (the store's, at /invoices/<token>; see Store), records where each ticket buyer came from, and adds the event's Report tab with its CSV, Admin → Analytics → Events across events, and the agent tools create_event, publish_event, get_event_report and list_event_attendees. PRD 155 part C gives a site several event page designs (Admin → Events → Designs): system pages under the Event page, one the default, each event drawing its page with its own or the default, chosen in the event's Page design card.
area: Product
order: 52
---

## What it does

PRD 147 part A gives events an **audience**:

- **anyone**: listed on `/events`, with its own page at `/events/<slug>`, open to free
  registration by name and email, no account needed;
- **unlisted**: the same page and registration, but only reachable by its link: never in the
  list, the sitemap or search, and its page is `noindex` (a shared link still previews);
- **space**: what PRD 102 built, an event in a community space for whoever reads it, with RSVPs
  and the live room at `/community/events/<id>`. Every existing event became a space event in
  migration 0157, and nothing about them changed.

All three are the same row in `community_events` with the same fields: slug, summary, a
Markdown description, cover, start, end, doors open, time zone, place (`online`, `in_person`
or `hybrid`), a venue (name, address, map link, directions, accessibility), meeting and stream
links, hosts and speakers (photo, name, a line), an agenda, questions, a refund policy, a
category and tags, a capacity. So a space event's page shows the same page parts (hosts,
agenda, getting there, questions, refund policy) as a public one, and series, reminders,
calendar files and the feed, replays, levels' points, the `event_attended` automation trigger,
the owner's zip export and admin search keep working for every audience.

## Admin → Events

A top-level entry in the admin nav (`/admin/events`), built on the Pages list and grid:

- **List or grid** (`?layout=grid`), **search**, and **Upcoming / Past / Drafts** with counts
  (`?show=`), and an **audience** filter (`?audience=anyone|unlisted|space`). Upcoming is soonest
  first. All of it is in the address.
- An alert when the site lacks the published Event or Events system page, with **Add the
  pages** (`POST /api/admin/event-pages`, which adds whichever is missing from the template).
- **New event** opens `/admin/events/new`; an event opens `/admin/events/<id>`. The editor is a
  full page in the store product editor's pattern: sections for the audience (the picker, the
  address at `/events/…` for anyone or unlisted, the space for a space event, category and
  tags), the event, when, where, hosts and speakers, agenda, questions, places and refunds,
  and after it ends the recording, notes and the chat's summary. The description, notes and
  chat's summary are written in the rich text editor (`MarkdownEditor`, as a product's
  description is) and stored as Markdown; getting there, accessibility, a question's answer,
  the refund policy and a host's line stay plain text, as the page and emails show them. A
  sticky bar saves, with **Save as draft** and **Publish** for a draft, **Unpublish** and
  **Save** once published. Leaving with unsaved changes asks first. The header has **View**
  (or **Preview** for a draft), **Cancel event** and **Delete**, both confirmed, with the
  series choice for a date in a series.
- **Page design** (an event for anyone or unlisted): which design its page is drawn with, and
  **Designs** (`?tab=designs`) beside the list: see
  [Several designs](#several-designs-prd-155-part-c).
- **Tickets** (`?tab=tickets`, an event for anyone or unlisted) sells tickets instead of free
  registration: see [Tickets](#tickets-part-b1).
- **People** (`?tab=people`) lists who registered or answered, and each valid ticket as its
  own row with its tier (its door code on hover), with **No account**, **Newsletter** and
  **Came** marks and **Copy who's going**. A registration whose email belongs to a member is
  linked to them. The read-only demo login sees a real person's row masked, door code too.

Admin → Community's Events card now points here (`/admin/events?audience=space`), and the old
`/admin/community#events` address redirects. The agent tool `create_community_event` links its
drafts to `/admin/events/<id>`.

Writes go through the community's admin routes (`/api/admin/community/events`, checked for
the admin `role` and audited), which take the audience and the new fields.

## The public pages

`/events` and `/events/<slug>` are site addresses the server resolves to two **system pages**
(`events/list` and `events/event`, in the site template), designed once in the site editor the
way the store's product page is. Each comes with its events data (`SiteEvents` in
`packages/contracts/src/events.ts`): the list, or the event and whether it's an admin's preview
of a draft. A draft's page is only shown to admins, marked, and `noindex`: the demo viewer and
content editors get the visitors' 404 (`seesDrafts` in `lib/request-session.ts`, the drafts rule
courses, posts and the store share).

Three blocks, in Insert under Sections:

- **Event list**: heading, intro, filters for category, online or in person and month, kept in
  the address as `category`, `format` and `month` (hybrid counts as both formats), upcoming
  cards soonest first and past ones below. On `/events` the unfiltered list comes with the
  page; a filtered one, or the block on another page, is fetched, and the loader prefetches it
  for the server render (`features/events/prefetch.ts`). It can be fixed to one category and
  a number of events. In the editor with no public events it shows two samples.
- **Event details**: the cover, title, summary, when in the event's own zone (and the
  visitor's beside it once the browser knows it), doors, the venue with its map link, online,
  the description, hosts, agenda, getting there and accessibility, questions and the refund
  policy, with registration and Add to calendar beside them (above them on a phone, a
  **Register** button jumps to the form). Toggles hide the cover, hosts, agenda and questions;
  the registration heading, text and the newsletter box's words are edited in place.
- **Event card**: one event, by its address, as the list shows it.

**The event blocks (PRD 155, part B).** Event details in pieces, in Insert's **Event** group:
**Register** (the registration form, or the tickets box when the event sells tickets, with
`id="register"` for the button bound to Register or tickets), **Add to calendar** (with the
visitor's own time once the browser knows it), **Hosts** (two across, or cards with a square
photo), **Agenda**, **Venue** (the place and its map link, online, getting there and
accessibility), **Questions**, **Event text** (the description or the refund policy) and
**Event countdown** (tiles or a line, to the start). Each shows the page's event: the Event
page's, or on any other page the one picked in its panel's **Event** list (coming up first,
drafts and cancelled ones marked; one deleted since stays listed as gone). Dropped on the page
itself a block brings its own white band; in a column it's a box. On the site a block is left
out when its event has nothing for it (no hosts, no venue and not online, a countdown once it
has started, Add to calendar once it's cancelled or over); in the editor it shows faded with
the reason, like a layer bound to an empty field, and with nothing picked on a page with no
event of its own it shows the sample and says so. Each block's heading is edited in place;
clearing it leaves none. A block's own words fill in their fields (`{event.title}`) from the
event it shows, picked or the page's. A pick on an event's page (a design) shows that event on
every event's page, so the editor says so ("Always shows … on every event's page"), even when
it's the event being previewed. The demo viewer, who designs with the sample, sees "Can't show
this event here" on a block picked to a real event. Registering in a Register box for another
event (on the home page, say) keeps the visitor on that page, confirmed in place, with
`?registration=<token>` added to its address; only the page's own event's box goes to the
event's page.

The template's Event page (template point 87) is built from these blocks and bound layers: a
breadcrumb, the cover, the category with an **On now** or **Ended** chip (`{event.status}`),
title and summary, **Watch the replay** once there is one (`{event.replay}`), the cancelled
note, When and Where boxes, then About, Hosts, Agenda, Venue, Questions and the refund policy,
with Register and Add to calendar beside them (below them on a phone, where a **Register**
button bound to the event jumps to the form). Only the Register block showing the page's own
event has the `register` id the button jumps to; one picked on another page doesn't. The
breadcrumb is a plain layer, so it shows on every event, where Event details showed it only
for events for anyone. Two more starting designs are template data, not pages:
`eventStartingDesigns` in `packages/contracts/src/site-template/pages/event-designs.ts`
(`{ id, name, description, content }`): **Workshop** (a big date card beside the title, the
countdown by the button, the plan and the host, registration, venue and calendar beside them)
and **Conference** (the cover behind the title, speakers as cards first, the programme beside
the venue and calendar, then about, questions and tickets), which **New design** offers
(`eventDesignStarters` in `packages/contracts/src/event-designs.ts` is this list). Event
details stays for pages that use it, and is still in Insert.

**Designing the Event page with the event's fields (PRD 155, part A).** Beside the event
blocks, any layer on the Event page can show one of the event's fields: a heading of
`{event.title} · {event.when}`, a picture bound to the cover, a button bound to **Register or
tickets** (`#register`). Typing `{` in any words suggests them; Insert field (`{ }` beside any
words in the Style panel, searchable, with each field's value), **More → From the event** on a
picture and **Link to → From the event** on a link list them by group. The **Previewing** bar
over the canvas draws the page with any event (drafts too for an admin; a content editor gets
the published ones, the demo viewer the sample) or the sample, kept in the address
as `?event=<slug>`, with links to that event's page and admin page. A layer whose field the event leaves empty is left out
on its page. The fields are in `packages/contracts/src/data-fields.ts`; the site editor's page
says how they work.

**The event's fields in its emails (PRD 155, part E).** The same fields fill an event's
emails: its confirmation, reminders and changes, its tickets, the email after it and messages
to its attendees can hold `{{event.when}}` and the rest, listed in Personalise and when typing
`{{`, and filled from the event each email is about as it sends. Their canvas previews with
the next upcoming event (or one chosen in the same Previewing bar). See Email's page.

### Several designs (PRD 155, part C)

A site can have several event page designs, and each event picks one: a workshop led by a big
date, a conference with its speakers first. A **design is a page**: a system page like the
Event page, with no address of its own, edited in the page editor with the event's fields and
the Previewing bar. The Event page (`events/event`) is the first design; the others live under
it (`events/event/<name>`, `designSlugFor` in `packages/contracts/src/designs.ts`), so
`isEventDesignSlug` (and `isEventPageSlug`, which covers them) finds every one and
`pageHasAddress` gives none of them an address. `events` is a reserved address, so a person
can't make or move a page there: only Designs makes them.

The mechanism is general over sources (PRD 156, part A2): products and categories have designs
the same way (see [Store](store#several-designs-prd-156-part-a2)). `createDesigns` in
`apps/server/src/modules/pages/designs.ts` holds the list, New design, Duplicate, Rename, Set
as default, Delete, `pageFor` and the locks, given a source (its base slug, its items' table,
how one is listed); `designRoutes` in `pages/design-routes.ts` mounts the Designs routes for
any source. `events/designs.ts` adds only what's the event's own: listing by date, part B's
starting designs, and a series' dates taking a choice together (`adders`, the series that add
dates with a design). On the web, `features/designs/` holds the one Designs tab and Page design
card, each taking a `DesignKind` (`events/admin/designs.tsx`'s `eventDesignKind`).

- **Which design an event shows.** `community_events.design_id` (null for Default) and
  `site_settings.design_defaults` (`{ event: <page id> }`, migration
  `0177_event-designs.sql`). `designs.pageFor(slug)` gives the page `/events/<slug>` is drawn
  with: the event's own design while it's published, else the default while it's published,
  else the Event page. The pages API's hook (`eventPages` in `events/routes.ts`) answers with
  that page's slug, so the server render and the client draw the same design, and an admin's
  preview of a draft event uses its design too. With no default chosen (`{}`), the Event page
  is the default, which is how every site was before.
- **Admin → Events → Designs** (`apps/web/src/features/events/admin/designs.tsx` over
  `features/designs/designs-tab.tsx`, the
  **Designs** toggle beside Events in the toolbar, `?tab=designs`): each design drawn live,
  filled in with the next event (or the sample), its name, **Default** or **Draft**, and how
  many events use it (the default's count includes the events on Default). A click opens it
  in the page editor. Its menu: **Edit design**, **Set as default** (not a draft: a draft
  design's events show the default), **Duplicate**, **Rename** (a design's name is only
  shown to admins, so it changes the live copy at once) and **Delete**, which the default
  and the Event page can't do (events fall back to the Event page, so it stays). A default
  unpublished later stops being it: the Event page is the default until another is set, and
  deleting that draft clears it from `design_defaults`. Delete asks first and names the
  events that will move to the default (the first eight, then how many more): the list
  counts each design's events (`uses`) and names only the first 20 (`designSample`), and
  agents find a design by name from the names alone. **New design**
  asks for a name and what to start from: a copy of the default's draft, or a starting design
  (`eventDesignStarters`, part B's), and opens it in the editor. A new design is published,
  and no event uses it until one chooses it; if the publish is refused (a case study not
  approved), its draft goes too, so trying again gets the same name.
- **The Page design card** in the event's editor (`admin/design-card.tsx` over
  `features/designs/design-card.tsx`, an event for
  anyone or unlisted): the design drawn with this event, a select with **Default (<the
  default's name>)** first and then every other design (a draft marked). The Event page isn't
  offered by name: chosen (by an agent, say), it's stored as Default, so a template reset that
  puts it back as a new page has no choice of it to clear. **Edit design** (the page
  editor on the design, previewing this event: `?event=<slug>`), **Preview** (the event's
  page, in a new tab) and **All designs**. A choice saves at once, on its own, not with the
  form; for a date in a series it asks whether the later dates take it too: the ones still to
  come, as the series' other "and following" changes take them (`datesFrom`), so a past date
  keeps its design. A series keeps the choice (`community_event_series.design_id`), so the
  dates it adds later have it (`dateRow`).
- **Deleting a design** moves its events (and any series adding dates with it) to the default,
  in the delete's own transaction (`pageService.remove`'s `design` hook): it sets their
  `design_id` to null itself and lists the rows it changed, so the foreign keys' `set null`
  finds nothing left.
- **Locks**, in one order: a series, then its dates (in their order), then the design's page,
  then `site_settings`. That's the order the series' own writes take them: "and following"
  holds the series and then its dates, and a series adding a date holds the series, and the
  date's `design_id` then needs the page. So a choice reads the event first, then holds its
  series (with `following`), its dates, and shares the page; a delete holds the series and
  dates using the design, then the page for update. A series that chose the design between
  those two steps may be adding a date that waits on the page, so the delete answers 409 (try
  again) rather than waiting in a circle with it. Setting the default shares the page, then
  `site_settings`.
- **A copy** (New design, Duplicate) keeps its source's page settings (head code, share image,
  noindex, site search, password, who gets in), as Admin → Pages' duplicate does, and leaves
  out split tests. A starting design takes the default design's. Admin → Pages won't delete or duplicate a design, and says to use Designs (a
  copy made there is a design too).

Routes (`events/routes.ts` mounting `designRoutes`, `designs.ts`), for admins; the demo viewer reads them, with the
events' titles masked as Admin → Events masks them (`communityEventsView(…).title`), and changes
nothing, and content editors have none of them (the Previewing bar's
`GET /api/admin/event-pages/preview` is still theirs):

- `GET /api/admin/event-designs`: the designs, the default first, each with the events that
  chose it; how many events follow the default; the starting designs.
- `POST /api/admin/event-designs` `{ title, starter? }`, `POST …/{designId}/duplicate`,
  `PATCH …/{designId}` `{ title }`, `PUT …/{designId}/default`, `DELETE …/{designId}`
  (`{ moved }`, the events it moved).
- `PUT /api/admin/events/{eventId}/design` `{ designId | null, following }`: an event's design;
  with `following`, a series' date and every later one, and the series.

Each is audited (`events.design_created`, `…_duplicated`, `…_renamed`, `…_default_set`,
`…_deleted`, `…_chosen`). The agent tools `list_event_designs` (reads) and
`choose_event_design` (writes, by the design's id or name, or `default`) do the same as the
card.

**Part B's starting designs.** New design offers whatever `eventDesignStarters` holds
(`{ id, name, description, content }`): part B's `eventStartingDesigns`
(`packages/contracts/src/site-template/pages/event-designs.ts`), Workshop and Conference. A
design made from one starts with its layers and description, and the default design's page
settings (a password, who gets in, noindex, head code), so the events moved onto it stay as
private and tracked as they were.

**The site patch** changes nothing for this: a site's Event page is its first design and its
default (`design_defaults` starts `{}`), and every event starts on Default, so each event's page
looks as it did.

The head (`eventsHead`) uses the event's title, summary and cover as the share image, and
`eventsSiteStructuredData` writes schema.org `Event` (attendance mode, status, place or
virtual location, organiser, performers, a free offer with availability) and breadcrumbs, or
an `ItemList` on `/events`. `events/sources.ts` puts `/events` and every published event for
anyone in the sitemap, llms files and the site's search while the design page that shows it is
published (`livePages`, using `withLivePage` in `pages/designs.ts`), so an event on its own
published design stays listed even when the base Event page is unpublished, and inherits its
winning design's `noindex`, password and leave-out-of-search settings.

## Free registration

`POST /api/events/<slug>/register` takes a name, an email and an optional newsletter tick
(with the consent words as shown). It works where the event's row is locked, so two people
can't take the last place: a full event puts them on the waitlist, and a place freed by a
cancellation or more capacity goes to the first in line, who is emailed. A hidden field and
how long the form took catch bots, which get the same answer and nothing is kept.

- **The confirmation** (`packages/emails/src/templates/event.tsx`, the existing layout) carries
  the calendar file and the signed link to the registration's page; an online event's link
  isn't in it until it opens.
- **The registration's page** is the event's page with `?registration=<token>`: their place,
  their waitlist position, the online link and stream from 15 minutes before until it ends,
  and **Cancel my registration**. The token is signed and only ever sent to that email.
  Registering again with the same email sends that link again and shows nothing else.
- **Reminders** a day and an hour before, and notices of a cancellation or a new time, go
  through `event_registration_notices`, written by the community's event code and emailed by
  the events module once each.
- **A signed-in member** whose email registered sees their registration on the page
  (`GET /api/events/<slug>/mine`), and the registration is linked to their account, once
  they've verified that email: until then only a registration already linked to them shows,
  because anyone can sign up with an address they don't own.
- **The newsletter tick** subscribes them through the audience's double opt-in.

## Tickets (part B1)

An event for anyone or unlisted can sell tickets instead of taking free registrations. The
event's **Tickets** tab in Admin → Events holds its **tiers**, in order, each with:

- a **name** and an optional **description**;
- a **price**: 0 is free; **pay what you want** makes the price the least a buyer can pay;
- **places** of its own (empty: only the event's capacity limits it); the event's capacity
  is shared by every tier, free registrations made before tickets, and tickets held in
  checkout;
- **on sale from / until**, in the event's zone (empty: from now until the event ends);
- the **least and most per order** (50 tickets at most in one order);
- an **access code**: the tier is hidden from the page until someone types it (codes are
  matched without case or spaces, never sent to the page).

Each tier shows how many are sold, in checkout, waiting for the host's yes and offered to the
waitlist (`held`, `waiting`, `offered`, each counted by `countsOf`), and its state (on sale, not yet, ended,
sold out). Saving (`PUT /api/admin/events/<id>/tickets`, admin `role`, passkey step-up,
audited as `events.tickets_saved`) keeps one store product of kind `ticket` per event
(`store_products.event_id`), a variant per tier carrying its price, and the tier's rules in
`event_ticket_tiers`. The product is never listed in the shop or its feeds. A tier with
tickets can't be removed (end its sales instead), an edit made on an old copy is refused, and
saving no tiers archives the product, so the event takes free registrations again. While
Stripe isn't connected only free tickets sell, and the tab says so.

**On the event's page** the Register block (and Event details) shows a tickets box in place of
the registration form (**Get tickets** on a phone jumps to it): each tier with its price,
description and what's left, a stepper within its least and most, an amount for pay what you
want, a field for an access code, the buyer's name and email, and optionally a name and email
for each ticket. Free registration is refused while an event sells tickets.

`POST /api/events/<slug>/checkout` (a hidden field and the form's time catch bots; 20 a
10 minutes per address) locks the event's row and checks every line against the places left,
the sales dates, the code and the least and most, so two buyers can't take the last place:

- **Free**: the tickets are valid at once and emailed.
- **Paid**: a store order (no cart) with a line per tier and the tickets **held** for 15
  minutes, and the store's embedded Stripe checkout opened in a dialog on the page. Held
  tickets count against the places while the hold lasts. The order's page, receipt and
  Account → Orders show its tickets.

Stripe's webhook stays the only writer of payment state: `checkout.session.completed` runs the
store's order hooks, whose ticket side (`createTickets(...).orderSide`) re-checks the places
without this order. If they still fit, the tickets become **valid** and are emailed. If a
checkout lapsed and someone else took its places before it was paid anyway, its tickets are
void (`sold_out`), the payment is refunded in full at Stripe (recorded on the order's
timeline) and the buyer gets an apology. A refund that takes a ticket line back (Admin →
Store → Orders) voids its tickets (`refunded`). The events tick ends the Stripe session of a
lapsed hold and voids held tickets once their order closes unpaid (`expired`).

**The ticket email** (kind `ticket`, in Admin → Emails) goes to each attendee once, with every
ticket of theirs for the event: when and where, a QR code per ticket (an image from
`/api/tickets/<token>/qr.gif`), its door code and a link to its page, and calendar links.
The same kind carries part B2b's request and waitlist mails; `ticketReason` (`bought`, the
default, `request` or `waitlist`) picks a footer that's true for each.
**The ticket's page** at `/tickets/<token>` (a signed id, like a registration's) shows the
name, tier, when and where, the QR code (the page's own address, for the door to scan), the
code, the online link from 15 minutes before, Add to calendar and the refund policy; a void
or held ticket says so. An event with tickets sold can't be deleted: cancel it instead.

## Ticket options (part B2a)

Below the tiers, the Tickets tab's **Ticket options** card holds the rest, saved with the tiers
by the same **Save tickets** (`settings` on the same `PUT`, kept in `event_ticket_settings`):

- **Group discount**: a percentage off every ticket in an order of at least so many paid
  tickets (free ones don't count).
- **Booking fee**: a fixed amount, a percentage of the price or both, added to each paid
  ticket and worked out on its price before any discount. Free tickets, and each ticket a
  discount makes free, carry none. The card shows what it comes to on the first paid tier.
- **Questions** (10 at most): a short answer, a choice from a list or yes or no, each asked
  **once per order** or **for each ticket**, and required or not. A per-ticket question is
  required only of the first ticket and of tickets named at checkout: a ticket named later
  answers on its page.
- **Passing tickets on** (on by default) and **cancelling from the ticket's page** (off by
  default, until so many hours before it starts).
- **Discount codes** made for this event, with a link to Admin → Store → Discounts.

**Codes** are the store's discounts (see the [store](39-store.md#event-tickets)): **Works on**
"Tickets to <event>", optionally only some tiers (`store_discounts.event_id`, `tier_ids`).
Such a code works only on that event's page: the cart refuses it and it never shows in the
shop's promo blocks. The page's **Have a code?** box takes a discount code or an access code;
`GET /api/events/<slug>/tickets?code=` answers with the tiers it reveals and the discount, or
why it takes nothing off. Pricing is one function shared by the page and the server
(`priceTickets` in `packages/contracts/src/tickets.ts`): the code and the group discount never
add up, the better of the two applies (the code on a tie), an amount off is shared between
the tickets by price, and the page shows the tickets, the discount, the booking fees and the
total before paying.

At checkout the server prices the order again. A paid order with a discount gets a one-use
Stripe coupon for exactly what came off (`ticket-order-<order id>`, named after the code or
"Group discount"), and each Stripe line carries the ticket's price with its fee
(`ticketCharges`; a line none of whose tickets pays a fee carries none). The order
keeps the code the buyer typed (the webhook no longer replaces it with the coupon's id), each
ticket keeps its `price`, `fee`, `answers` and the code that took something off it, and the
order's own answers sit on every ticket of the order. A code that makes an order free issues
the tickets without Stripe; those count towards the code's uses too.

Because each order has its own coupon, Stripe can't hold a code to its **usage limit**, so the
server does: a checkout still being paid for (or a payment still settling) counts as a use until its hold lapses
(`ticketCodeUses(..., { holds: true })`), and checkouts for an event take turns on its row, so
two buyers can't both take a code's last use. One whose hold lapsed and who pays anyway after
someone else took the use keeps the sale; the webhook notes on the order that the code went
past its limit.

**The ticket's page** shows the answers and, while the event hasn't started and isn't
cancelled:

- **Change the name or answers** (`PATCH /api/tickets/<token>`): the per-ticket questions only.
- **Send to someone else** (`POST /api/tickets/<token>/transfer`, needs email set up): the
  ticket gets the new name and email, its own answers are cleared, it gets a **new door code**
  (the old holder's email no longer matches a ticket), and its **version** goes up, so its
  link changes: the new holder is emailed the ticket, the old one is told, and the old link
  answers 410 with "This ticket was passed on…". A link without a version (part B1's) is
  version 0, so old emails still open their tickets. The order's pages (the completion page,
  Account → Orders) link only the tickets still held as bought: one passed on shows as
  "passed to someone else", with neither its link nor its new holder's name, since the
  completion page opens from a checkout session id in the buyer's browser history.
- **Cancel it** (`POST /api/tickets/<token>/cancel`, when the event allows it and until its
  cut-off): the ticket is void (`cancelled`), its place goes back, a paid one is refunded its
  price at Stripe (the booking fee isn't; idempotency key `ticket-cancel-<id>`), and the
  holder is emailed. What it's owed is worked out with the order's row held and noted on the
  order in the same transaction as the void, before Stripe is asked, so a refund that never
  reaches Stripe still shows. One that would refund the order in full while its other
  tickets stand (after an earlier refund by amount) isn't made, since a refund in full takes
  back every ticket on the order: the note says so, for the shop to sort out. A refund
  Stripe refuses leaves a note to refund it by hand.

A holder's changes are rate-limited in memory, on top of the 120 requests per address in ten
minutes every ticket route has: 60 changes per address in ten minutes and 10 per link an
hour, and of those, 10 tickets passed on per address an hour and 3 per link a day, so the
"X passed you a ticket" email can't be sent to any address at will. The per-link budgets are
kept by the whole link, not the ticket: passing a ticket on gives it a new link, so whoever
held the old one can't use up the new holder's changes from it.

The People tab shows each ticket's answers. The demo login sees them masked like the rest of
a real person's row.

## Members, approval, the waitlist and Refund everyone (part B2b)

Each tier on the Tickets tab gains two settings, saved with it (`event_ticket_tiers.members`,
`approval`):

- **Who can buy it**: anyone, the **members of a space** (whoever the space lets read it now,
  by the community's own rule), **people on a plan** (one or more paid plans, as a paywall
  reads them) or **people on a course** (enrolled). The tier shows on the event's page to
  everyone, with whose it is ("For members of Builders", "For Pro or Team members", "For
  people on <course>"), but only a signed-in member can choose it. Anyone else sees
  **Members** in place of the quantity and, signed out, a **Sign in** link that comes back to
  the page; checkout refuses them with a 403. A space or course that isn't there can't be
  saved, and one deleted later leaves a tier nobody can buy. A waitlist offer never hands out
  a members' tier.
- **Needs your yes**: an order of these is a request, bought on its own (not with other
  tiers). A free one makes `pending` tickets at once (`request_id`, and `approval_until`
  seven days on), and the buyer is emailed that it's with the host. A paid one goes through
  Stripe with the card **only authorised** (`capture_method: manual`): when the session
  completes, the order is `processing` and its tickets turn `pending`. Pending tickets keep
  their places.

The Tickets tab's **Waiting for your yes** card lists the requests, oldest first, with what's
authorised and the date to answer by. **Approve** (`POST
/api/admin/events/<id>/tickets/requests/<request id>/approve`) makes a free request's tickets
valid and emails them. On a paid one it first checks the order still fits the event's and its
tiers' places (`placesFit`, leaving the order's own out; a 409 if not, so nothing's charged
only to be refunded as sold out), marks its tickets `approved_at` and asks Stripe to take the
payment (key `ticket-approve-<order id>-<approved at, ms>`, one per yes, as Stripe replays a
failed call's answer for its key for a day). Stripe's `payment_intent.succeeded` pays the order
through the store's usual path, which issues the tickets. Until then the request stays on the
card as **Charging: waiting for Stripe**, with no buttons. After 30 minutes it says plainly that
Stripe hasn't confirmed it and the webhook endpoint needs `payment_intent.succeeded` and
`payment_intent.canceled`, and the tick logs a warning once per order (`warnUnconfirmedCharges`).
Nothing but the webhook pays the order. Approve locks the event's row after the request's (the
webhook's order) and refuses on a cancelled event; `authorised` locks it too, so a cancel landing
while a card is authorised either is seen there or finds the request to end, and the tick ends
any request still pending on a cancelled event (`event_cancelled`). **Decline** voids them (`declined`), asks
Stripe to release the card's hold (`payment_intent.canceled` then fails the order) and emails
the buyer. A request nobody answers in seven days lapses the same way (`unanswered`) on the
tick: Stripe releases an uncaptured card by itself after seven days, so a request can't
outlast it. A checkout's tickets are a request by the `request_id` checkout gave them, so
turning **Needs your yes** off meanwhile doesn't strand a card that's only authorised. A
payment Stripe takes after its request ended (approved as the event was cancelled, or a
capture that seemed to fail and then lapsed) issues nothing and is refunded in full (key
`ticket-unissued-<order id>`). The ticket's page says it's waiting, and until when. The webhook handles the two
`payment_intent` events only for a store order's manual-capture payment, finding its Checkout
Session through `sessionForPayment`, so subscriptions and the shop are unchanged.

**The waitlist.** Once a sold-out event has no public tier left (and email is set up), its
page offers **Join the waitlist** under the tickets (`POST /api/events/<slug>/tickets/waitlist`,
5 an hour per address; one place per email while it's waiting or offered, in
`event_ticket_waitlist`). Whenever a place frees up (a cancelled, refunded or declined ticket,
a lapsed checkout, more places), the first in line is offered it: a public tier with no
access code, members' rule or minimum above one ticket, on sale now, kept for them for 24 hours (counted as held, so
nobody else can take it) and emailed with the event's page and `?offer=<signed link>`. That
link shows their kept ticket (one, of its tier only) with their name and email filled in, and
**No thanks, pass it on** (`POST /api/tickets/waitlist/<token>/leave`). Someone still waiting
gets **Leave the waitlist** from the same link. An offer whose 24 hours run out, with no
checkout of theirs still open, lapses and goes to the next. The tick offers places, lapses
offers and closes the lines of events that are over or cancelled. The Tickets tab lists the
line, and who's been offered a place until when.

**A cancelled event.** Cancelling an event that sells tickets (one date or the rest of a
series) releases its waiting requests (`event_cancelled`, card holds released), closes its
waitlist and emails each ticket holder once (`event_tickets.cancel_told_at` is claimed first;
the tick tells anyone a crash missed, after 15 minutes and for two days; a date that fails is
logged and the rest go on). A checkout still open as it's cancelled issues nothing: a card
only authorised is released, and one that's paid is refunded in full. The cancel dialog's **Refund every
ticket in full** box (`refundTickets=true` on the cancel) also asks Stripe to refund every paid
order in full, booking fees included. Afterwards the Tickets tab's **Refund everyone** card
(`POST /api/admin/events/<id>/tickets/refund`) does the same for orders still owed money. A
refund already on its way (asked for on the order's timeline, not yet confirmed by Stripe)
counts as given, and each refund's key is `event-cancelled-<order id>-<amount refunded or on
its way>`, so asking twice never refunds twice; Stripe's `charge.refunded` voids the tickets and the store emails the buyer. An
order that can't be refunded is noted on it in Admin → Store → Orders.

The demo login reads the requests and the waitlist with a real person's name and email masked,
as on the People tab.

## Sample events

A new site gets two events for anyone beside the community's samples: an in-person meetup
(its venue marked as a sample) and an online workshop with no meeting link, hosted by the
first admin, published on `/events`. They come once, only while the site has no events for
anyone or unlisted (`events.samples_added` in the audit log). The demo login reads them whole
in Admin → Events, venue and map link included, while their words are still the samples'
(`isSampleEvent` in `community/privacy.ts`); an owner's own events are masked as before.

## The door (part C1)

**Who opens it.** `/door/<event id>` opens for an admin (by `role`, checked on the server on
every call). Door staff with no account use the event's **door staff link**,
`/door/<event id>.<version>.<signature>`, made on the People tab (`POST
/api/admin/events/<id>/door-link`; `GET` reads it, `DELETE` turns it off). The signature is
`signatureOf(secret, "event-door", id, version)` and the version is
`event_ticket_settings.door_version`: a new link moves it on (so the old one stops working),
turning it off negates it (so the next link is a new version, never an old one again), and a
staff link whose version isn't the current one gets a 404. The read-only demo opens an admin's
door page with names as initials, codes and QR hashes blanked and who let them in masked, and
can't admit or sell (403, as for every viewer write); it never reads the staff link (403), as
the link is a key, so analytics and Admin → Live record it as `/door/:link` and the request
log as `/api/door/<event id>.:link` (as ticket links are, `/tickets/:token`). The page shows
the refusal, not its saved copy, once the server refuses it (a link shut, an admin's session
over), saying how many scans it couldn't send. `/door` is an app path (the plain shell,
`noindex`, a reserved slug), rate-limited to 3,000 calls per 10 minutes per address.

**The page** (`apps/web/src/features/events/door/`) is made for a phone: counts at the top,
then **Scan**, **Find** and **Sell** (`?tab=`), and the staff's name asked once and kept on
the phone (`door-name`). `GET /api/door/<id>` returns the event, the tiers the door sells
(places left counting the event's), the counts and every valid ticket: name, tier, door code
and `qr`, the SHA-256 of its link's token in hex. The camera (the browser's `BarcodeDetector`
where it has one, otherwise `jsqr`, loaded with the camera) reads the ticket page's address
from the QR code, hashes its token on the phone and looks it up, so the token, which opens the
ticket's own page, never reaches the door's list. A code the list doesn't know reads every
ticket again before it says no. Every 5 seconds the page reads `?since=<last at>` (the server
reads 2 minutes further back, as a ticket's `updated_at` can be a Stripe event's time, and
includes tickets voided since), every 2 minutes and when the connection comes back it reads
them all.

**Admitted once.** A scan has a key made on the phone and the phone's time. `POST
/api/door/<id>/scans` (up to 200) admits with `UPDATE … WHERE status = 'valid' AND
checked_in_at IS NULL`, storing `checked_in_at`, `checked_in_by` (the admin) or
`checked_in_name` (the name door staff gave, or "Door staff") and `check_in_key`. Each answer
is `admitted` (this scan, or the same key sent again), `already` (with when and by whom),
`undone`, `void` or `unknown` (not this event's, or not issued). An undo names the check-in
it takes back by its scan's key (`of`; every ticket on the page carries its `checkInKey`), so
one let in again since, by another phone or after a lost answer, stays in and the phone is told
(`already`). A scan's time is the phone's, clamped to the last 48 hours and never ahead of now.

**Offline.** The page keeps the last read and its queue of scans in `localStorage` per door
address (dropped after 7 days) and applies a scan at once. The queue is sent in order as soon
as the server answers; its answers replace the phone's guesses, and any that differ (someone
another phone let in first, a ticket refunded meanwhile) stay on the page as notices. There's
no service worker: the page must open once online on a phone, and a ticket bought after the
connection dropped isn't on its list until it's back.

**Door sales.** `POST /api/door/<id>/sales` sells one tier: the order's id is a uuid the phone
makes, so a sale sent again returns the same order. It holds the event's row, checks places
with the online checkout's own counts (`countsOf`, `eventLeftOf`, `remainingOf`, holds
included) and ignores sales dates, access codes, members' rules and approval. The price is the
tier's (at least it for pay what you want), with no booking fee and no tax line. It writes a
`paid` store order with `door_payment` (`cash` or `card`, the venue's own reader) and no
Stripe session, valid tickets (let in at once unless `admit: false`), and a timeline entry
"Paid at the door in cash, sold by …"; the tickets are emailed when an email is given
(otherwise they're marked emailed). Admin → Store → Orders shows **At the door** and offers no
Stripe refund. `order.paid` app events aren't raised; its tickets start "Buys a ticket" and
"Checks in" like any (part C2). This is the
one store order Stripe's webhook doesn't write (see `docs/DECISIONS.md`). A cancelled event
sells nothing at the door.

A ticket that's been let in can't be edited, passed on or cancelled from its page (409).

**The People tab** shows the Door card (open the page, make, copy, renew or turn off the staff
link) for an event that sells tickets. The list filters by name, email or door code, tier and
who's in (`q`, `tier`, `in` in the address, matched by `attendeeMatches` in the contracts),
shows when each ticket came in and who let them in, and marks door sales. **Export CSV** is
`GET /api/admin/community/events/<id>/attendees.csv` with the same filters: name, email,
answer, ticket, door code, came, let in by, sold at the door, newsletter, registered, and a
column per question. It's a people export (`csvExports.people`), so the demo is refused it.

## Messages, reminders and the after-event email (part C2)

**Messages to attendees.** The People tab of an event for anyone (or unlisted) has **Messages
to attendees**: **Email attendees** makes a draft (`POST /api/admin/events/<id>/messages`, up
to 50 an event) whose subject is the event's title and whose design is its name, when and
where, and opens it full window on the email canvas at
`/admin/events/<id>/messages/<message id>`, as itself like a campaign: no sample, no form. It
saves as it's made (`PUT …/<message id>` with `baseUpdatedAt`; a stale copy is a 409 and the
canvas offers to reload). **Who gets it** sits in the right panel: the tiers (none ticked is
everyone, free registrations too) and at the door (anyone, only who was let in, only who
wasn't), counted as it changes (`POST …/messages/reach`, which the demo may call, as it may
`…/preview`). The canvas greets each reader by first name like an automation's email. **Send**
saves, runs Checks, then asks with the count ("You can't unsend it") and posts `…/send` with
the copy it showed; a test goes to the admin with "[Test]" before the subject. A sent message
is only looked at, with a **Results** tab (sent, skipped, failed); drafts can be deleted.

Sending lists each address once in `event_message_deliveries`, holders of valid tickets of the
chosen tiers and, with no tier ticked, free registrations that are going. An address that
bounced, complained or was suppressed by the newsletter, or that stopped this event's messages,
is marked skipped then. The events tick sends the rest through the newsletter's provider in
its batches, from its sender, with `List-Unsubscribe` one-click and a footer saying they have a
place at the event. It sends nothing while the newsletter is paused (an admin's pause, or the
one complaints past 0.3% set; the send dialog says so and the message waits), and stays within
the warm-up's daily cap, which event messages share with broadcasts and welcome emails
(`sentTodayFromSender` counts both). A provider's refusal is tried again a minute then five
minutes later before it's marked failed, keyed by a hash of the batch's delivery ids, and a
delivery claimed but never settled isn't sent twice. The footer's link opens
`/email/events?token=…` (`POST /api/event-messages/stop`, 60 a minute per address, or
`…/stop/one-click` from the mail app, not rate-limited since mail providers post those from a
few shared addresses), which stops messages about that event to that address
(`event_message_stops`); tickets, reminders and the after-event email still come. A cancelled
event's messages can't be sent (409), and what's still queued when it's cancelled is skipped
("the event was cancelled"). A draft is deleted only while it's still a draft.

There's no "tag attendees" button: an automation started by "Buys a ticket" or "Checks in"
(below) with a tag step tags them, and segments read tags and purchases.

**Ticket holders' notices** (`event_ticket_notices`, one per address and kind per event,
however many tickets the address holds): a **reminder a day and an hour before** ("Reminder:
<title>, <when>" and "Starting soon: <title>"), with each ticket's QR code at a venue and the
ticket page's online link for an online event; a **new time** ("New time for <title>") when an
admin moves its start; and **the email after it**. They go as the `ticket` and `eventFollowUp`
account emails, so each opens on the canvas in Admin → Emails. A member who answered going or
maybe with the same address gets the community's reminder only. A reminder or new time isn't sent once the
event has started, and nothing goes once every ticket the address held is gone.

**After the event.** Two hours after it ends, every address with a valid ticket and every free
registration that's going gets the `eventFollowUp` email: someone let in at the door is thanked
for coming, a ticket holder who wasn't (at an event whose door let people in) gets a sorry we
missed you with no question, and anyone else (an event that didn't scan, a registration) is
thanked for joining. It has the replay once a lesson is made from the recording (otherwise the
event's page) and up to three events coming up. "How was it?" is five links,
`/feedback/<token>?score=n`, the token signed over the event and the address. The page shows the
link's score chosen and keeps it only on a click (that score or another, or **Send my score**
under **Anything to add?**; `PUT /api/event-feedback/<token>`), since mail scanners open every
link in an email; answering again changes it (`event_feedback`, one per address per event). `/feedback` is
an app path and a reserved slug, never indexed, and analytics and the request log record it as
`/feedback/:token`. The People tab shows **How it went** (the average, a bar per score, the
comments, newest first; `GET /api/admin/events/<id>/feedback`) once anyone has answered, and each
attendee's score and comment, the comment masked for the demo.

**Automations.** "Buys a ticket" (`ticket_bought`) starts a ticket's holder when it becomes
valid (`event_tickets.issued_at`: paid, free, approved or sold at the door); "Checks in"
(`ticket_checked_in`) when it's let in, read by when the server recorded the scan
(`check_in_recorded_at`) so a scan kept offline counts when it arrives. Both can name an event
or take any, and start each holder once per event. At an event that sells tickets, "Attends an
event" fires with "Checks in"; one whose door let nobody in starts its holders when it ends,
as space events start who answered going. Only an address that's confirmed starts anyone: the
verified email of the account that bought it (`event_tickets.buyer_user_id`, set when a free
ticket is taken signed in, or its paid order's `user_id`), the email Stripe took for its paid
order, or a ticket that was let in. A free ticket someone else typed a member's address for
doesn't start "Buys a ticket"; "Checks in" starts them at the door.
See [Automations](38-automations.md).

## Reports, invoices and agent tools (part C3)

**Where buyers came from.** Ticket checkout sends the visit the browser keeps for overlay rules
(its referrer and UTM tags, as forms send them) with the same attribution as the store's
checkout (`apps/server/src/modules/store/checkout-visitor.ts`: the visitor id, consented click
IDs, the page). `keptVisit` keeps the referrer's host only and drops a UTM value with an `@` in
it. A paid order keeps it in `store_orders.attribution.visit` and `visitor_id`; each ticket
keeps it in `event_tickets.visit` and `visitor_id`, so free tickets have a source too. The
store's own checkout sends the visit as well.

**The report** is `apps/server/src/modules/events/reports.ts`, read-only, from the tickets and
their orders:

- Sold means `status = 'valid'`; refunded and cancelled tickets are void and drop out. A sale's
  day is `coalesce(issued_at, created_at)` in the event's time zone (UTC across events), every
  day from the first sale to the last (a year at most).
- Revenue is an order's total less `amount_refunded`, for orders `paid`, `partially_refunded`
  or `refunded`, shared over its valid tickets by price plus fee, the last taking the
  remainder, so tiers, days, discounts and sources add up to the total. Free tickets count as
  tickets and `free`, with no revenue.
- A source is the visit's `utm_source` (lowercased), else its referrer's host without `www.`,
  else the visitor's `first_touches` row's, else "Direct"; door sales are "At the door". `via`
  says which. Campaigns are the visit's `utm_campaign`.
- Discounts: each `discount_code` with its tickets, and the order's `discount` as money off
  (paid orders only); money off with no code, other than at the door, is the group discount.
- The check-in rate is checked-in over valid tickets; no-shows are the rest, once it has
  ended (`null` before).

Routes (`report-routes.ts`, admin and viewer): `GET /api/admin/community/events/:id/report`,
`…/report.csv` (a content export in `csvExports`) and `GET /api/admin/analytics/events?days=`
(7, 30 or 90). Across events: tickets issued since the window's first day, orders of tickets
paid in it, and a row for each event that sold in it or took place in it, newest first, with
check-in from the events that ended in the window. The web side is the editor's **Report** tab
(`apps/web/src/features/events/admin/report.tsx`, events for anyone and unlisted only) and
Analytics → Events (`apps/web/src/features/admin/events-report.tsx`), whose rows open
`/admin/events/<id>?tab=report`. Neither has a buyer in it, so the demo viewer reads both.

**Invoices** are the store's, for tickets and door sales as for products; see
[Store](39-store.md#invoices).

**Agent tools** (`apps/server/src/modules/agent-tools/event-tools.ts`), through Admin → Events'
own services:

- `create_event` (writes, off until turned on): `eventDraftInputSchema` (audience anyone by
  default, unlisted, or space with the space's address), always saved with `published: false`;
  audited `community.event_created`.
- `publish_event` (writes, off until turned on): `update(…, { published: true, applyTo })`,
  idempotent; audited `community.event_updated` with `{ published: true }`.
- `get_event_report` (reads): one event's report, or `across(days)` without an event.
- `list_event_attendees` (reads): the People tab's list through `communityEventsView`, so names,
  emails, door codes, answers and comments are masked for the viewer; filtered with
  `attendeeMatches`, 500 rows at most and a `total`.

- `list_event_designs` (reads) and `choose_event_design` (writes, off until turned on): the
  event page designs, and an event's (PRD 155, part C); audited `events.design_chosen`.

Like every writer, the writers can be set to wait for approval in Admin → Agents.

## File map

- `packages/db/src/schema/events.ts`, `packages/db/src/schema/community.ts`,
  `packages/db/drizzle/0157_events.sql`: the audience and new fields, `event_registrations` and
  `event_registration_notices`.
- `packages/contracts/src/community-events.ts`: the event, audiences, places, hosts, agenda,
  questions, venue and limits.
- `packages/contracts/src/events.ts`: addresses, the list's filters, what visitors read,
  registration, the system pages, head and structured data.
- `packages/contracts/src/data-fields.ts`: the event's fields a design can use (PRD 155), and
  `eventPreviewSchema` in `events.ts` for the editor's Previewing menu
  (`GET /api/admin/event-pages/preview`, `events.preview` in the service).
- `apps/server/src/modules/events/`: `service.ts` (list, page, register, cancel, reminders'
  emails), `routes.ts` (`/api/events…`, `/api/event-registrations…`,
  `/api/admin/event-pages`, `/api/admin/event-designs…`), `designs.ts` (several designs,
  PRD 155 part C), `sources.ts` (sitemap and search), `samples.ts`.
- Designs: `packages/db/drizzle/0177_event-designs.sql` (`design_id` on events and series,
  `site_settings.design_defaults`), `packages/contracts/src/event-designs.ts`,
  `apps/web/src/features/events/admin/designs.tsx` and `design-card.tsx`.
- `apps/server/src/modules/community/events.ts`, `event-routes.ts`: the admin writes and every
  audience's series, reminders and replays.
- `packages/emails/src/templates/event.tsx`: the registration emails.
- `packages/contracts/src/site-template/pages/events.ts`: the two system pages.
- `apps/web/src/features/events/admin/`: Admin → Events (`list.tsx`, `editor.tsx`, `draft.ts`,
  `shared.tsx`, `designs.tsx`, `design-card.tsx`).
- `apps/web/src/features/events/blocks/`: the blocks (`list.tsx`, `details.tsx`, `card.tsx`;
  the event blocks of PRD 155 part B in `pieces.tsx`, with `piece.tsx` for which event a block
  shows and how it sits, `register.tsx` for the form, tickets box and calendar that Event
  details shares, and `pick-field.tsx` for the panel's Event list), their shared page parts
  and `events.css`.
- `packages/contracts/src/site-template/pages/event-designs.ts`: the template's Event page
  (`eventPageSections`) and the starting designs (`eventStartingDesigns`).
- `apps/web/src/features/events/queries.ts`, `prefetch.ts`: data and the loader's prefetch.
- `apps/web/src/features/community/admin/events.tsx`: Admin → Community's pointer card.
- Tickets: `packages/db/src/schema/tickets.ts` and `packages/db/drizzle/0162_tickets.sql`
  (`event_ticket_tiers`, `event_tickets`, `store_products.event_id`),
  `packages/contracts/src/tickets.ts`, `apps/server/src/modules/events/tickets.ts` (the tickets
  service coordinator and public re-export barrel composing focused sub-modules inside
  `apps/server/src/modules/events/`: `tickets-shared.ts` for types, constants, SQL predicates,
  counts and refund helpers, `tickets-access.ts` for membership gates, discount redemptions and
  waitlist tokens, `tickets-tiers.ts` for visitor/admin views and tier saves,
  `tickets-checkout.ts` for free/paid checkout and Stripe sessions, `tickets-orders.ts` for
  Stripe webhook issuance, authorisation and hold expiry, `tickets-approvals.ts` for host
  yes/no decisions and hold capture/release, `tickets-waitlist.ts` for waitlist join/leave and
  offers, `tickets-cancellations.ts` for cancelled events and Refund everyone,
  `tickets-emails.ts` for ticket, reminder, approval and waitlist emails, and `tickets-holder.ts`
  for the ticket page, QR GIF, edits, transfers and self-serve cancellation), `ticket-links.ts`,
  `ticket-qr.ts` (a ticket's QR code as SVG and GIF, also drawn for the email editor's sample),
  `packages/emails/src/templates/ticket.tsx`, `apps/web/src/features/events/admin/tickets.tsx`,
  `apps/web/src/features/events/blocks/tickets.tsx`, `ticket-page.tsx`, `ticket-route.ts`,
  `apps/web/src/features/store/cart/stripe-form.tsx` (the embedded checkout, shared with the
  store's).
- Ticket options: `packages/db/drizzle/0164_ticket-options.sql` (`event_ticket_settings`,
  `event_tickets.fee`, `answers`, `discount_code`, `version`, `store_discounts.event_id`,
  `tier_ids`), `apps/web/src/features/events/admin/ticket-options.tsx`.
- Members, approval and the waitlist: `packages/db/drizzle/0166_ticket-approvals.sql`
  (`event_ticket_tiers.members`, `approval`, `event_tickets.request_id`, `approval_until`, `approved_at`,
  `cancel_told_at`, the `pending` status, `event_ticket_waitlist`); the capture and release
  are `capturePayment` and `cancelPayment` in `apps/server/src/modules/billing/stripe.ts`.
- The door and the attendee list: `packages/db/drizzle/0167_ticket-door.sql`
  (`event_tickets.checked_in_at`, `checked_in_by`, `checked_in_name`, `check_in_key`,
  `event_ticket_settings.door_version`, `store_orders.door_payment`),
  `packages/contracts/src/door.ts`, `apps/server/src/modules/events/door.ts`, `door-routes.ts`,
  `apps/server/src/modules/community/attendees-csv.ts`,
  `apps/web/src/features/events/door/` (`page.tsx`, `scanner.tsx`, `store.ts`, `use-door.ts`),
  `apps/web/src/features/events/admin/people.tsx`.
- Messages, notices and feedback: `packages/db/drizzle/0170_event-messages.sql`
  (`event_messages`, `event_message_deliveries`, `event_message_stops`, `event_feedback`,
  `event_ticket_notices`, `event_tickets.issued_at`, `check_in_recorded_at`),
  `packages/contracts/src/event-messages.ts`, `apps/server/src/modules/events/messages.ts`,
  `message-routes.ts`, `follow-up.ts`, the notices in `tickets-emails.ts` (wired through `tickets.ts`),
  `packages/emails/src/templates/event-follow-up.tsx`,
  `apps/web/src/features/email-editor/event-message-kind.tsx` (the canvas),
  `apps/web/src/features/events/admin/messages.tsx` (People's cards),
  `apps/web/src/features/events/messages/` (`feedback-page.tsx`, `stop-page.tsx`,
  `queries.ts`); the triggers are in `apps/server/src/modules/automations/flow-engine.ts`.
- Reports and agent tools: `packages/db/drizzle/0173_store-invoices.sql` (`event_tickets.visit`,
  `visitor_id`, with the store's invoice columns), `packages/contracts/src/event-reports.ts`,
  `apps/server/src/modules/events/reports.ts`, `report-routes.ts`,
  `apps/server/src/modules/agent-tools/event-tools.ts`,
  `apps/web/src/features/events/report-queries.ts`, `admin/report.tsx`,
  `apps/web/src/features/admin/events-report.tsx`.
- Tests: `apps/server/tests/integration/events.test.ts`, `event-tickets.test.ts`,
  `event-tickets-options.test.ts`, `event-tickets-b2b.test.ts`, `event-door.test.ts`,
  `event-messages.test.ts`, `event-reports.test.ts`, `event-tools.test.ts`,
  `event-designs.test.ts` (and `tests/unit/event-designs.test.ts`),
  `apps/web/tests/event-door.test.ts`,
  `tests/unit/ticket-options.test.ts`, `ticket-b2b.test.ts`,
  `community-event*.test.ts`,
  `apps/server/tests/unit/event-blocks.test.ts`,
  `apps/web/tests/e2e/events.spec.ts`, `event-blocks.spec.ts`, `community-events.spec.ts`,
  `event-door.spec.ts`, `event-messages.spec.ts`, `event-designs.spec.ts` (part A),
  `event-design-choices.spec.ts` (part C).
