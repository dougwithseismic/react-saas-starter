# PRD 141: Who's on the site now, and a "Right now" overview

## Goal

The user, 2026-12-08: "In admin, we're going to have support, or maybe an overall dash where we
have all of the chats, who's currently on the site, and just all of this stuff."

An owner opening the admin should see the business moving: who's on the site this minute and
what they're reading, which chats are waiting, and today's sign-ups and sales. Intercom and Crisp
show a visitor list; we can show more because the visits, accounts, orders and courses live in
the same database.

## Locked decisions

- **From first-party analytics, under the same consent.** "On the site now" is a session with an
  event in the last 5 minutes (`analytics_events` or its sessions table). Where the cookie banner
  is opt-in, visitors who haven't said yes are counted, never listed. No new tracking cookie.
- **Kept fresh by a light beat.** While a tab is visible, the analytics client sends an
  `engagement` beat at most once a minute (only where analytics is allowed), so a reader on one
  page for 10 minutes stays "now". Hidden tabs stop beating.
- **Admin → Live** (a sidebar entry under Support once PRD 140 lands; until then under
  Analytics): one row per visitor now with the page they're on, pages this visit, where they came
  from (referrer or campaign), country, device, time on site, and, when signed in, their name,
  plan and workspace linking to Admin → Users. It refreshes every 10 seconds (or live, if the
  stream carries it cheaply). Admins only; the read-only demo sees it masked.
- **Right now on Admin → Overview.** A strip at the top: visitors now, open chats (from PRD 140,
  shown once it's live), sign-ups today, orders and revenue today, an event on now, and an open
  incident from /status, each linking to its screen.
- **Say hi** (part B, after PRD 140 A): from a row in Live, an admin starts a conversation that
  opens in that visitor's bubble with their first message. Only for visitors whose browser has the
  widget on that page; never an email.
- **The team's presence** (part B): admins with the admin open in the last 2 minutes count as
  "here"; the widget says "We're here" or the office hours from PRD 140 B.

## Acceptance criteria

- WHEN a visitor who allowed analytics reads a page for 10 minutes THEN Admin → Live SHALL list
  them throughout, on that page.
- WHEN a visitor hasn't said yes under an opt-in banner THEN Live SHALL count them in the total
  and SHALL NOT list them.
- WHEN a visitor closes the tab THEN they SHALL leave Live within 6 minutes.
- WHEN an admin opens Admin → Overview THEN the Right now strip SHALL show today's sign-ups,
  orders and revenue matching Admin → Analytics for today.
- WHEN a content editor or the read-only demo calls the live route THEN the server SHALL answer
  403, or masked rows for the demo.

## Tasks

Part A: the beat in the analytics client, `GET /api/admin/live` (visitors now, counts) in the
analytics module, Admin → Live, the Right now strip on Overview, tests, the handbook's analytics
and admin pages, the changelog. Part B (after PRD 140 A): open chats in the strip, Say hi, the
team's presence for the widget.

## Implementation Notes

Part A shipped 2026-12-08 in 38b41812 (PR #290, merged together with #291), no migration.

- Admin → Live (Growth): everyone with a page open in the last 5 minutes, refreshed every 10 seconds, with the count, the device split, a 30-minute chart and the top pages, sources and countries. Tabs whose visitor hasn't answered the cookie banner send an anonymous `POST /api/presence`: counted per tab, never listed, nothing stored.
- Right now on Admin → Overview: on the site now, sign-ups, orders and takings today with sparklines and a change against yesterday by the same time, plus the event on now and an open /status incident.
- `GET /api/admin/live` in `modules/analytics`, admins only (checked on the server by `role`), masked in the read-only demo.
- Production, 2026-12-08: in the demo Live showed 0 visitors and "+ 1 page open, no cookie answer yet" (the checking tab); the signed-out API answers 401.
- The batch gate's full e2e first failed 47 tests, nearly all on the phone project, while the machine's load average was 65 to 88; all 46 locations passed on a re-run at normal load.
- Open: presence lives in per-process memory (a second API replica needs a shared store); an unlisted tab back after 5 quiet minutes starts a new stay; the open-chats tile waits for part B.

Part B live 2026-12-08 in 80c744e69 (PR #294), no migration.

- Open chats: `openChats` is support's open count (`supportOpenCount`); the strip shows it as a row linking to Admin → Support, hidden at none.
- Say hi: `POST /api/admin/live/hello` (admins, step-up, audited as `support.hello_said` without the words, 10 a minute per admin) keeps the hello in memory for 30 minutes; the visitor's next beat answers 200 `{hello: true}` (the beat is now sent with `fetch` so its answer can be read), and the bubble takes it with `POST /api/support/hello`, which makes the conversation then (in their open one if they have one, under part C's per-contact lock, so never a second open one), assigned to the admin and marked emailed so it never is. It shows as a peek above the chat button, never opening the panel by itself. Only where the bubble shows on the visitor's page (`bubbleOn`), else 409.
- Presence: the admin shell pings `POST /api/admin/support/here` each visible minute; `widget.here` is true while an admin was heard from in the last 2 minutes, and the bubble says "We're here" instead of the office hours.
- Open: hellos and presence are per-process memory like part A's tabs; Live stays under Growth (moving it under Support is a nav change left for later).
- After review: the hello goes in through the support service (`support.hello`, sharing the reply's `teamReplied` step), leaves a question waiting on the team open and unread, and is marked emailed and pushed only when no reply before it is still owed; a signed-in visitor's chats are claimed before it; a hello is waiting, taking or opened, and another is refused until it's in; the bubble skips taking one while a message is on its way; the beat counts visible seconds across pages; Live shows a visitor's open chat in place of Say hi (by account, or the support cookie their beats carry), gives the demo stand-in row ids, and knows the app's screens by `supportAppPaths`.
- Gate on 5710c1f39: server 1569/1569, web unit 1537, build, styles and coverage passed; full e2e 1888 passed, 135 skipped, 1 failed (mobile WebKit reviews.spec, a fetch aborted on navigation), which passed alone.
- Production, 2026-12-08: the demo's Right now strip shows Open chats (2) linking to Admin → Support; Live lists a Chat column; `POST /api/admin/live/hello` answers 401 signed out and 403 for the demo; `POST /api/admin/support/here` answers 401 signed out; a signed-out `POST /api/support/hello` with nothing waiting answers `{hello: false}` and sets no cookie. A hello landing in a real visitor's bubble wasn't tried in production, since sending one needs an admin's passkey; the integration and e2e tests cover it.
