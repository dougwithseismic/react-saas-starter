# PRD 143: Run support well: saved replies, ratings, reports and leaving with it

## Goal

Once chats come in, a team needs to answer fast and the same way twice, know how it's doing, and
keep the history when someone leaves. These are what Intercom, Crisp and Help Scout buyers expect
before they'd switch (`docs/MARKET.md`, Support chat).

## Locked decisions

- **Saved replies**: titled snippets with `{first_name}`, inserted with `/` in the composer;
  shared by the team; an agent tool lists them.
- **Assignment**: round-robin among admins marked available, or none; a conversation unanswered
  for 10 minutes in office hours emails the assignee or every admin once.
- **Rating**: after a conversation is resolved, the customer's panel and the reply email ask
  "How did we do?" (good, okay, bad, and a comment), once per conversation.
- **Reports**: Admin → Support → Reports: conversations by day, first response time and time to
  resolve (median and 90th percentile, in office hours), ratings, and per admin; CSV.
- **Leaving with it**: conversations in PRD 134's owner export, an import of past conversations
  from a CSV in a documented shape, and a transcript the customer can email themselves. Account
  deletion removes the person's conversations' messages and keeps the team's counts.
- **Snooze**: a conversation can be snoozed until a time, then comes back as Open.

## Parts

- **Part A, answering well**: saved replies, assignment and the unanswered email, snooze, and the
  "How did we do?" rating. One PR. Office hours, the composer and the customer's panel come from
  PRD 140 B1, so the pieces that need them land after it.
- **Part B, knowing and leaving**: Reports with CSV, conversations in the owner export, the CSV
  import, the emailed transcript, and account deletion. A fresh branch after part A is live.

## Acceptance criteria

Part A:

Saved replies

- WHEN an admin saves a reply with a title and words in Admin → Support → Settings → Saved
  replies THEN the system SHALL keep it for the whole team, and every admin SHALL see it there
  and in the composer.
- WHEN an admin types `/` at the start of the composer, or after a space, THEN the composer SHALL
  list the saved replies whose title holds what follows the `/`; WHEN they choose one (click, or
  Enter on the highlighted one) THEN its words SHALL replace the `/…` with `{first_name}` filled
  with the customer's first name, or "there" when it isn't known.
- WHEN an agent calls `list_support_saved_replies` THEN it SHALL get every saved reply's title and
  words, `{first_name}` left for it to fill.
- WHEN an admin changes or deletes a saved reply THEN the next composer list SHALL show the
  change; WHEN the read-only demo or a content editor writes one THEN the server SHALL answer 403.

Assignment

- WHEN Assignment is **Round robin** and a customer's message makes a conversation open that
  nobody has THEN the system SHALL assign it to the available admin who was given one least
  recently, and record "Assigned to <first name>" in it; WHEN no admin is available THEN it SHALL
  stay unassigned.
- WHEN Assignment is **None** THEN conversations SHALL stay unassigned until someone takes one or
  replies, as before.
- WHEN an admin marks themself or a teammate available or away in Settings → Team THEN round
  robin SHALL include or skip them from the next conversation on.
- WHEN a customer has waited 10 minutes counted in office hours (every minute when there are
  none) for the team's reply THEN the system SHALL email the conversation's assignee, or every
  admin when nobody has it, once for that wait, with a link to the conversation; a team reply
  ends the wait, and a blocked, snoozed or resolved conversation SHALL send none.

Snooze

- WHEN an admin snoozes a conversation until a time THEN it SHALL leave Open and Waiting for
  Snoozed, and SHALL come back as Open within a minute of that time, with "Back from snooze" in
  it for the team.
- WHEN the customer writes, or a teammate replies, in a snoozed conversation THEN the snooze
  SHALL end at once.
- WHEN the time is in the past or more than 90 days away THEN the server SHALL answer 400.
- The customer SHALL never see that a conversation is snoozed.

Rating

- WHEN a conversation is resolved and its customer hasn't rated it THEN the customer's panel
  SHALL ask "How did we do?" with Good, Okay and Bad and an optional comment; WHEN they send it
  THEN the system SHALL keep one rating for that conversation, with who had it then, and thank
  them.
- WHEN a reply email goes for a resolved conversation that isn't rated THEN it SHALL ask the same
  question, each answer a link that opens the panel with that answer picked. Nothing is recorded
  until they press Send, because mail scanners open links.
- WHEN the conversation already has a rating THEN the server SHALL answer 409, and the panel
  SHALL NOT ask again, even after it's reopened and resolved again. WHEN it isn't resolved THEN
  the server SHALL answer 409.
- WHEN an admin opens a rated conversation THEN they SHALL see the rating, its comment and who
  had the conversation. The read-only demo reads it too, with no masking added (the demo is open
  by design), and every write from it SHALL answer 403.

Everyone

- WHEN a content editor or a signed-out caller calls any of part A's admin routes THEN the server
  SHALL answer 403 or 401, and every write SHALL be audited without the words.

Part B:

- WHEN an admin opens Admin → Support → Reports for the last 7, 30 or 90 days THEN it SHALL show
  conversations started per day, the first response time and the time to resolve as median and
  90th percentile counted in office hours (every minute when there are none), ratings (good, okay,
  bad, and the share that's good), and per admin: conversations they had, replies, median first
  response and ratings.
- WHEN they press **Download CSV** THEN they SHALL get the same figures, a row per day and a row
  per admin.
- WHEN an owner downloads the owner export (PRD 134) THEN it SHALL hold every support
  conversation with its messages, notes and ratings; until PRD 134 ships, Admin → Support →
  Reports offers the same file on its own.
- WHEN an admin checks a CSV in the documented shape (one row per message: conversation, time,
  from, customer email and name, teammate email, words, status) THEN the system SHALL list what
  it would add and each bad row's reason, and add nothing; WHEN they import it THEN it SHALL add
  those conversations with their times, as resolved unless the file says otherwise, and importing
  the same file again SHALL add nothing twice.
- WHEN a customer asks the panel to email them the transcript THEN the system SHALL email the
  conversation (their messages and the team's replies, never notes) to their email, at most 3 an
  hour.
- WHEN an account is deleted THEN the system SHALL delete the messages of that person's
  conversations and their contact's details, and keep each conversation's times, status,
  assignee and rating so the team's counts don't change.

## Implementation Notes

### Part A — live 2026-12-08 (4280f4150, #296, migration `0149_support-team`)

- Saved replies (Admin → Support, `/admin/support/replies`, up to 300, `{first_name}` filled in the browser; the count and insert run under `pg_advisory_xact_lock(143, 2)`), assignment by hand or round robin among available admins (`pg_advisory_xact_lock(143, 1)`), snooze (open or waiting chats only, up to 90 days, woken each minute or by the customer's message; customers see it as open), the waiting email to the assignee or, when there's none or they're no longer an admin, every admin, and "How did we do?" on a resolved chat (one rating per chat, the email's `?rate=` link preselects it for that conversation only).
- One `statusFields` helper (`support/shared.ts`) sets the status with its wait and snooze for the team's replies, 141 B's hello, the agent (PRD 142) and the snooze waker. Round robin waits while the agent is on and the chat isn't handed over; a handover assigns and drops the agent's draft.
- While email isn't set up, due waits are marked alerted without sending, so setting it up later sends no burst. Each minute job (snoozes, reply emails, waiting emails) has its own guard.
- The demo sees a rating's comment hidden, like message words.
- Review: 10 findings fixed before merge (stale waits after the agent answered, a demoted assignee's alert going nowhere, round robin blocking the agent, a snooze reopening a resolved chat, the demo seeing rating comments, the shared tick guard, the alert burst, a rating link preselecting the wrong chat, handbook wording, the saved-reply cap race).
- Gate on 879f76fd6: server 1570/1571 (the docs history, regenerated in that commit), web unit 1544, build, styles and coverage passed; full e2e 1893 passed, 137 skipped, 2 failed (mobile WebKit logging a navigation-cancelled `GET /api/support/me`), which passed alone.
- Production, 2026-12-08 (the read-only demo): the inbox lists Open 2, Waiting, Snoozed, Resolved and Unassigned 2; `GET /api/admin/support/replies` answers 200 with none saved; `GET /api/admin/support/team` answers `assignment: none` with one admin; signed out, the admin routes answer 401. Not tried in production: assigning, snoozing or rating, which are writes the demo can't make and the owner's account needs a passkey for; the integration and e2e tests cover them.
- Open: a greeted open chat (141 B) that's later snoozed and woken doesn't start a new wait, since the hello counts as the team's last word.
