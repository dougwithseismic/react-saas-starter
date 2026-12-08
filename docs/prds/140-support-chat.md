# PRD 140: Support chat on the site and in the app, answered from Admin → Support

## Goal

The user, 2026-12-08: "What if there was a chat, like a support chat, and a support section? That
could be on the homepage, and it could also be on the dashboard of the SaaS thing. In admin, we're
going to have support, or maybe an overall dash where we have all of the chats, who's currently on
the site, and just all of this stuff." Then: "You can start it with autopilot, please, and
remember, you can use multiple sub-agents to get the work done faster."

Every buyer of the starter has to talk to their customers. Today they bolt on Intercom or Crisp:
a second bill per seat (and per AI answer), a script on every page, and the conversations in
someone else's database, cut off from the plan, orders and courses that explain who is asking.
Operator Stack already has a real-time channel from our own server, DMs with an inbox, unread
counts, push and batched email, presence in the live room, first-party analytics and agent tools.
This PRD turns that plumbing into support: a chat bubble on the site and in the app, and an inbox
in the admin where the whole team answers, with the customer's account beside the conversation.

## Locked decisions

- **Its own module, not a DM or a chat space.** `apps/server/src/modules/support`, its schema in
  `packages/db/src/schema/support.ts`, its DTOs in `packages/contracts/src/support.ts`. Support
  conversations are read by the whole team, assigned and resolved; members' DMs stay private
  (PRD 118: admins never read members' messages). It reuses the real-time hub, the message
  composer and list patterns, the email sender, the bell and push, never their tables.
- **Who answers.** People with `role = admin`. Content editors (PRD 83 B) don't see Support. The
  read-only demo sees the inbox with each customer masked (name, email, account) and message text
  replaced with "Hidden in the demo", like DMs; it can't reply, note, assign or resolve.
- **Who asks.** Anyone on a public site page, signed in or not, and anyone signed in to the app.
  - A signed-in person's conversations belong to their account.
  - An anonymous visitor gets a random visitor token in an httpOnly, SameSite=Lax cookie
    `support_vid` (a hash is stored, never the token), set only when they send their first
    message: it's the service they asked for, so it isn't gated by the cookie banner, and the
    cookie banner's page lists it as necessary.
  - When a visitor with a conversation signs in or signs up in the same browser, their
    conversations move to the account on the next support request, and the cookie is cleared.
  - Never by email alone: typing an email in the widget doesn't attach the conversation to an
    account with that email.
- **Conversations.** Status `open` (waiting on the team), `waiting` (waiting on the customer) or
  `resolved`. A customer's message reopens a resolved conversation. An assignee (an admin, or
  nobody), the page it started on, the surface (`site` or `app`), the last message's time, and
  read markers for the customer and the team. One open conversation per visitor or account at a
  time in the widget (a new message goes into it); the inbox can hold many per customer.
- **Messages.** Kinds `customer`, `team`, `note` (internal, never shown or sent to the customer)
  and `event` (assigned, resolved, reopened; shown small in both views where public). Plain text
  up to 4,000 characters, links made clickable on display, no HTML. A team message shows the
  admin's first name and avatar to the customer.
- **Real time.** The team gets new conversations and messages over the existing stream
  (`GET /api/realtime`) on an admin-only topic. The customer gets their conversation live:
  signed-in people over the same stream on their conversation's topic; anonymous visitors over a
  visitor stream authorised by `support_vid` for their own conversations only. Every live event
  is also safe to refetch (handle twice), and the widget falls back to polling every 15 seconds
  if the stream can't open.
- **Email when they've left.** The widget asks an anonymous visitor, after their first message,
  "Where can we reply if you leave?" (optional). When a team message isn't read within 5 minutes,
  the customer gets one email with the reply and a link back; more replies in the next 30 minutes
  go in the same email's follow-up, not a new one each time. A signed-in person's link opens the
  app's Support page; a visitor's link carries a single-use token, valid 14 days, that restores
  the visitor cookie in that browser. Reply-by-email (an inbound address) is not in this PRD.
- **Abuse.** Per IP: at most 5 new conversations an hour; per visitor or account: 20 messages a
  minute. A honeypot field on the first message. Admins can **Block** a visitor or account from
  support: their sends are accepted and dropped, and they aren't told. Messages are kept until
  deleted with the account (PRD 134's export and account deletion include them in PRD 143).
- **The bubble never fights the page.** One launcher, bottom-right, on public site pages and in
  the app shell. It sits above the cookie card while that's open, never over the phone tab bar,
  and it hides while a slide-in or popup overlay is open (the site's one interruption a visit
  stays one). It doesn't show in the page editor, the admin, previews or the read-only demo's
  editor frames. Keyboard: it's a button with a name, the panel traps focus and Escape closes it.
- **On by default, off in one click.** Admin → Support → Settings: **Chat on the site** and
  **Chat in the app**, both on for a new site. The settings that shape it (greeting, office
  hours, which pages, suggestions) are part B.

## Acceptance criteria

Part A (the inbox and a working bubble, end to end):

- WHEN an anonymous visitor opens the bubble on a public page and sends a message THEN the system
  SHALL create a conversation with status `open`, set `support_vid`, show the message in the
  panel and show the conversation at the top of Admin → Support → Open within 2 seconds, without
  a reload.
- WHEN an admin replies THEN the visitor's open panel SHALL show the reply live, and the launcher
  SHALL show an unread dot if the panel is closed.
- WHEN the visitor reloads or opens another page THEN the panel SHALL show the same conversation.
- WHEN an admin adds a note THEN the customer SHALL never receive it in the panel, the API or an
  email.
- WHEN a signed-in person opens the bubble in the app THEN the conversation SHALL be tied to
  their account and the inbox SHALL show their name, email, workspace, plan and, where they
  exist, their orders, courses and community profile beside the conversation.
- WHEN a visitor with a conversation signs in THEN that conversation SHALL appear under their
  account in the inbox and in the panel, and no other visitor's conversations SHALL move.
- WHEN an admin resolves a conversation THEN it SHALL leave Open, and a later customer message
  SHALL reopen it.
- WHEN a team reply is unread for 5 minutes and the customer left an email THEN the system SHALL
  send one email with the reply and a link that reopens the conversation in that browser.
- WHEN a content editor or a signed-out caller calls an admin support route THEN the server SHALL
  answer 403 or 401; WHEN a visitor asks for a conversation that isn't theirs THEN it SHALL
  answer 404.
- WHEN the read-only demo opens Admin → Support THEN it SHALL see conversations with customers
  masked and message text hidden, and every write SHALL answer 403.
- WHEN an IP starts a sixth conversation in an hour THEN the server SHALL answer 429.
- WHEN **Chat on the site** is off THEN no public page SHALL load the widget's code.

Part B1 (settings, office hours and the app's Support page):

- WHEN an admin saves a greeting, a reply time ("Usually replies in a few minutes", "under an
  hour", "in a few hours", "within a day") and Team faces in Admin → Support → Settings THEN the
  panel SHALL show the greeting and the reply time before the first message, with up to three
  admins' faces (photo or initial, first name) when Team faces is on.
- WHEN office hours are set and a visitor opens the panel outside them THEN it SHALL say the team
  is away and when it's back, in the visitor's own time ("Back Monday at 09:00"), ask for an email
  with the first message, and still take the message; the inbox SHALL get it as usual. No office
  hours means always open.
- WHEN Which pages is "Only these" or "All but these" THEN the site bubble SHALL show or hide on
  the matching paths (an exact path, or a prefix ending in `*`), and a page without the bubble
  SHALL not load the widget's code. The app bubble follows Chat in the app alone.
- WHEN Help suggestions is on and a visitor has typed at least 3 characters of a message with no
  conversation yet THEN the panel SHALL show up to three matching /docs pages and published
  answers, each a link to the page.
- WHEN an admin types a reply (never a note) THEN the customer's open panel SHALL show
  "<first name> is typing…" within 2 seconds, gone 6 seconds after the last keystroke or when the
  reply lands; WHEN the customer types THEN the open conversation in the inbox SHALL show
  "Typing…" the same way.
- WHEN the team has read the customer's latest message THEN the panel SHALL show "Seen" under it.
- WHEN a signed-in person opens Support in the app THEN they SHALL see their conversations,
  newest first with their status, open one to read and reply (a reply reopens a resolved one),
  search the help, and start a new conversation.
- WHEN the read-only demo saves settings or sends typing THEN the server SHALL answer 403.

Part B2 (after B1): attachments both ways (images and PDFs up to 10 MB, private, through media
storage), push and a sound for signed-in customers on a team reply, the sample conversation
through the site patch labelled as a sample, `/features/support` with its clip.

Part B2 (files, push and a sound, the sample, the feature page):

- WHEN a customer or a teammate attaches an image (JPEG, PNG, WebP, GIF or AVIF) or a PDF of up
  to 10 MB, up to 4 to a message, THEN the system SHALL send it with the message, or on its own
  with no words, and show it in the customer panel, the app's Support page and Admin → Support:
  an image as a picture that opens full size, a PDF as a named card that opens it.
- WHEN a file is larger than 10 MB THEN the server SHALL answer 413; WHEN it's another type
  (whatever its name says) THEN 415; WHEN a customer uploads more than 20 files in 10 minutes,
  or more than 2 at once, THEN 429; WHEN one address, whatever cookies it sends, uploads more
  than 40 files in 10 minutes, more than 4 at once, or more than 200 MB in a day, THEN 429;
  WHEN an upload sends nothing for 20 seconds, or is still sending after 2 minutes, THEN 408.
  The panel and the pages upload 2 at a time and the rest in turn.
- WHEN a blocked contact uploads a file THEN the server SHALL answer 403, and SHALL refuse a
  message that sends files they uploaded before the block; their words go as before.
- WHEN a visitor attaches a file and then signs in THEN the file SHALL still go with the message.
- WHEN a message is on its way THEN a file picked meanwhile SHALL stay for the next one.
- WHEN anyone but that conversation's customer or the team asks for a file THEN the server SHALL
  answer 404; a note's file SHALL never reach the customer; a file SHALL be served same-origin
  with `nosniff` and never cached publicly, and an image with `Content-Security-Policy:
  default-src 'none'; sandbox` (not a PDF: browsers show a blank page for one under any such
  policy).
- WHEN an image is sent THEN the system SHALL keep it as WebP without its metadata (location,
  camera), with a smaller copy for the conversation.
- WHEN a file is never sent, or its message is deleted with the conversation or the account,
  THEN the system SHALL delete it after a day: its bytes first, then its row, so bytes that
  couldn't be removed are tried again on the next sweep.
- WHEN the read-only demo opens a conversation with files THEN it SHALL open them as the team
  does: demo admins see customers' files, though the words are hidden (the demo is open by
  design). Its team uploads SHALL answer 403; as a visitor it uploads under the same limits as
  anyone, which also keep it from being used as a file host.
- WHEN a team reply to a signed-in customer with notifications on is still unread 10 seconds
  later THEN the system SHALL send one push per reply that opens the conversation; a note SHALL
  never push.
- WHEN a team reply arrives while a signed-in customer has the site or app open THEN the system
  SHALL play a short sound, unless they muted it in the panel; the panel SHALL offer
  **Turn on notifications** to a signed-in customer who hasn't.
- WHEN the site patch or a site reset runs THEN the inbox SHALL get one sample conversation,
  labelled **Sample data**, once; a second run SHALL add nothing.
- WHEN anyone opens `/features/support` THEN they SHALL see the feature page with its clip, and
  the feature SHALL be listed in the Features menu and on /demos.

Part C (user ask 2026-12-08: "be able to have multiple chats. If one has been resolved, then
they can either go back to the chat and see the history ... and/or create a new chat. We can
only have one chat open at a time."): several chats, one open.

- WHEN a customer or visitor has a conversation that isn't resolved THEN the bubble and the
  app's Support page SHALL show it as theirs, and the server SHALL refuse a new one (`fresh`)
  or a reply into another, resolved one with 409; the bubble and the page then show the open
  one, keeping what was written.
- WHEN their latest chat is resolved THEN the bubble SHALL show its history with Start a new
  chat; writing below it reopens it within `reopenHours`, as before, and starts a new one after.
- WHEN they open Your chats in the bubble THEN it SHALL list every chat of theirs (this
  browser's for a visitor, the account's when signed in), newest first with its status and
  unread replies, and open one to read its whole history; an older resolved chat reads there
  without a composer.
- WHEN a chat is open THEN the app's Support page SHALL offer Go to your open chat instead of
  New conversation, and a resolved chat's composer there SHALL point to the open one instead.
- The team can still reopen any chat from Admin → Support; the rule is for customers.

## Tasks

Part A, in order (the contract first, then three chunks in parallel):

1. **Contract** (lead): the schema and migration (`support_visitors`, `support_conversations`,
   `support_messages`, `support_blocks`, `support_email_links`), `packages/contracts/src/support.ts`
   (DTOs, limits, statuses, real-time event names), the route map below, the settings keys.
2. **Server** (lead): `modules/support` with the visitor routes
   (`GET /api/support/me`, `POST /api/support/messages`, `POST /api/support/read`,
   `POST /api/support/email`, `GET /api/support/stream`, `GET /api/support/link/:token`) and the
   admin routes (`GET /api/admin/support/conversations?status&assignee&q`,
   `GET /api/admin/support/conversations/:id`, `POST …/:id/messages` (reply or note),
   `PATCH …/:id` (status, assignee), `POST …/:id/read`, `POST /api/admin/support/blocks`,
   `GET|PUT /api/admin/support/settings`), the claim on sign-in, the unread-reply email job,
   rate limits, the demo masks, audit entries, integration tests.
3. **Admin inbox** (builder): Admin → Support in the sidebar with an open count; the list (Open,
   Waiting, Resolved, All; Mine, Unassigned; search), the conversation with reply and note
   composers, assign, resolve and reopen, Block, and the customer panel; live through the stream.
4. **Widget** (builder): the launcher and panel for public site pages and the app shell, the
   email ask, unread dot, live updates with the polling fallback, placement rules above,
   lazy-loaded so pages pay nothing until it's opened (only the launcher button renders first).

Part B (after A, shipped as B1 then B2): Admin → Support → Settings (greeting, office hours and "usually replies in",
which pages show the bubble, team faces), offline mode outside office hours, help suggestions
from /docs and /answers as the visitor types, the app's **Support** page (your conversations,
search the help, start a new one), push and a sound for signed-in customers, a sample
conversation through the site patch labelled as a sample, `/features/support` with its clip,
the handbook page and the changelog.

## Implementation Notes

### Part A — live 2026-12-08 (349c9612, #289, migration `0145_support`)

What was built:
- `apps/server/src/modules/support`: contacts, conversations, messages, internal notes,
  assignment, resolve and block, with DTOs in `packages/contracts/src/support.ts` and the
  schema in `packages/db/src/schema/support.ts`. Admin routes check `role` on the server.
- Visitors are known by the `support_vid` cookie and stand in the inbox as `visitor-<contactId>`;
  signed-in customers are their account, with plan, workspace and recent activity beside the
  conversation.
- Live both ways over the SSE hub: topic `support:<conversationId>` for the visitor and
  `staff:support` for the inbox, one event (`support.changed`) that invalidates the queries.
- `apps/web/src/features/support`: `host.tsx` mounts on every page and lazy-loads the launcher;
  the panel loads on first open and stays mounted. The site bubble shows by default, the app
  bubble is a setting (`widget.appChat`).
- Blocking a contact keeps their messages but hides them from the inbox, so unblocking restores
  the history and nothing they sent is lost.
- Reply emails: a 60-second sweep with an in-flight guard claims unread staff replies atomically
  (`notEmailedSince`), so each reply sends at most one email. The link token is stored as a
  sha256 hash, lasts 14 days and stays reusable for 24 hours after its first use, because mail
  scanners open links before people do. It sets the cookie and redirects to `?support=open`.

What the full end-to-end run turned up (97 failures, fixed before merge):
- On phones the bubble sat over the community Report and Mute popovers. It now steps aside while
  any dialog, popover or sheet is open on the page (`:root:has(...)` in `launcher.css`), except
  its own panel.
- `useSiteChat` subscribed to the query cache directly, and the cache tells listeners at once,
  even while another component renders, so React warned about an update during render. The
  listener is now deferred with `notifyManager.batchCalls`, as TanStack's own hooks do.
- A navigation could cut the launcher's code load short and reach the route's error boundary.
  The lazy import now falls back to no bubble.
- The reply announcer was an always-present `role="status"`, which made `getByRole('status')`
  ambiguous in 12 specs. It renders only with a conversation, without the role.
- WebKit logged `/api/support/me` fetches cut short by navigation; the shared `stubShell`
  answers it with the app bubble off.
- The rest were load timeouts that passed on rerun.

Production checks (web and server deployed 14:38Z):
- `GET /api/support/me` returns 200 with the widget settings and no contact for a new visitor.
- A bad email link redirects 302 to `/?support=open` and sets no cookie.
- The admin inbox endpoint returns 401 signed out.
- Migrations are up to date.
- The bubble opens on /pricing; Admin → Support renders its empty inbox; /changelog lists the
  entry.
- No test conversation was sent in production, to keep its data clean.

Still open:
- Part B (settings, offline mode, help suggestions, the app's Support page, push, the sample
  conversation, `/features/support`, typing, seen marks and attachments).
- UX rows from this build: the bubble against the install prompt and toasts on phones, Enter
  sending on phones, and an app run with the app bubble on.

### Part B1 — live 2026-12-08 (676a0bc7, #292, migration `0147_support-settings`)

- Admin → Support → Settings: the greeting, the reply time, team faces, help suggestions, office hours (per day, later hours, a time zone) and which pages show the bubble. A save sends only what changed.
- The bubble: the greeting and faces, away outside office hours with the time it's back in the visitor's own zone and a box for their email, help suggestions from `/api/site/search` while a visitor writes their first message, typing both ways and Seen. Typing is a fleeting `signal()` on the realtime hub, never stored.
- The app's Support page at `/account/support`: a signed-in customer's conversations, a new one at `/new`, replying into an older one; another customer's is refused. The bubble doesn't show on it.
- `refreshLive` (`apps/web/src/lib/refresh-live.ts`) restarts a query still on its first fetch instead of joining it, so a live event that lands mid-fetch isn't lost; the Support page, the bubble, Admin → Support and the community's live updates use it.
- The route's path is written out (`"/account/support"`, the value of `supportPagePath`): the design manifest reads paths as written, and docs coverage missed the screen while it was a variable.
- Rebased onto 141 A and 142: the Agent card's button is "Save name", so Settings doesn't have two buttons called Save.
- Gate: web 1513, server 1551/1551, build, styles, coverage (screens 103/103); full e2e 1840 passed with 32 failures, all outside support, while the machine's load was about 100; all 30 locations passed on a re-run at normal load.
- Production, 2026-12-08: `/api/support/me` returns the new widget fields (so 0147 ran); in the demo Settings shows every section and `/account/support` shows "No conversations yet" with New conversation.
- Open: help suggestions and 142's `search_help` search the same docs and answers separately.

### Part B2 — live 2026-12-08 (c0fd11ab4, #293, migration `0148`)

- Files both ways: images (re-encoded to WebP without metadata, with a pixel limit) and PDFs (checked by their first bytes) up to 10 MB, claimed by a message inside the send's transaction; customers open only their own conversation's files, notes' files stay with the team. Push to a signed-in customer for a reply, a sound with its own toggle, the sample conversation (`installSupportSample`, labelled Sample data), and `/features/support` with its clip.
- The review before merge found six things, all fixed before it shipped:
  - Blocked contacts could still upload and claim files.
  - New visitor cookies each got a fresh upload allowance. There's now a per-address limit and a daily byte cap (`supportFileLimits.fromAddress`).
  - Slow uploads could hold the shared upload budget. Each customer now has two uploads at a time at most, and a stall or read timeout drops the rest.
  - The sweep deleted rows before bytes. It now removes the bytes first.
  - Images get the `default-src 'none'; sandbox` header.
  - A visitor who signed in after attaching lost the file. Now they keep it.
  - The admin composer dropped files picked while a reply was sending. It keeps them now.
- PDFs don't get the sandbox header, because Chromium shows a sandboxed PDF as a blank page. They keep their exact type and `nosniff`.
- The demo can open customers' files (user, 2026-12-08: the demo is open to everyone); the address limits stop it being a free file host.
- Production, 2026-12-08: a visitor's 16 px PNG came back as a 66-byte WebP with `content-security-policy: default-src 'none'; sandbox` and `nosniff`, and showed under its message in Admin → Support. The site patch added `/features/support`, refreshed /, /features, /demos and /pricing, and added the sample conversation. A second dry run had nothing left to do.

### Part C — live 2026-12-08 (0e2b9d546, #295, no migration)

- One open chat per contact: `send()` takes `pg_advisory_xact_lock(140, hashtext(contact.id))` and checks inside its transaction, so two sends at once open one chat (the other gets 409, `supportOneOpenMessage`). `mine()` lists the open chat first, so the app's Support page always has it.
- The bubble: Your chats, with each chat's history, and Start a new chat under a resolved one. An open chat that isn't the bubble's own is written into by its id. On a 409, `useOneOpenRefusal` refetches and shows the open chat, keeping what was typed. `support.changed` refreshes the list and the open thread.
- The page: a resolved conversation with another one open says "Go to your open chat" instead of offering a box.
- Gate: on top of B2, web unit 1524, server 1553/1553, build, styles and coverage. Full e2e: 1881 passed and 2 mobile tests outside support failed at a load of about 29; both passed on re-run. After B2's fixes, types, lint, the three support suites, 92 web support tests and 29 support e2e passed again.
- Production, 2026-12-08: a visitor with an open chat sending `fresh` got 409 with the message, and `/support/conversations` listed the open one. In Chrome, Your chats listed a resolved chat with Start a new chat.
- Open: the reply email's link opens the open or latest chat, not the one it's about (backlog follow-up). A check conversation, "Production check of attachments and one-open chats", is still open in the inbox: resolving needs the owner's passkey.
