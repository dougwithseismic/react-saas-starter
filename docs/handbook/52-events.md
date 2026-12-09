---
title: Events
summary: One event model with an audience (anyone at /events, unlisted by link, or a community space's members). Admin → Events lists every event in a list or grid and edits each on its own page. Events for anyone have server-rendered pages at /events and /events/<slug> designed in the site editor (Event details, Event list and Event card blocks), schema.org Event, the sitemap and site search, and free registration by name and email with a waitlist, a confirmation with the calendar file, a signed registration link that cancels, reminders and the newsletter's double opt-in. Tickets (part B) and check-in (part C) are still to come.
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
  and after it ends the recording, notes and the chat's summary. A sticky bar saves, with
  **Save as draft** and **Publish** for a draft, **Unpublish** and **Save** once published.
  Leaving with unsaved changes asks first. The header has **View** (or **Preview** for a
  draft), **Cancel event** and **Delete**, both confirmed, with the series choice for a date
  in a series.
- **People** (`?tab=people`) lists who registered or answered, with **No account**,
  **Newsletter** and **Came** marks and **Copy who's going**. A registration whose email
  belongs to a member is linked to them.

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
of a draft. A draft's page is only shown to admins, marked, and `noindex`.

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

The head (`eventsHead`) uses the event's title, summary and cover as the share image, and
`eventsSiteStructuredData` writes schema.org `Event` (attendance mode, status, place or
virtual location, organiser, performers, a free offer with availability) and breadcrumbs, or
an `ItemList` on `/events`. `events/sources.ts` puts `/events` and every published event for
anyone in the sitemap, llms files and the site's search, only while its system page is
published.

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

## Sample events

A new site gets two events for anyone beside the community's samples: an in-person meetup
(its venue marked as a sample) and an online workshop with no meeting link, hosted by the
first admin, published on `/events`. They come once, only while the site has no events for
anyone or unlisted (`events.samples_added` in the audit log). The demo login reads them whole
in Admin → Events, venue and map link included, while their words are still the samples'
(`isSampleEvent` in `community/privacy.ts`); an owner's own events are masked as before.

## Seams for parts B and C

Part B attaches a `ticket` product to an event: the register route is where a paid checkout
would branch, `offers` in the structured data is where prices go, and `event_registrations`
has room for an order. Part C adds check-in and reports on top of `event_registrations`'
statuses and the People tab.

## File map

- `packages/db/src/schema/events.ts`, `packages/db/src/schema/community.ts`,
  `packages/db/drizzle/0157_events.sql`: the audience and new fields, `event_registrations` and
  `event_registration_notices`.
- `packages/contracts/src/community-events.ts`: the event, audiences, places, hosts, agenda,
  questions, venue and limits.
- `packages/contracts/src/events.ts`: addresses, the list's filters, what visitors read,
  registration, the system pages, head and structured data.
- `apps/server/src/modules/events/`: `service.ts` (list, page, register, cancel, reminders'
  emails), `routes.ts` (`/api/events…`, `/api/event-registrations…`,
  `/api/admin/event-pages`), `sources.ts` (sitemap and search), `samples.ts`.
- `apps/server/src/modules/community/events.ts`, `event-routes.ts`: the admin writes and every
  audience's series, reminders and replays.
- `packages/emails/src/templates/event.tsx`: the registration emails.
- `packages/contracts/src/site-template/pages/events.ts`: the two system pages.
- `apps/web/src/features/events/admin/`: Admin → Events (`list.tsx`, `editor.tsx`, `draft.ts`,
  `shared.tsx`).
- `apps/web/src/features/events/blocks/`: the three blocks, their shared page parts and
  `events.css`.
- `apps/web/src/features/events/queries.ts`, `prefetch.ts`: data and the loader's prefetch.
- `apps/web/src/features/community/admin/events.tsx`: Admin → Community's pointer card.
- Tests: `apps/server/tests/integration/events.test.ts`, `community-event*.test.ts`,
  `apps/web/tests/e2e/events.spec.ts`, `community-events.spec.ts`.
