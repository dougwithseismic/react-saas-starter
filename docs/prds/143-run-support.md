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
- **Leaving with it**:
  - Every conversation goes in an admin-only support export from Reports. It's built on one
    collector that PRD 134's owner zip calls later, and no organisation owner gets support data.
  - A person's own export (PRD 71) holds their conversations.
  - An import adds past conversations from a CSV in a documented shape.
  - A signed-in customer can email themselves a transcript, to their account's confirmed
    address (narrowed from "the address the team already has" in #298's review, 2026-12-09:
    a visitor's address is whatever they typed).
  - Account deletion anonymises the person's side of support and keeps the team's counts.
  (Agreed 2026-12-08.)
- **Snooze**: a conversation can be snoozed until a time, then comes back as Open.

## Parts

- **Part A, answering well**: saved replies, assignment and the unanswered email, snooze, and the
  "How did we do?" rating. One PR. Office hours, the composer and the customer's panel come from
  PRD 140 B1, so the pieces that need them land after it.
- **Part B1, knowing**: Reports with CSV and the emailed transcript. Its one migration
  (`0151_support-reports`, from #298's review) marks hellos and indexes `created_at` for
  Reports. It's a fresh branch from main after part A is merged. It also carries the PRD 140 follow-up: the
  reply email's link opens the chat it's about.
- **Part B2, leaving**: the support export, the CSV import, account deletion and a person's own
  export, with a migration. It goes after B1.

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
- WHEN an admin presses **Download all conversations** in Reports THEN the system SHALL build a
  support export and email them its link. The export holds every conversation with its messages,
  notes, events and ratings, and its files' names, sizes and messages, without the files'
  bytes.
  - Only admins can ask for one. A content editor, the read-only demo, or an organisation's
    owner who isn't an admin SHALL get 403.
  - PRD 134's owner zip SHALL use the same collector when it ships.
- WHEN a customer downloads their own data (PRD 71) THEN it SHALL hold their conversations and
  the messages they could see: theirs and the team's replies, with the files' names, never the
  bytes. It SHALL hold their ratings, and never notes or internal events. A snoozed conversation
  SHALL show as open, as it does to them.
- WHEN an admin checks a CSV in the documented shape (one row per message: conversation, time,
  from, customer email and name, teammate email, words, status) THEN the system SHALL list what
  it would add and each bad row's reason, and add nothing; WHEN they import it THEN it SHALL add
  those conversations with their times, as resolved unless the file says otherwise, and importing
  the same file again SHALL add nothing twice.
- WHEN a signed-in customer asks the panel to email them the transcript THEN the system SHALL
  email the conversation (their messages and the team's replies, never notes; the newest 500)
  at most 3 an hour per account, 3 an hour per address and 10 an hour per IP address. It SHALL
  go only to the account's confirmed address, never one a visitor typed, and its link SHALL
  sign nobody in. A visitor, or an account with no address, SHALL NOT be offered it.
- WHEN an account is deleted THEN nothing on the customer's side of support SHALL identify them:
  - Their contact SHALL be anonymised, not deleted: its name, email, user id and visitor id are
    cleared, and `deleted_at` is set.
  - Every message in their conversations SHALL keep its kind, time and author role, and lose its
    words and files. A team member's messages keep the team member's id.
  - Their ratings SHALL keep the score only, with any comment removed.
  - Each conversation's times, status and assignee SHALL stay, so the team's counts and Reports
    don't change.

  (Agreed 2026-12-08.)

## Part B plan

Written 2026-12-08 while part A (#296) is in review, and agreed with the lead the same day. No
code yet. B1 starts on a fresh branch from main once A is merged, and B2 starts after B1.

### Why the criteria changed

- **Deleting an account used to lose the counts.** `support_contacts.user_id` cascades, so the
  contact, its conversations, their messages and their ratings all went. Reports count replies
  and first responses from messages, so the messages now keep their kind, time and author and
  lose their words and files. The contact is anonymised rather than deleted.
- **There's no owner export to join.** PRD 134 is still open, and PRD 71's export is per person or
  per organisation. Support belongs to the site, not to an organisation, so an organisation's zip
  would hand every customer's chats to any organisation's owner. Part B builds an admin-only
  support export instead.
- **A person's own export left their chats out.** PRD 71's `collectAccount` reached
  `support_contacts` through `user_id`, but not the conversations under it, though PRD 140 said
  part B would add them.
- **The transcript goes only to a signed-in customer's confirmed address**, so it can't be used
  to send mail to strangers. "An address the team already has" let a visitor type anyone's
  (#298's review).

### Reports (B1)

- `apps/server/src/modules/support/reports.ts`: `GET /api/admin/support/reports?days=7|30|90`
  and `…/reports.csv`, with `role` checked on the server. The read-only demo can read both.
  The DTOs go in `packages/contracts/src/support-reports.ts`, and JSON and CSV come from one
  function so they can't disagree.
- One read of the window's conversations, their customer and team message times (never notes or
  events), their "resolved" events and their ratings. The figures:
  - **Started per day** is by `created_at`, in the office-hours time zone (UTC with none).
  - **First response** runs from the first customer message to the first team reply after it. A
    reply from the agent (PRD 142) counts, because it's what the customer saw. A conversation
    with no reply yet counts as "not answered yet" and stays out of the times.
  - **Time to resolve** runs from the first customer message to the first "resolved" event.
  - Both are counted with `supportOpenMinutes`, shown as median and 90th percentile
    (nearest-rank).
  - **Ratings** are good, okay, bad and the share that's good, by rating time.
  - **Per admin**, each person gets:
    - the conversations they have now (the inbox keeps no assignment history);
    - the replies they wrote;
    - the median first response where they sent it;
    - the ratings given while they had the conversation (`support_ratings.assignee_id`).

    The agent gets its own row.
- `supportOpenMinutes` steps a minute at a time through open hours. That's fine for the
  10-minute wait, but slow for 90 days of resolves: a 3-day resolve is about 1,600 time-zone
  checks. It should jump to the next closing time (a `supportNextClose` beside
  `supportNextOpen`), with a unit test that it matches the minute-step count.
- The sample conversation (`isSampleConversation`) stays out of the figures. An empty window
  says "No conversations in the last 30 days".
- The CSV has a row per day and then a row per admin, each with its own header, written with
  `csvCell` (moved out of `affiliates/csv.ts` into a shared helper). The file is named
  `support-report-<from>-<to>.csv`.
- On the web, a Reports tab (`features/admin/support/reports.tsx`) takes its range from the URL
  (`?days=30`). It shows stat tiles, a bar per day with the existing chart parts, the per-admin
  table and **Download CSV**. **Download all conversations** joins it in B2.

### Download all conversations (B2)

Moved from B1 on 2026-12-08: `data_exports` has no kind column and its one-at-a-time index is
per person, so a third kind needs a migration, and B1 has none. B2 adds `data_exports.kind`
(`account`, `organization` or `support`) and keys the one-at-a-time index by kind.


- `collectSupport(db)` returns `ExportTable[]` for contacts, conversations, messages (with notes
  and events) and ratings. Files are listed by name, kind, size and `message_id`, with no bytes;
  PRD 134 can add bytes later.
- The data-export job builds it as a third kind, `support`, beside `account` and
  `organization`. That gives it the same claim, build, emailed link and expiry. An admin asks
  for it from Reports, and it's zipped with `zipExport`.
- Only an admin can ask. Asking is a write, so content editors, the read-only demo and anyone
  who isn't an admin get 403, organisation owners included. It's audited as `support.exported` with counts only.

### A person's own export (B2)

- `throughParents` in `data-export/collect.ts` gains three links: `support_contacts` to
  `support_conversations`, `support_conversations` to `support_messages` and `support_ratings`,
  and `support_messages` to `support_attachments`.
  - Check that a second-level link sees the first level's ids.
  - Messages need a row filter, a small extension to `throughParents`: only `customer` and
    `team` messages, never notes or events.
- `hiddenColumns` empties the team's own columns:
  - on conversations, `assignee_id`, `snoozed_until`, `awaiting_since`, `alerted_at` and
    `handed_over_at`;
  - on files, `owner` (`key` and `thumb_key` are already left out as secrets).
- A conversation's `status` goes through `supportCustomerStatus`, so a snooze shows as open.

### Import (B2)

- An admin imports from Settings → Import (`features/admin/support/import.tsx`) through
  `POST /api/admin/support/import`, sent as `{ csv, dryRun }`, up to 5 MB and 20,000 rows. Every
  import is checked first, and the dry run is the check.
- The shape, documented on the public page with a sample file:
  - Columns: `conversation, time, from, customer_email, customer_name, teammate_email, words,
    status`.
  - `from` is `customer`, `team` or `note`. `time` is ISO 8601 with an offset.
  - `status` is `open`, `waiting` or `resolved`, from the conversation's last row that has one,
    and `resolved` when none does.
- Parsing uses `parseCsv` from `packages/contracts/src/course-import.ts`, an RFC 4180 parser
  that handles quotes and line breaks inside words, and gives each row's line for the report. It
  moves to a shared file, with no new dependency. A bad row's reason is one of:
  - a `teammate_email` that isn't an admin's;
  - no customer email on a conversation;
  - an unreadable time or `from`;
  - words that are empty or over the message limit.

  A conversation's rows are sorted by time, not refused for their order.
- Writing:
  - Everything goes in one transaction under an advisory lock.
  - The contact is matched by email (an account's whose address is confirmed, or one an
    earlier import made; never a visitor's, whose address isn't checked), or else created.
  - Each conversation keeps a new `import_key`, a hash of the file's conversation value and the
    customer's email, with a unique partial index. A second import skips it, and the check lists
    it as "already imported".
  - `last_*_at`, `resolved_at` and the status come from the rows.
  - `emailed_at` and `pushed_at` are set to the import time and `awaiting_since` is null. That
    way the reply email, the push and the waiting email all leave imported conversations alone.
    There's no round robin.
  - Part C allows one open conversation per contact. An imported open one for a contact who
    already has one open comes in as resolved, and the check says so.
- It's audited as `support.imported` with counts only. The read-only demo and content editors
  get 403.

### Transcript (B1)

- The route is `POST /api/support/transcript` with `{ conversationId }`, on the customer side.
  The conversation must be the caller's, the caller signed in with a confirmed address (409 in
  words otherwise), and there are at most 3 an hour per account, 3 to one address and 10 from
  one IP address (`fixedWindow`, then a 429 in words).
- The email is built like the reply email: their messages and the team's replies, files by name
  (`wordsOf`), and never notes or events. A chat over 500 messages sends its newest 500 and says
  so. Its link is the chat's page in the app, with no token: it signs nobody in.
- The route isn't on the read-only allowlist, so the demo gets 403.
- "Email me this chat" goes in the panel's conversation view and on the Support page. It's shown
  only to a signed-in customer whose account has an address.

### The reply email's link opens its chat (B1)

The PRD 140 follow-up from the backlog, folded in on 2026-12-08.

- `GET /api/support/link/{token}` adds `?chat=<conversation id>` to its redirect beside
  `?support=open`, where the browser can open it: a visitor's, or an account's signed in as
  them. A conversation started on the Support page already goes to `/account/support/<id>`,
  so it gets none.
- The bubble opens that conversation. When it's the bubble's own (open, else the latest) that's
  the usual view; otherwise it opens as a past chat, to read. A past chat has no composer, so
  opening one never makes it open, and the one-open rule holds.
- A rating link for an older chat asks "How did we do?" there, with the email's answer picked.

### Account deletion (B2)

- A migration changes `support_contacts.user_id` to `on delete set null` and adds `deleted_at`.
- Better Auth's `beforeDelete` runs `guardAccountDeletion` and then `eraseSupportPerson(db,
  userId)`, in one transaction. That covers the person's contact and any contact merged into it:
  - **Contact.** Name, email and `user_id` are cleared, and `deleted_at` is set.
    - The visitor cookie holds the contact's id, which is also every table's key, so "clearing
      the visitor id" means every visitor lookup (`whoOf`, `files.ts`) skips a contact with
      `deleted_at`. An old browser's cookie then starts a fresh contact.
  - **Messages.** Every message in their conversations keeps its kind (the author's role) and
    time and loses its words, events and notes included. Team members' messages keep
    `author_id`, and customers' messages lose it.
  - **Files.** Their storage objects and rows are deleted in the same step. The B2 sweep stays
    as a backstop.
  - **Email links** are deleted.
  - **Ratings** keep the score and assignee, and lose the comment.
  - **Conversations** keep their times, status and assignee.
- The admin inbox shows an anonymised contact as "Deleted account", and its emptied messages as
  "Deleted with the account".

### Size, order and checks

- There are two PRs.
  - **B1**: Reports, the CSV, the transcript and the reply email's link opening its own chat,
    with a small migration (the hello mark and the `created_at` indexes).
  - **B2**: the support export, the import, account deletion and a person's own export, with
    the migration (`data_exports.kind`, `import_key`, `deleted_at` and the `user_id` rule).
- Server integration tests:
  - office-hours figures against a hand-worked week;
  - the CSV matches the JSON;
  - import: check, import, and the same file again;
  - deleting an account leaves the Reports figures exactly as before, with no name, email, ids,
    words, comments or files behind, and an old visitor cookie gets a fresh contact;
  - a person's own export has no notes, events or team-only columns;
  - transcript: never notes, and the fourth in an hour is refused;
  - 401 and 403 for each route.
- Unit tests: the jumping `supportOpenMinutes` against the minute-step count, and the CSV edge
  cases.
- Web: unit tests for the Reports tab and the import result, plus an e2e of Reports and the
  import on desktop and phone.
- Docs, when each part ships:
  - `docs/handbook/51-support.md`;
  - `docs/public/70-support-chat.md` (Reports, the import's shape, the transcript, deletion);
  - the changelog;
  - for B2, the privacy notes in `docs/handbook/11-auth-and-organisations.md`. Its **Account
    deletion** and **Export your data** paragraphs say what's anonymised, what's kept, and what
    a person's export holds.

### Open items

- **Reply emails still go to a visitor's typed address.** Since PRD 140, once a teammate
  replies, an unread reply is emailed to whatever address the visitor gave, unchecked, with a
  link that sets their visitor cookie. A visitor can't send it by themselves (it needs a team
  reply), but the address isn't confirmed. Confirming a visitor's address first would close
  it. Found in #298's review; not changed in B1.
- **Hellos before `0151_support-reports` count as replies** in Reports: they weren't marked.
  It fades as the range moves past 2026-12-09.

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

### Part B2 — live 2026-12-09 (9d0515385, #304, migration `0153_support-data`)

- Gate: full e2e on e08644b8 (the web side of the head) 1915 passed, 141 skipped; types clean on the merge with main.
- Production, 2026-12-09 (the read-only demo): `GET /api/admin/support/reports?days=30` answers 200 with the counts, medians, by-day and people; `GET /api/admin/support/export` answers 403 "read-only" (admins only); `GET /api/admin/support/settings` answers 200.

- The support export is `data_exports.kind = 'support'`, one building at a time site-wide (a partial unique index per kind; the migration fills `kind` from `organization_id`). The route is `GET|POST /api/admin/support/export` in the data export module, listed in `csvExports.people`, so the read-only demo is refused its state as well as asking, and the card doesn't read it for the demo. The download also checks the asker is still an admin.
- Account deletion runs from Better Auth's user delete hook (`databaseHooks.user.delete.before`) rather than `deleteUser.beforeDelete`, so an admin's removal (the admin plugin's `remove-user`) forgets support data too. The plan's "messages lose their words" is stored as `supportErasedText`; an event keeps its wording without a name (`eventText(event, null)`), and the conversation's subject is replaced, since it's the customer's first words. The agent's waiting draft goes too. Files' bytes are removed after the transaction commits; on a storage failure the rows stay unsent for the hourly sweep.
- Found while testing a person's own export: before this part, a teammate's own export carried every conversation and rating assigned to them in full, the customer's subject and comment included, because `assignee_id` read as "theirs". `assignee_id` is now an actor column, so those rows keep only ids, dates and the teammate's own column.
- `SupportCustomer.deleted` is optional, so existing fixtures and older clients read as before.
- Import: matched by email only to an account whose address is confirmed, or to a contact an earlier import made, never to a visitor's contact (the bubble's address is typed, not checked, so matching it would show someone's history to whoever typed their address). An unconfirmed account gets a contact of its own, which doesn't follow the account if it's confirmed later. A team or note row with no teammate is the importing admin's; the surface is `site` (there's no "imported" one). The CSV reader moved from the course import to `packages/contracts/src/csv.ts`.
