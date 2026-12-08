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

(Filled in after shipping.)
