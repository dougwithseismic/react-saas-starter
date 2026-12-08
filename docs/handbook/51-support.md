---
title: Support chat
summary: A chat bubble on the site's pages and in the app, answered by admins from Admin → Support; visitors are known by a signed cookie and their conversation moves to their account when they sign in; notes stay with the team; replies unread for five minutes are emailed once with a link back; live on the real-time channel.
area: Product
order: 51
---

## What it does

Anyone on the site or in the app can ask the team a question from the bubble in the corner.
Admins answer from **Admin → Support**. Part A of PRD 140.

- **Who's asking** is a contact: a signed-in person's account, or a visitor known by the signed
  `support_vid` cookie (httpOnly, 180 days). The cookie is set when a visitor sends their first
  message, and only then. It isn't held back by the cookie banner, because it's the service they
  asked for. When that visitor signs in on the same browser, `GET /api/support/me` moves their
  conversations to the account's contact and clears the cookie (`claim` in
  `apps/server/src/modules/support/service.ts`).
- **One conversation at a time.** The bubble shows the contact's latest conversation. A message
  goes into it. If it was resolved, a message within 24 hours reopens it
  (`supportLimits.reopenHours`), and after that it starts a new one.
- **Statuses**: open (the team's turn), waiting (the customer's) and resolved. A customer's
  message makes a conversation open, and a team reply makes it waiting (or resolved, with
  **Send and resolve**). The first reply assigns it to whoever sent it, if nobody had it.
- **Message kinds**: customer, team (a reply), note (the team's alone) and event (assigned,
  unassigned, resolved, reopened, written for both sides). The customer sees replies and the
  resolved and reopened events. They never see notes, or who a conversation is assigned to.
  Customers see a teammate by first name only.
- **The inbox** lists conversations newest first, filtered by status (open, waiting, resolved,
  all) and by who has them (me, nobody, a teammate), with a search over the subject and the
  customer's name and email. Beside a conversation is its customer: for an account, their
  workspaces and plan, their store orders and spend, their courses and progress, and their
  community profile. Their other conversations are listed too.
- **Reply emails.** A reply the customer hasn't read after five minutes is emailed to them,
  with the replies since they last read and a link back. A burst of replies sends one email,
  and another goes only after 30 minutes. The link works for 14 days, and for a day after it's
  first followed (mail scanners open links before people do). It opens the page they started
  on with the bubble open (`?support=open`), and signs a visitor's browser back in to their
  conversation. Visitors are asked for an email in the bubble after their first
  message. Accounts use their own. The server's minute tick sends them (`emailUnread`), and
  only when email is set up.
- **Abuse.** One browser or account may send 20 messages a minute. One address (IP) may
  start 5 new conversations an hour. A hidden field catches bots: what they send looks sent and
  isn't kept. **Block** on a customer takes their conversations out of the inbox and the open
  count. Their messages are still kept, they still see them in the bubble, and nobody on the
  team is told. **Unblock** brings it all back.
- **Where it shows**: **Chat on the site** and **Chat in the app**, both on by default, in
  **Admin → Support → Settings** (`support_settings`). Every public page's `site` data carries
  them (`publicSite().support`), so a page doesn't load the bubble when chat on the site is off.

## Who can do what

| Who | What |
| --- | --- |
| Anyone, signed in or not | Write from the bubble, read their own conversation, give an email |
| Admins | Everything in Admin → Support: reply, note, assign, resolve, block, settings |
| The read-only demo (viewer) | Reads Admin → Support with customers masked and every message's words hidden (`supportHiddenText`); its own bubble writes as a visitor, never as the shared account |
| Content editors | No Support: `requireAdmin` refuses `/api/admin/support/*` |

Admin writes need the passkey step-up and are audited as `support.message_sent` (its kind,
never its words), `support.conversation_updated`, `support.contact_blocked`,
`support.contact_unblocked` and `support.settings_updated`. A read mark isn't a change and is
exempt from both.

## How it works

**Tables** (`packages/db/src/schema/support.ts`, migration `0145_support`):
`support_contacts` (an account's or a visitor's; `merged_into_id` once a visitor signs in),
`support_conversations` (status, assignee, where it started, and each side's last message and
read), `support_messages`, `support_email_links` (only the token's hash is kept) and
`support_settings` (one row).

**Routes** (`apps/server/src/modules/support/routes.ts`; shapes in
`packages/contracts/src/support.ts`):

- Customer: `GET /api/support/me`, `POST /api/support/messages` (answers `SupportMe`, sets the
  cookie on a visitor's first message), `POST /api/support/read`, `PUT /api/support/contact`,
  `GET /api/support/link/:token` (a reply email's link).
- Team: `GET /api/admin/support/conversations`, `GET|PATCH
  /api/admin/support/conversations/:id`, `POST .../:id/messages`, `POST .../:id/read`,
  `PUT|DELETE /api/admin/support/contacts/:id/block`, `GET|PUT /api/admin/support/settings`.

All of them answer `Cache-Control: private, no-store`. The read-only guard lets the demo make the
customer's writes as a signed-out visitor (`visitorWrites` in `middleware/read-only.ts`).

**Live.** Changes go out on the real-time channel (handbook page 45) as `support.changed`,
carrying the conversation's id only. Each listener reads again what it may see:

- The customer's stream hears `support:<conversationId>`. The topic's authoriser lets in the
  conversation's account, or the visitor whose cookie names its contact. A visitor's stream
  opens with the cookie alone (`supportGuest`, given to `realtimeRoutes`), and each heartbeat
  checks the cookie's contact still stands, in place of the session.
- The team's stream hears `staff:support` (admins and the demo).
- A note, an assignment or a read mark goes only to `staff:support`. A blocked contact's
  message goes only to their own topic.

Without a stream (it can't open), the bubble asks again every 15 seconds
(`supportLimits.pollMs`) while the tab is in view, once there's a conversation. The bubble's
switches are read for every public page, so the server keeps them for 10 seconds and drops
them when an admin saves.

## Testing

`apps/server/tests/integration/support.test.ts` covers the visitor's first message and cookie,
the honeypot, the inbox and its filters, notes the customer never sees, the reply and its
assignment, both streams, the reply email and its link, resolve and reopen, the
demo's masking and its visitor bubble, signing in taking the conversation, blocking, the
new-conversation limit and the settings. The web side has `apps/web/tests/admin-support.test.tsx`
and the e2e spec `apps/web/tests/e2e/admin-support.spec.ts`.
