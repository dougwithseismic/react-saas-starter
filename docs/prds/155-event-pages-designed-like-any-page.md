# PRD 155: Event pages designed like any page, filled from the event

## Goal

The user, 2026-12-10:

- "With our events, I want to have the full-page experience for events, which we do, but we
  should be able to do page templates. These page templates are going to be the full WYSIWYG
  Framer experience, same as the page guides, builders, and stuff. We should be able to pull in
  all of the properties of an event and other stuff here."
- "from the events editor, page editor, or whatever template editor, we should be able to
  preview a specific event if there is one. We'll have custom data, just like the email builder
  editor."
- "for the events, we can edit the event templates, and the templates in a page are much
  better. We have great UX to know that we can choose a template for a specific event that we
  have a default events template, all of this. From a UX point of view, it's very easy to
  understand what's going on."
- "We also need this same tip-tap or WYSIWYG Markdown-style experience that we have for
  building... what I don't want is this inline events thing on its own where we can't set
  anything. I'd rather see it in a fully fledged way, maybe even the preview event of the page."
- "Just in general, we should have this dynamic setup where, for everything that we have, like
  an event or whatever, maybe we can dynamically get these into the page builders."

Where things stand on 2026-12-10, after PRD 147:

- `/events/<slug>` is one system page, **Event page** (`events/event`), designed once in the site
  editor. Almost all of it is one block, **Event details**: cover, title, summary, when, venue,
  description, hosts, agenda, questions, refund policy and the registration or tickets box, with
  a few toggles. Nothing inside it can be moved, restyled or replaced, and every event looks the
  same.
- The editor shows the newest event (or a sample) in that block; there's no way to pick which.
- The only data words in the editor are the plan tokens (`{plans.count}`, `{plan.pro.price}`),
  filled from `billing.ts`, and the pricing card's bound fields.
- An event's description, getting there, refund policy and host bios are typed as Markdown into
  plain boxes; products and answers already use the rich text editor (PRD 97).

Done means:

- An admin designs an event page the way they design any page: every word, picture and button
  is a layer they can move and style, and the event's facts (title, date, venue, cover, price,
  places left, hosts…) are **fields** placed into those layers, drawn on the canvas with a real
  event's values.
- They pick which event the canvas shows, from the editor's top bar, and the page is filled in
  live as they switch.
- They can keep several designs (a workshop, a conference, a meetup), mark one as the default,
  and choose a design per event from the event's own editor, with **Edit design** and
  **Preview** one click away, so it's obvious which design an event uses and how to change it.
- The event's long text is written in the rich text editor.
- The same field set later fills products, courses and booking types (PRD 156) and event emails
  (part E).

## Locked decisions

### Fields come from our own data, not from collections
- **Sources are the product's typed data, defined in code.** An event first; then products,
  categories, courses, booking types and posts (PRD 156). This keeps the 2026-11-29 decision
  (no CMS collections): an admin designs how our data looks; they don't define new data.
- **One registry** (`packages/contracts/src/data-fields.ts`): each source lists its fields with a
  key, a label, a group, a kind (`text`, `rich`, `date`, `image`, `link`, `number`) and how to
  read it from the source's public shape (`PublicEvent` for an event). The page editor, the
  server render, the checks and the email editor all read this list. There is no second list.
- **Event fields (part A):** title, summary, description (rich), cover (image, with its alt),
  starts (date, time, day and month, and "Thu 14 Jan · 18:00–20:00 GMT" as **When**), ends,
  doors open, time zone, format (Online / In person / Hybrid), where (venue name or address),
  venue name, address, map link, getting there, accessibility, category, tags, places left,
  going, capacity, price ("From £20", "Free"), status ("Cancelled" or empty), repeats, refund
  policy, register link (`#register`), calendar links (Apple/Outlook file, Google), page
  address, replay link, first host's name, photo and line. Lists (all hosts, the agenda, the
  questions) are blocks (part B), not fields.

### In the editor
- **A field is inserted, never typed from memory.** Text, Heading and Button words get an
  **Insert field** control (the text toolbar and `{` while typing), grouped as the registry
  groups them, which drops a chip. The chip is drawn with the previewed event's value and a
  dotted underline (as plan tokens are); double-click edits the words around it. Stored as
  `{event.title}` in the words, so translations, copy edits and agents keep it.
- **Pictures and links bind in the Style panel.** An Image's picture, a Section's or Stack's
  background picture, and a Button's or link's address get **From the event** with the
  matching fields (Cover for a picture; Register, Calendar, Map, Page, Replay for a link). A
  bound prop shows the field with a lock, the way pricing cards show "From billing.ts", and
  **Unlink** puts a fixed value back.
- **Empty fields hide their layer.** A layer whose words are only fields, or whose picture or
  link is bound, isn't drawn on the live page when the field is empty (no doors time, no
  cover). The Style panel says so ("Hidden when the event has no cover") and the canvas draws it
  faded with that note, so nothing vanishes silently while designing.
- **Preview with a chosen event.** The editor's top bar on an event design shows **Previewing:
  <event> ▾**, listing the sample event and every event (upcoming first, drafts marked), with
  search. The choice is in the address (`?event=<id>`), so a link from an event's editor opens
  the design showing that event. With no events, the sample event fills it and says so.
- **Checks** say when a field isn't one the source has ("{event.titel} isn't an event field")
  and when a design has no register button or tickets box on an event that takes
  registrations.

### On the site
- **The server fills the fields in**, so the page's HTML, its search snippet and its share
  preview carry the event's real words. Structured data (schema.org `Event`) stays as it is.
- **Unknown or misplaced tokens show as typed**, as unknown plan tokens do today, and a field
  on a page that isn't an event design draws as typed in the editor with a Checks note.

### Designs (part C)
- **A design is a page.** An event design is a system page like **Event page**, edited in the
  same editor, listed in Admin → Pages under its folder and in Admin → Events → **Designs**.
  The existing **Event page** becomes the first design and the default.
- **Each event has a design**, chosen in its editor's **Page design** card: the design's name
  with a small preview, a select of the designs ("Default (Event page)" first), **Edit design**
  (opens it previewing this event) and **Preview** (the event's page). An event left on Default
  follows whatever is the default later.
- **Designs** tab: each design with its preview, how many events use it, **Set as default**,
  **Duplicate**, **Rename**, **Delete** (confirmed; its events move to the default, named in the
  dialog). New design starts from the default or a starting design (part B).

### Rich text (part D)
- Description, Notes and the chat's summary use `MarkdownEditor` (PRD 97), as a product's
  description does. Stored as Markdown, unchanged, so emails, the API, agent tools and the feed
  read the same text. Getting there, accessibility, refund policy, answers and each host's line
  stay plain: the page draws them as plain text, so formatting there would show as symbols.

### Emails (part E)
- **The same fields in event emails.** The event email kinds (confirmation, reminder, ticket,
  after-event) and messages to an event's attendees get the event's fields in **Personalise**
  (`{{event.title}}`, `{{event.when}}`, `{{event.where}}`, `{{event.url}}`…), from the same
  registry, drawn with the previewed event on the canvas.
- **No per-event email designs.** One design per email kind, filled per event, is what
  Eventbrite and Ticket Tailor ship. Per-event email designs go to the parking lot.

## Parts

- **Part A: event fields in the editor and the live page.** The registry with the event's
  fields; `{event.*}` tokens resolved against the page's event on the canvas and on the server;
  Insert field in the text toolbar and on `{`; From the event for pictures, backgrounds and
  links; hide when empty; **Previewing** in the top bar with `?event=`; checks. Works on today's
  Event page, so the admin can already replace parts of Event details with their own layers.
  No migration. L.
- **Part B: the Event details block in pieces, and starting designs.** Register (the form or
  the tickets box), Add to calendar, Hosts, Agenda, Venue (map, getting there, accessibility),
  Questions, and Countdown, each reading the page's event (or picking one on another page).
  The template's Event page rebuilt from bound layers and these blocks; two more starting
  designs (a workshop with a big date, a conference with speakers first). Event details stays
  for pages that use it. M.
- **Part C: several designs, one per event.** Designs as system pages for the `event` source,
  the event's design column (migration), Admin → Events → Designs, the event editor's Page
  design card, `/events/<slug>` served with the event's design, delete moving events to the
  default, the site patch. M.
- **Part D: rich text for an event's long fields.** Independent of A–C. S.
- **Part E: event fields in event emails.** After part A's registry. S.

## Lanes

- Part A (lead): `packages/contracts/src/data-fields.ts` (new), the token resolver next to
  `plan-facts.ts`, the site kit's text, image and link rendering, the editor's top bar and Style
  panel, the events system page loader. No schema change.
- Part D (builder): `apps/web/src/features/events/admin/editor.tsx` only. Runs now, beside A.
- After A merges: part B (`features/events/blocks`, the site template's events pages) and part C
  (pages and events modules, migration, the event editor's Page design card) run side by side;
  C touches `events/admin/editor.tsx` after D has merged.
- Part E after A: `packages/contracts/src/emails.ts` variables and the email editor's
  Personalise list.

## Acceptance criteria (part A)

- WHEN an admin edits the Event page and opens Insert field in a Text, THE editor SHALL list the
  event's fields by group and insert the chosen one as a chip drawn with the previewed event's
  value.
- WHEN the admin picks another event in **Previewing**, THE canvas SHALL redraw every field
  with that event's values without saving anything, and the address SHALL carry `?event=<id>`.
- WHEN a visitor opens `/events/<slug>`, THE server-rendered HTML SHALL contain the event's
  values in place of every `{event.*}` token, and no braces.
- WHEN an Image's picture is bound to Cover and the event has no cover, THE live page SHALL not
  draw the image, and THE editor SHALL draw it faded with "Hidden when the event has no cover".
- WHEN a Button's link is bound to Register, THE live page SHALL link to the event's
  registration or tickets box.
- WHEN a page that isn't an event design holds `{event.title}`, THE editor's Checks SHALL say
  the field has no event there, and the live page SHALL show it as typed.
- WHEN the read-only demo viewer opens the Event page, THE Previewing picker SHALL work (it
  changes nothing) and saving SHALL stay refused.

## Implementation notes

### Part A (LIVE 2026-12-10, db8506a40, #345, no migration, no site patch)
- Field tokens `{event.*}` from `packages/contracts/src/data-fields.ts` resolve in every
  block's words, links (`SiteLink`) and pictures (`useMediaImage`) through
  `PageDataProvider` in `apps/web/src/features/site/kit/page-data.tsx`, on the server and
  the client. Unknown names get a "Did you mean …?" note (`closestField`, aliases and
  keywords) with a one-click fix.
- Picking a field: type `{` in any words on the canvas or in the Style panel for a searchable
  list with each field's value (`components/token-suggest.tsx`, shared with the email
  builder's `{{`), or the **Insert field** button (Popover + Command with search). Filled-in
  fields show as blue chips in the editor only; an empty field shows its name in a dashed chip.
- **Previewing** is a bar over the canvas (`EventPreviewBar`), not in the toolbar: search
  your events (upcoming and past, drafts too) or the sample event, open the event's page or
  its editor. The address carries `?event=<slug>` (slug, not id, as built).
- Hide-when-empty: a layer whose bound field is empty is hidden on the site and drawn faded
  in the editor with the reason (`data-field-hidden`, `hiddenNote`).
- Changed from the criteria: the "field has no event here" warning lives in the Style panel
  next to the words, not in Checks.
- The user's call (2026-12-10): content editors may see draft and unlisted events in the
  Previewing menu ("I don't mind that").
- Production, as the demo viewer: the Event page editor shows the Previewing bar with
  "Live workshop: plan your launch", and its search lists the sample event plus the upcoming
  events; `/events/launch-workshop` is 200 with header and footer and no `{event.` in the
  HTML. The template's Event page still uses Event details, so there are no chips on it
  until part B rebuilds it from bound layers.
- Open: none for A. The editor canvas draws no site header or footer (the user doesn't want
  them there).

### Part B (LIVE 2026-12-10, d4b84ac6b, #348, no migration, site patch replaces an unedited Event page)

- Built: event blocks in Insert → Event (Register, Add to calendar, Hosts, Agenda, Venue,
  Questions, Event text, Event countdown). Each shows the page's event, or one picked in its
  panel on any other page; a block whose event has nothing for it is left off the site and
  drawn faded in the editor with the reason. A picked block's own words fill `{event.*}` from
  its own event. The template's Event page is built from these blocks, with an On now / Ended
  chip and Watch the replay. Starting designs Workshop and Conference
  (`eventStartingDesigns`) are part C's `eventDesignStarters`, and a design made from one
  takes the default's page settings. Event details stays in Insert and keeps working.
- Site patch: replaces `/events/event` in place (same id, the old copy kept as a version) when
  the site hasn't edited it; an edited one is left unless `--replace events/event`.
- Review (fresh agent): no must-fix; fixed a Register box on another page sending the visitor
  to the event's page (it now confirms in place with `?registration=`), a picked block's words
  filling from the page's event, starter designs dropping the default's page settings (a
  password or access rule would not have carried), a pick of the previewed event looking like
  "this page's event" (now "Always shows <event>, on every event's page"), and the demo
  viewer's "No event … any more" note.
- Gates: full e2e 2216 passed on the pre-fix head (chat-spaces:927 passes alone, rich-text:548
  passes 5/5 on the branch and on main: load); fix head: event specs 51 passed on desktop and
  mobile, web unit 1685, integration 4/4 (event designs, events, translations, community
  events), server unit 1481/1482 (the 50 ms redaction timing test at 52 ms under load). The
  full integration run found bookings-calendar failing on main too, an afternoon-only test
  bug, fixed on main in 1087b31cb.
- Production: deploys SUCCESS 18:32Z; the site patch replaced `/`, `/features`,
  `/features/hooks`, `/customers/this-site` and `/events/event` (all unedited) and left
  `/store/product` (unpublished changes); a second dry run finds 162 up to date.
  `/events/launch-workshop` draws the new page (details, Hosts, Agenda, Venue, Questions, the
  Register box with places left, Add to your calendar); Admin → Events → Designs draws the Event
  page with the sample event for the demo viewer; `/api/admin/event-designs` lists the
  Workshop and Conference starters. The viewer has no New design button, so making one from a
  starter wasn't tried in production.
- Open: on phones the Register button keeps saying "Register" after registering until the
  page reloads; the breadcrumb's `<nav>` has no aria-label (layout layers can't carry one);
  `event-designs.spec.ts` (part A) still waits 5 seconds for "Saved", which can fail under load.

### Part C (LIVE 2026-12-10, 628eb4aae, #347, migration 0177_event-designs, no site patch)

- Built: event designs are pages under `events/event/…`; each event and series has a nullable
  `design_id` (ON DELETE SET NULL) and `site_settings.design_defaults` names the default.
  `/events/<slug>` draws the event's own published design, else the published default, else
  the Event page. Admin → Events → Designs lists every design drawn live with the next event,
  with use counts and Default/Draft badges; New design copies the default's draft and page
  settings (head code, share image, noindex, site search, password, access), Duplicate the
  same; delete refuses the default and the Event page and moves that design's events and
  series to the default. The event editor's Page design card saves on choose, asks about
  later dates in a series (past dates never change), and links to Edit design (previewing
  this event), Preview and All designs. Agent tools `list_event_designs` and
  `choose_event_design`. Admins only; the demo viewer reads with event titles masked.
- Review (fresh agent): no must-fix; fixed a lock-order deadlock between a series' "and
  following" edits, choosing a design and deleting one (now series, then dates, then the
  design's page, with a 409 if a series chose the design mid-delete), copies dropping page
  settings, "and following" changing past dates, an unlocked moved list, and an orphan draft
  when publishing a new design fails.
- Gates: full e2e 2206 passed (three load flakes pass alone on this branch and on main; the
  card's preview test now scrolls to the card, which a phone draws below the fold), server
  unit 1478/1478, integration 331/331 after the designs test put site settings back as it
  found them (a leftover row broke the translations test through the 10-second settings
  cache).
- Production (demo viewer): Designs lists the Event page as the live default with its preview
  drawn; an event's Page design card shows Default (Event) and Event, disabled read-only, the
  preview ready and Edit design at `/admin/pages/<id>/edit?event=operators-meetup`;
  `/events/launch-workshop` and `/events/operators-meetup` are 200 with header and footer.
- Open: `eventDesignStarters` is empty until part B lands its starting designs. The viewer's
  previews show the sample event, since titles are masked for them. Left as the review found
  them: the migration's foreign keys validate in its transaction (fine at today's sizes), and
  events with their own live design are left out of the sitemap when neither the default nor
  the Event page is live.

### Part D (LIVE 2026-12-10, c9f54f8ff, #344, no migration)
- Admin → Events → an event: Description, Notes and The chat's summary are the rich text editor
  (kinds `event-description`, `event-notes`, `event-chat-summary`), with the same length limits,
  read-only for the demo viewer, and a link to the event's own page resolving relative links.
- Production, as the demo viewer: an event's editor shows the three rich editors, not editable.
- Open: none for D. The plain fields stay plain until the page draws Markdown for them.

### Part E (LIVE 2026-12-10, dfeb4a653, #349, no migration, no site patch)

- Built: an event's emails (registration confirmation, reminders and changes, tickets, after the
  event, messages to attendees) take part A's event fields as `{{event.*}}`: Personalise lists
  them by group with the previewed event's values, `{{event.` suggests them in words, subject and
  preview text, and Checks names the nearest field for a mistyped one, in the subject and
  preview text too. Each email fills from its own event as it sends (the event's time zone,
  absolute links, an empty or unknown field blank, never braces; one-line subjects capped at
  300). The canvas previews with the next upcoming event in a **Previewing** bar shared with the
  page editor (`?event=`), and the preview and test send carry only the fields the draft uses.
  The demo viewer sees the sample event, and a message's preview hides the real event's name.
- Review (fresh agent): one must-fix, a long description or a non-Latin calendar link failing
  preview and test send with a 400 (the 5,000-character cap on every field sent); fixed with
  only-used fields and a 100,000 cap. Also fixed: dotted names with `_`, digits or `-` going out
  as braces, multi-line subjects in attendee messages, typos in subject and preview text not
  checked, the unknown-field error's wording. The long-description test then found filled words
  past a saved design's limits replaced by the block's default; they're kept now (saved designs
  are still held to the limits).
- Gates: full e2e 2223 passed (four load flakes pass alone on the branch and on main), server
  unit 1491/1491, integration 329/331 (two bookings tests failing on main too: an
  afternoon-only test bug, fixed on main in 198d5e428), web unit 1688.
- Production (demo viewer): the Event email editor draws the confirmation with the sample event
  under **Previewing: Sample event**; the viewer's Insert panel is read-only, so Personalise
  wasn't opened there. Email sending is off in production (no RESEND_API_KEY), so no send was
  tried.
- Open: a new attendee message still starts with the event's title, time and place typed in
  rather than as fields; a demo viewer can open a saved message and read a real title written
  into its design (PRD 147, before this part); server-only renders (share links, History,
  agents) use the emails package's own sample event.
