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

## Your agent answers (PRD 142)

The owner's own agent (Claude Code over MCP, say) can answer support. The server calls no model:
the agent connects with a personal access token and works through seven tools on the agent-tools
registry (handbook page 32): `list_support_conversations`, `read_support_conversation`,
`search_help` (the public docs and published Answers), `draft_support_reply`,
`send_support_reply`, `resolve_support_conversation` and `draft_answer_from_conversation`.

- **The mode**, in **Admin → Support → Settings → Agent** (`support_agent_settings`, one row):
  **Off** (the default: the four tools that write refuse and say so, reads still work, and
  turning it off drops the drafts waiting),
  **Approval** (a reply waits as a draft above the composer, and `send_support_reply` saves a
  draft too; `resolve_support_conversation` refuses, and a draft with `resolve: true` resolves
  as it's sent) or **On** (replies go to the customer at once). The four writers are on in the
  registry so this mode decides; Admin → Agents can still turn each one off, or make each call
  wait for approval there as well. The card also takes the agent's name and gives the prompt
  to paste and the `claude mcp add` command.
- **The agent's name.** Its replies are team messages with `agent_name` set (the name when it
  was sent), and `author_id` is whoever stands behind them: the token's owner, or the admin who
  pressed Send. Customers and the team see them under that name (`byAgent` on the message, a
  bot mark in the admin). They don't assign the conversation or mark it read.
- **Where it answers.** Only conversations nobody on the team has, from a contact who isn't
  blocked, and never after the customer asked for a person (`answerable` in
  `modules/support/agent.ts`). Otherwise the tools answer 409 (`CONFLICT`). It's checked with
  the conversation's row locked (`FOR UPDATE`) in the same transaction as the write, so a
  handover or a teammate taking it can't land in between; everything takes the conversation's
  lock before the drafts', as the handover does.
- **The draft** (`support_drafts`, one per conversation). A new one replaces the one waiting,
  with a new id, so Send on the old one can't send words nobody saw. **Send** posts it as it is,
  **Edit** sends the admin's words instead, **Discard** drops it. Edit keeps the draft it was
  pressed on: if the agent writes a newer one meanwhile, the strip says so and Send waits
  until the admin cancels and reads it. Any reply drops the draft: the agent's, a teammate's
  (`reply` in `service.ts`), and so does assigning the conversation (`update`) or the customer
  asking for a person. A draft still there when someone on the team has the conversation (a
  race) isn't shown or counted as waiting, and Send answers 409 and drops it. Only the team
  hears about a draft on the stream.
- **Talk to a person.** A customer's message that asks for one (`asksForPerson` in
  `packages/contracts/src/support-agent.ts`: "talk to a person", "a real human", "not the
  bot", "human please" as the whole message...; it can't be undone, so ordinary questions
  such as "add one more person, please?" don't match) or the chat's **Talk to a person**
  button (`POST /api/support/person`, shown while `thread.agentAnswering`) moves the conversation to Open, unassigned, sets
  `handed_over_at`, drops a waiting draft and adds the "Asked for a person" event, which both
  sides see. It applies only where the agent could be answering: unassigned (a teammate who
  took it meanwhile keeps it), not handed over already, and the agent on or having answered
  there. From then on the agent stays out of it.
- **Make it an answer.** In a resolved conversation, **More → Make it an answer** (or the
  `draft_answer_from_conversation` tool) drafts an answer in Answers from the customer's first
  question and the team's replies (`answer-from.ts`): greetings and sign-offs go, and names,
  emails (spelled out as "at ... dot" too) and phone numbers become `[name]`, `[email]` and
  `[phone]`. The names are the customer's and their account's, and everyone on the team's
  (admins, viewers and content editors, whether they wrote there or not). They're matched in
  any case, except parts that are everyday words too ("Will", "Price"), which go only as names
  are written, and account names that are roles ("Admin", "Support team"), which stay. A name
  nobody had on file goes after "my name is", and in the customer's messages after "I'm" or
  "this is" ahead of a comma, full stop, "and", "from" or "here" ("I'm sorry," stays). A name
  given any other way can stay, so read the draft. Notes are never read. Nothing is
  published: it's a draft an admin edits. The agent's draft is marked "Drafted by an agent",
  an admin's isn't.

Routes (`modules/support/agent-routes.ts`): `GET|PUT /api/admin/support/agent`,
`GET /api/admin/support/conversations/:id/draft`, `POST /api/admin/support/drafts/:id/send`
(optional `{ body }`), `DELETE /api/admin/support/drafts/:id`,
`POST /api/admin/support/conversations/:id/answer`, and the customer's
`POST /api/support/person` (10 a minute). The admin writes are audited as
`support.agent_updated`, `support.draft_sent` (whether it was edited, never the words),
`support.draft_discarded` and `support.answer_drafted`; an agent's tool calls are audited as
any write tool's are. The demo reads a draft with its words hidden and can't send it.

Tables: `support_agent_settings`, `support_drafts`, and `handed_over_at` on
`support_conversations` and `agent_name` on `support_messages` (migration
`<number>_support-agent.sql`). The web side is `features/admin/support/draft-strip.tsx`,
`agent-settings.tsx`, `make-answer.tsx` and `agent-queries.ts`, and the chat's
`features/support/person.tsx`.

## Testing

`apps/server/tests/integration/support.test.ts` covers the visitor's first message and cookie,
the honeypot, the inbox and its filters, notes the customer never sees, the reply and its
assignment, both streams, the reply email and its link, resolve and reopen, the
demo's masking and its visitor bubble, signing in taking the conversation, blocking, the
new-conversation limit and the settings. The web side has `apps/web/tests/admin-support.test.tsx`
and the e2e spec `apps/web/tests/e2e/admin-support.spec.ts`.

The agent (PRD 142): `apps/server/tests/integration/support-agent.test.ts` (the modes, the
draft and its Send, Edit and Discard, the handover in words and by button, conversations the
agent leaves alone and the draft that's out of date there, Make it an answer with nobody's
name or email left),
`apps/server/tests/unit/support-agent.test.ts` (asking for a person, the scrubbing),
`apps/web/tests/support-agent.test.tsx` and the e2e spec
`apps/web/tests/e2e/support-agent.spec.ts`.
