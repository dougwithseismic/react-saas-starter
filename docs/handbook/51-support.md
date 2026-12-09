---
title: Support chat
summary: A chat bubble on the site's pages and in the app, answered by admins from Admin → Support; visitors are known by a signed cookie and their conversation moves to their account when they sign in; notes stay with the team; replies unread for five minutes are emailed once with a link back; a greeting, office hours, page rules and help suggestions in Settings; typing and Seen; the app's Support page; images and PDFs both ways, kept private; a sound and a push for signed-in customers when the team replies; a sample conversation from the site template; several chats with one open at a time; live on the real-time channel. Saved replies, round robin, snooze, the 10-minute waiting email and "How did we do?" (PRD 143); Reports with a CSV, and "Email me this chat" (PRD 143, part B1).
area: Product
order: 51
---

## What it does

Anyone on the site or in the app can ask the team a question from the bubble in the corner.
Admins answer from **Admin → Support**. Parts A, B1 and B2 of PRD 140.

- **Who's asking** is a contact: a signed-in person's account, or a visitor known by the signed
  `support_vid` cookie (httpOnly, 180 days). The cookie is set when a visitor sends their first
  message, and only then. It isn't held back by the cookie banner, because it's the service they
  asked for. When that visitor signs in on the same browser, `GET /api/support/me` moves their
  conversations to the account's contact and clears the cookie (`claim` in
  `apps/server/src/modules/support/service.ts`).
- **Several chats, one open at a time** (part C). The bubble shows the contact's open
  conversation, or their latest if all are resolved (`latestOf`). A message goes into it. If it
  was resolved, a message within 24 hours reopens it (`supportLimits.reopenHours`), and after
  that it starts a new one. A resolved one also offers **start a new chat** (`fresh: true`), and
  **Your chats** in the bubble's head lists every one of theirs, the open one first (`chats.tsx`;
  a resolved one reads without a composer, an open one that isn't the bubble's is written into
  by its id). The server refuses a new one, or a reply that would reopen an older one, with 409
  (`supportOneOpenMessage`) while another is open; the check runs under a per-contact advisory
  lock, so two sends at once can't both start one. On a 409 the bubble and the page ask for
  their chats again (`useOneOpenRefusal`), which shows the open one. The team can still reopen
  any from the inbox; the rule is for customers.
- **Writing.** Enter sends and Shift+Enter starts a new line, in the bubble and on the Support
  page. On a touch screen (`(pointer: coarse) and (hover: none)`) Enter starts a new line, as
  people expect on a phone's keyboard, and the Send button sends (`message-box.ts`).
- **Out of the way.** The bubble sits above whatever holds the foot of the window: the cookie
  card and the "Add to home screen" card (each publishes the room it takes with `useFootRoom`,
  `apps/web/src/lib/foot-room.ts`), the installed app's tab bar and a lesson's phone bar.
  Toasts stack above the bubble, not over it (`launcher.css`).
- **The app's Support page** (`/account/support`) lists every conversation of the signed-in person's, the open one
  first, then newest first (`GET /api/support/conversations`). A reply there names its conversation (`conversationId`),
  which reopens it however long ago it was resolved, unless another is open: then that one is
  read only, and the page points to the open one (**Your open chat** in place of **New
  conversation**, and on `/account/support/new`). **New conversation** sends `fresh: true`,
  which spends the same new-conversation budget as the bubble. It searches the help with the
  site search (`/api/site/search`, docs and answers only; the words ride the address as `?q=`). **Support** is in
  the app's sidebar and ⌘K only while Chat in the app is on, and the bubble doesn't show on the
  page itself (`supportSurface`). While Chat in the app is off, the page (reached from a bookmark
  or an email link) says chat with the team is off, and loads nothing. On a phone the list and a
  conversation are views one after another (`apps/web/src/features/support/page.tsx`). Unsent
  support drafts are cleared on sign-out, in this tab or another; signing in keeps a visitor's.
- **Statuses**: open (the team's turn), waiting (the customer's), snoozed (the team's alone, see
  below) and resolved. A customer's message makes a conversation open, and a team reply makes
  it waiting (or resolved, with **Reply and resolve**). The first reply assigns it to whoever
  sent it, if nobody had it.
- **Message kinds**: customer, team (a reply), note (the team's alone) and event (assigned,
  unassigned, resolved, reopened, snoozed, unsnoozed, written for both sides). The customer
  sees replies and the resolved and reopened events. They never see notes, or who a conversation is assigned to.
  Customers see a teammate by first name only.
- **The inbox** lists conversations newest first, filtered by status (open, waiting, snoozed,
  resolved, all) and by who has them (me, nobody, a teammate), with a search over the subject and the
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
  **Admin → Support → Settings** (`support_settings`). **Which pages** narrows the site bubble
  to some paths, or to all but some (an exact path, or a prefix ending in `*`;
  `supportPathShows`). Every public page's `site` data carries these three
  (`publicSite().support`, `SupportPlacement`), so a page without the bubble doesn't load it.
- **What the bubble says** (Settings, part B1): a greeting (empty is
  `supportDefaultGreeting`), "Usually replies in …" (`supportReplyTimeLabels`) and, with
  **Team faces** on, up to three admins' photos or initials and first names, those with a photo
  first (`supportFacesOf`). `GET /api/support/me` sends them filled in (`SupportWidget`).
- **Office hours**: one time zone and a window or two per day. Outside them the bubble says the
  team is away and when it's back, in the visitor's own time, and asks for an email with the
  first message; messages still arrive as usual (the bubble sends the message, then the email
  with `PUT /api/support/contact`). No office hours is always open.
  `supportOpenNow` and `supportNextOpen` (in the contract, so both sides agree) count on the
  zone's wall clock and correct for a change of the clocks in between.
- **Help suggestions** (on by default): while a visitor with no conversation types three
  characters or more, the bubble shows up to three /docs pages and answers from one site search
  (`/api/site/search`, docs and answers only). No server route of its own.
- **Typing and Seen.** A teammate typing a reply (never a note) shows "<first name> is
  typing…" in the customer's panel, and the customer typing shows "Typing…" in the inbox, for
  six seconds after the last signal (`support.typing`). Each typist signals at most every 2.5
  seconds: the routes drop the rest before any database work (`budgets.typing`). Typing goes
  out as a `realtime.signal`, never stored, so a reconnecting stream doesn't hear it late. "Seen" under the customer's latest message is the
  team's read mark (`teamReadAt`). A message landing clears "is typing…" at once. On the web,
  `useTypingSignal` (`features/support/typing.ts`) throttles the signals, and the inbox keeps
  who's typing in `features/admin/support/typing.ts`.
- **Settings' screen**: the four switches (Chat on the site, Chat in the app, Team faces, Help
  suggestions) save as they're flipped and put themselves back if a save fails; the greeting,
  reply time, office hours and Which pages are one form, whose Save sends only what changed.
  A window that closes before it opens, or a path without its leading `/`, stops the save and
  says where. Add later hours always adds a window that closes after it opens (by 23:59), and is
  off when the day's first window closes at 23:59. Admin search finds each card (`support.*` in
  `apps/web/src/features/admin-search/registry.ts`).
- **Files** (part B2): images (JPEG, PNG, WebP, GIF, AVIF) and PDFs, up to 10 MB each and four
  to a message, both ways and on notes (`supportFileLimits`, `supportFileTypes` in
  `packages/contracts/src/support-files.ts`). The paperclip or a paste (not a paste
  that also carries text, as a spreadsheet's does) uploads each file at once (two at a time,
  the rest in turn: `inTurn` in `features/support/files.ts`), and the message sends their ids
  (`attachments`); a message may be files alone. A send takes off only the files it sent, so
  one picked while it went stays, and the admin composer's paperclip waits while it sends. What a file is comes from its
  bytes, never its name or the browser's word. An image is kept as WebP, turned upright and
  without its metadata (location, camera), with a smaller copy for the conversation; a PDF is
  kept as it came. They're private: stored in media storage under `support/`, never in the
  media library, and opened only through the support routes, by the conversation's customer
  (never a note's file) or the team. An image is served with `Content-Security-Policy:
  default-src 'none'; sandbox`; a PDF isn't, since browsers show a blank page for one under any
  such policy (the media library's PDFs are served the same way). A file's row is written
  before its bytes, and a file not sent within a day, or whose message went, is swept hourly
  (an hour after it can no longer be sent): its bytes first, then its row, so a failed removal
  is tried again. Uploads are limited per server, in memory (`upload-limits.ts`): one customer
  (account, visitor cookie, or address without either) 20 files in ten minutes and 2 at once;
  one address, whatever cookies it sends, 40 in ten minutes, 4 at once and 200 MB a day; an
  upload that stalls for 20 seconds, or runs past 2 minutes, is dropped (408). A blocked
  contact's uploads are refused (403), and so is their message that sends files. A visitor's
  files picked before signing in go with the account: the send takes the visitor's cookie's
  uploads too, and signing in hands them over (`reown`). Previews and emails count files where
  there are no words ("Sent 2 files", `supportFilesText`).
- **A sound and a notification** (part B2): a signed-in customer's bubble and the app's Support
  page play a short two-tone sound when a team reply lands (`playReplySound`, from
  `useReplyNews`); the speaker in their header mutes it (`supportSoundMuted`, kept in the
  browser). Visitors hear nothing. The panel and the page offer **Turn on notifications**, the
  community's web push (handbook page 45, `useDevicePush`); with it on, a reply still unread ten
  seconds after it went is pushed once to their devices, linking to the conversation on the
  app's Support page (`pushReplies`, every ten seconds; nothing older than an hour). A note
  never pushes.
- **The sample conversation** (part B2): the site template's (`templateSupport`), a visitor
  asking from the pricing page, the team's reply and a note, and the visitor's next question,
  still open, so Admin → Support isn't empty before a customer writes. The site patch, site
  reset and Install site template add it once (`installSupportSample`, audited as
  `support.sample_added`) and never put it back; the inbox and the conversation label it
  **Sample data**, and the demo reads its words.

### Running support well (PRD 143, part A)

- **Saved replies** are titled words the whole team shares, kept in **Admin → Support →
  Settings → Saved replies** (300 at most). In the composer, `/` at the start or after a space
  lists the ones whose title holds what follows it, titles that start with it first. Enter, Tab
  or a click puts one in place of the `/…`, with `{first_name}` filled with the customer's first
  name, or "there" (`fillSavedReply` in `packages/contracts/src/support-team.ts`). Agents read
  them with the `list_support_saved_replies` tool, `{first_name}` left for them to fill. Adding
  one counts and inserts under an advisory lock, so two at once can't pass 300.
- **Who gets new conversations** is in **Settings → Team**: **Nobody** (they wait in Unassigned,
  as before) or **Round robin**. With round robin, a customer's message that makes a
  conversation open with nobody on it gives it to the available admin who was given one least
  recently, and records "Assigned to <first name>" for the team (`assignRoundRobin` in
  `apps/server/src/modules/support/team.ts`, in the message's transaction, under
  `pg_advisory_xact_lock(143, 1)` so two at once go to two people). Nobody available: it stays
  unassigned. Each admin is available or away, set there by any admin.
- **Round robin and the agent.** The agent (PRD 142) answers only conversations nobody has. So
  while its mode isn't Off, round robin leaves a conversation to it, and gives it out when the
  customer asks for a person (`askForPerson` in `agent.ts` calls `assignRoundRobin`). Assigning
  drops the agent's draft there, as an admin's assigning does.
- **The waiting email.** `awaiting_since` is when the customer started waiting: set by their
  message or their asking for a person, and cleared by a reply (a teammate's or the agent's), a
  snooze, or the conversation leaving Open. A hello from Live into an Open conversation isn't a
  reply and leaves the wait running. Every change of status goes through `statusFields` in
  `apps/server/src/modules/support/shared.ts` (the team's replies and hellos through
  `teamReplied`, which calls it), so the wait and the snooze move with it. Once the customer has waited 10 minutes
  (`supportTeamLimits.unansweredMinutes`) counted in office hours (`supportOpenMinutes` in
  `support-hours.ts`), the assignee is emailed. With office hours, a wait over a weekend
  counts only the open minutes either side; without them, every minute counts.
  - Every admin is emailed instead when nobody has the conversation, or when whoever has it is
    no longer an admin.
  - It goes once a wait: `alerted_at` keeps the start of the last wait emailed about.
  - Blocked, snoozed and resolved conversations send none.
  - Without email set up, the waits that come due are marked as emailed about. Setting email
    up later doesn't send a burst of old ones.
  - The minute tick runs each job (snoozes, reply emails, waits) one at a time but
    independently, so a slow mail server doesn't stop snoozes coming back.
- **Snooze** from an open or waiting conversation's status menu: for an hour, until tomorrow at
  9:00, for 3 days, until next Monday at 9:00, or a date and time up to 90 days away. A
  resolved one can't be snoozed (409), since the customer would see it reopen. It leaves Open
  and Waiting for **Snoozed** and comes back as Open within a minute of that time, with "Back
  from snooze" for the team. A customer's message, or a reply (a teammate's or the agent's),
  ends it at once. The customer
  never sees it: their bubble and the app's Support page show the conversation as open
  (`supportCustomerStatus`; the customer's schemas have no `snoozed`).
- **"How did we do?"** A resolved conversation that isn't rated asks the customer in the bubble
  and on the app's Support page: Good, Okay or Bad, and a comment if they like (one
  `useRatingAsk` in `rating.tsx`, in each one's look). One rating a conversation
  (`support_ratings`), with who had it then, and it's never asked again, even after it's
  reopened and resolved again. A reply email for a resolved, unrated conversation asks too,
  each answer a link (`?rate=good&rateFor=<conversation id>`) that opens the bubble with it
  picked, or the conversation on the Support page for one started there (`rate` and `rateFor`
  in its search). The pick is dropped when the bubble opens on another conversation. Nothing
  is recorded until they press Send, because mail scanners open links. The team sees the
  rating, the comment and who had it under the conversation's header; the read-only demo sees
  the comment hidden, as it does a message's words.

### Reports and the transcript (PRD 143, part B1)

- **Reports** (`/admin/support/reports?days=7|30|90`, `features/admin/support/reports.tsx`)
  reads `GET /api/admin/support/reports?days=` and links **Download CSV** to
  `…/reports.csv?days=`. Both come from one `supportReport()` in
  `apps/server/src/modules/support/reports.ts`, so the CSV is the JSON written out
  (`supportReportCsv`, cells through `csvCell` in `apps/server/src/lib/csv.ts`, shared with the
  affiliate program). Shapes are in `packages/contracts/src/support-reports.ts`.
  - The range is the last N days in the office hours' time zone (UTC with none), today
    included. A conversation counts on the day it started, once its customer has written: a
    hello from Live that nobody answered isn't one.
  - **First response**: the customer's first message to the team's first reply after it, the
    agent's included (it's what the customer saw). A hello from Live isn't a reply, here or in
    the replies counted (`support_messages.hello`, set by `hello()`; migration
    `0151_support-reports`; hellos sent before it count as replies). A conversation with no
    reply yet is "not answered yet", unless it's resolved (spam closed without a word), and
    stays out of the times. **Time to resolve**: the first message to the first `resolved`
    event after it. Notes and other events never count.
  - It reads each table by a `created_at` index (the same migration): the range's
    conversations, their messages, the messages sent in the range (for the day's replies and
    resolves), and its ratings, with whether the agent replied in each as a subquery. 20 a
    minute between the page and its CSV, for one person on one IP address
    (`supportTeamLimits.reportsPerMinute`), since the demo's account is everyone's.
  - Both count office-hours minutes (`supportOpenMinutes`, which now jumps from an opening to
    its close with `supportNextClose`, falling back to a minute at a time where the clocks
    change), as a median and 90th percentile, nearest-rank.
  - Ratings count on the day they were given, under who had the conversation then
    (`support_ratings.assignee_id`). Per person: every admin, and anyone else who had, answered
    or was rated. The agent gets its own row: the conversations it replied in, its replies, its
    first responses, and ratings where nobody had the conversation and it had replied.
  - The sample conversation is left out. Names are masked for the read-only demo as on any
    admin read, and the CSV is listed under `csvExports.content` so the demo reads it.
- **Email me this chat** (`POST /api/support/transcript {conversationId}`, `transcript.ts` on the
  web) sends one of a signed-in customer's own conversations to their account's address, and
  only once that address is confirmed: never to an address a visitor typed, which could be
  anyone's. Their messages and the team's replies, never notes or events; the newest 500, and
  the email says so when there are more. Its link is the chat's page in the app
  (`/account/support/<id>`), which signs nobody in. Shown only to a signed-in customer whose
  account has an address. 409 for a visitor (`supportTranscriptSignIn`) or an unconfirmed
  address (`supportTranscriptConfirm`), 503 without email set up, and refused to the read-only
  demo (it isn't on the read-only allowlist). Three an hour per account
  (`transcriptsPerHour`), three an hour to one address, and ten an hour from one IP address
  (`transcriptsPerIpPerHour`), spent only when it sends. A blocked contact is told it went and
  nothing is sent.
- **The reply email's link opens its own chat** (the PRD 140 follow-up). `GET
  /api/support/link/:token` redirects with `?support=open&chat=<conversation id>`, unless the
  conversation started on the Support page, which already gets `/account/support/<id>`. Only
  where this browser can open it: a visitor's (the link has just set their cookie), or an
  account's in a browser signed in as them. Elsewhere (a signed-out phone) the bubble opens on
  its own chat. The host takes `chat` off the address (`linkChat` in `state.ts`), and the panel
  opens it: the usual view when it's the bubble's own, else as a past chat to read, with "How
  did we do?" when it's resolved and unrated. A past chat has no composer, so opening one never
  reopens it. A rating link's answer is for its conversation only (`takePickedRating` in
  `rating-pick.ts`): the bubble's latest chat, asking first, leaves it for the older one.

### Leaving with it: the export, import, your own data and deletion (PRD 143, part B2)

- **Download all conversations** (the card under Reports; `GET|POST
  /api/admin/support/export`, in `apps/server/src/modules/data-export/routes.ts`) is the data
  export job's third kind, `support`, beside `account` and `organization`
  (`data_exports.kind`; the one-at-a-time index is per person for `account`, per organisation
  for `organization` and site-wide for `support`). It's claimed, built, emailed and expired as
  the others are (handbook page 11), from `collectSupport(db)` in `data-export/collect.ts`:
  contacts, conversations, every message (notes and events too) and ratings, with each file
  listed by id, message, kind, name, type, size and date, never its bytes or storage keys. The
  sample conversation and its contact are left out.
  - Only an admin asks or reads its state (`requireAdmin`; content editors, organisation
    owners and members get 403). It's in `csvExports.people`, so the read-only demo is refused
    both, and its card shows why without asking. It's downloaded by the
    admin who asked, while they're still an admin (`exports.admin`), and audited as
    `support.exported` with the export's id and how many conversations, never what's in them.
    One builds at a time for the whole site (`data_exports_support_building`) while each admin
    sees only their own, so an admin who asks while another's builds is told it's another
    admin's (the 409's words).
  - The site's zip of everything (PRD 134, part B, Site settings → Export) holds the same
    tables, from the same `collectSupport`; see [Admin panel](admin-panel).
- **A person's own export** (Account → Privacy) holds their chats as they saw them:
  `throughParents` follows their contact to its conversations, their messages (only `customer`
  and `team`, never notes or events: a link's `where`), ratings and those messages' files. A
  link's parent ids are those its earlier links reached, so a conversation a teammate had
  never brings its customer's messages into the teammate's export. A snooze shows as open
  (`supportCustomerStatus`), and the team's columns are emptied (`hiddenColumns`: assignee,
  snooze, waits, alerts, hand-over, who blocked them, a file's owner). `assignee_id` counts as
  an actor column, so a teammate's own export lists the conversations and ratings they had
  without the customer's words.
- **Deleting an account** (the user delete hook in `auth.ts`, so both the person's own
  deletion and an admin's removal) runs `eraseSupportPerson` (`support/erase.ts`) before the
  user row goes, in one transaction. Their contact and any merged into it lose name, email and
  account and get `deleted_at`; every message in their conversations keeps its kind, time and
  event and its words become `supportErasedText` ("Deleted with the account"), an event's its
  wording without a name; their own messages lose their author, the team's keep it. A
  conversation keeps its times, status and assignee, its subject is replaced and the page it
  started on (`started_path`) goes; a rating keeps
  its score and assignee and loses its comment; the agent's waiting draft and the reply email
  links go. Their files' bytes and rows go after the transaction; if the bytes can't be
  removed, the rows are left unsent for the hourly sweep. Reports read the same before and
  after.
  - A visitor cookie naming an erased contact starts a fresh one (`visitorContact`, `claim`
    and the files' block check skip `deleted_at`). The inbox shows the contact as "Deleted
    account" (`supportErasedName`, `customer.deleted`) and the words in italics.
- **Import** (Settings → Import; `POST /api/admin/support/import` with `{ csv, dryRun }`, in
  `team-routes.ts` and `support/import.ts`; the shape in
  `packages/contracts/src/support-import.ts`, the CSV reader and column helpers shared with the other imports in
  `packages/contracts/src/csv.ts`) brings in past conversations from a CSV with a row per
  message. The browser checks first (`dryRun`, which writes nothing and isn't audited), then
  imports; both read and plan the same way, and the import plans again inside one transaction
  under `pg_advisory_xact_lock(143, 3)`.
  - Rows group by their `conversation` value and sort by time; a group with any bad row is
    left out whole, and the result lists the first 200 bad rows by line with a reason. A time
    more than five minutes in the future is bad, as one that can't be read is. Each
    conversation keeps `import_key`, a sha256 of its value and customer email (a partial
    unique index), so the same file again adds nothing.
  - Its contact is an account's when the email is the account's and confirmed
    (`emailVerified`), else one an earlier import made, else a new one. Never a visitor's:
    the address a visitor types into the bubble isn't checked, so matching it would show
    someone's past conversations to whoever typed it. An import's contact is in nobody's
    cookie. If the bubble makes an account's contact while the import runs, the import uses
    that one (`onConflictDoNothing` on `user_id`).
  - One open per contact: an open or waiting conversation whose contact already has one comes
    in resolved, and within the file the latest stays open. A team or note row with no
    `teammate_email` is the importing admin's; one naming someone who isn't an admin is bad.
  - Imported conversations are read on both sides, have `emailed_at` and `pushed_at` set and
    no wait or assignee, so nothing emails, pushes or alerts. Their surface is `site`.
  - Its body is spared the app's 1 MB limit (`isSupportImportUpload` in `app.ts`) and takes its
    own, twice the 5 MB file limit; over 20,000 rows is 413. Audited as `support.imported`
    with counts only.

## Who can do what

| Who | What |
| --- | --- |
| Anyone, signed in or not | Write from the bubble, send and open their own files, read their own conversation, give an email, have their own conversation emailed to them |
| Admins | Everything in Admin → Support: reply, note, assign, resolve, snooze, block, settings, saved replies, who gets new conversations, Reports and their CSV, the zip of every conversation, importing past conversations |
| The read-only demo (viewer) | Reads Admin → Support with customers masked and every message's words hidden (`supportHiddenText`), but opens customers' files as the team does (open by design); its own bubble writes as a visitor, never as the shared account, under a visitor's upload limits. Saved replies, the team and ratings' scores are read as they are (open by design); a rating's comment is hidden like a message's words. Reports and their CSV read with names masked; its bubble can't email a chat. It's refused the zip of every conversation (even its state) and the import |
| Content editors | No Support: `requireAdmin` refuses `/api/admin/support/*` |

Admin writes need the passkey step-up and are audited as `support.message_sent` (its kind,
never its words), `support.conversation_updated`, `support.contact_blocked`,
`support.contact_unblocked`, `support.settings_updated`, `support.saved_reply_created`,
`support.saved_reply_updated`, `support.saved_reply_deleted` (never the words),
`support.team_updated`, `support.exported` and `support.imported` (counts only; an import's
check isn't audited). A read mark, a typing signal or a file waiting to go isn't a change and
is exempt from both; the reply that sends files is audited with how many.

## How it works

**Tables** (`packages/db/src/schema/support.ts`, migrations `0145_support`,
`0146_support-agent` (PRD 142), `0147_support-settings` and `0148_support-files`):
`support_contacts` (an account's or a visitor's; `merged_into_id` once a visitor signs in),
`support_conversations` (status, assignee, where it started, and each side's last message and
read), `support_messages`, `support_email_links` (only the token's hash is kept) and
`support_settings` (one row) and `support_attachments` (a file's kind, name, size and storage
keys, its uploader, and its message once sent; part B2). `support_conversations.pushed_at`
marks the last reply pushed, and an index on `last_team_at` keeps the push and email jobs'
look for recent replies cheap.
PRD 143 adds `snoozed_until`, `awaiting_since` and `alerted_at` to conversations, `assignment`
to the settings, and `support_saved_replies`, `support_availability` and `support_ratings`
(`packages/db/src/schema/support-team.ts`, migration `support-team`). Part B1's
`0151_support-reports` adds `support_messages.hello` and `created_at` indexes for Reports. Part
B2's `0153_support-data` adds `data_exports.kind` and its three one-at-a-time indexes,
`support_contacts.deleted_at` (and `user_id` becomes `on delete set null`), and
`support_conversations.import_key`.

**Routes** (`apps/server/src/modules/support/routes.ts`; shapes in
`packages/contracts/src/support.ts`):

- Customer: `GET /api/support/me`, `POST /api/support/messages` (answers `SupportMe`, sets the
  cookie on a visitor's first message), `POST /api/support/read` (their latest, or the one
  named), `PUT /api/support/contact`, `GET /api/support/link/:token` (a reply email's link, back to the conversation it's about),
  `GET /api/support/conversations`, `GET /api/support/conversations/:id` and
  `POST /api/support/typing`, `POST /api/support/attachments?name=` (the bytes as the body)
  and `GET /api/support/attachments/:fileId` (`?size=thumb` for the smaller copy).
- Team: `GET /api/admin/support/conversations`, `GET|PATCH
  /api/admin/support/conversations/:id`, `POST .../:id/messages`, `POST .../:id/read`,
  `POST .../:id/typing`, `PUT|DELETE /api/admin/support/contacts/:id/block`,
  `GET|PUT /api/admin/support/settings` (a save changes only the fields it sends),
  `POST /api/admin/support/attachments?name=` and `GET /api/admin/support/attachments/:fileId`.
- PRD 143 (`team-routes.ts`; shapes in `packages/contracts/src/support-team.ts`): `POST
  /api/support/rating` (10 a minute), `GET|POST /api/admin/support/replies`, `PATCH|DELETE
  /api/admin/support/replies/:id`, `GET|PUT /api/admin/support/team`. A snooze is `PATCH
  .../conversations/:id` with `status: "snoozed"` and `snoozeUntil`. Part B1 adds `GET
  /api/admin/support/reports` and `GET /api/admin/support/reports.csv` (admins and the demo
  read, 20 a minute between them), and `POST /api/support/transcript` (3 an hour per account
  and per address, 10 per IP address). Part B2 adds `GET|POST /api/admin/support/export` (in
  the data export module) and `POST /api/admin/support/import`.

**The minute tick** (`support.tick()`, scheduled in `apps/server/src/index.ts`) wakes snoozed
conversations whose time has come (`wakeSnoozed`), sends reply emails (`emailUnread`) and the
waiting email (`alertUnanswered`), one run at a time; one failing doesn't stop the others. Two
partial indexes keep its lookups small: open conversations with a wait, and snoozed ones by
time.

All of them answer `Cache-Control: private, no-store`. The read-only guard lets the demo make the
customer's writes as a signed-out visitor (`visitorWrites` in `middleware/read-only.ts`).

**Live.** Changes go out on the real-time channel (handbook page 45) as `support.changed`,
carrying the conversation's id only. Each listener reads again what it may see:

- The customer's stream hears `support:<conversationId>`. The topic's authoriser lets in the
  conversation's account, or the visitor whose cookie names its contact. A visitor's stream
  opens with the cookie alone (`supportGuest`, given to `realtimeRoutes`), and each heartbeat
  checks the cookie's contact still stands, in place of the session. What goes to an
  account's conversation also goes to `user:<userId>` (`customerTopics`), which every stream of
  theirs hears already, so the app's Support page and a signed-in person's bubble follow all
  their conversations on one topic; a visitor's bubble keeps `support:<conversationId>`.
- The team's stream hears `staff:support` (admins and the demo).
- Both sides refresh through `refreshLive` (`apps/web/src/lib/refresh-live.ts`), so a `ready`
  during a screen's first fetch starts that fetch again instead of showing an answer from before
  the stream listened.
- A note or an assignment goes only to `staff:support`. The team's read mark goes to both, and
  only when something of the customer's was unread, so a panel that marks read on every update
  can't set off a loop. A blocked contact's message goes only to their own topic.
- `support.typing` goes the other way: the team's on the customer's topics with a first name,
  the customer's on `staff:support` with none. A blocked contact's typing goes nowhere.

Without a stream (it can't open), the bubble asks again every 15 seconds
(`supportLimits.pollMs`) while the tab is in view, once there's a conversation. The bubble's
switches are read for every public page, so the server keeps them for 10 seconds and drops
them when an admin saves.

## Say hi from Live, and "We're here" (PRD 141, part B)

`apps/server/src/modules/support/hello.ts` and `hello-routes.ts`; shapes in
`packages/contracts/src/live.ts` (`liveChatLimits`). Nothing new is stored until a visitor's
bubble takes a hello, so no migration.

**Say hi.** In Admin → Live (handbook page 13) each row the bubble shows for has Say hi: the
admin writes a line (it starts as "Hi! Anything we can help you with?") and
`POST /api/admin/live/hello {visitor, body}` keeps it in the server's memory for that visitor's
browser, keyed by their analytics cookie (`exp_vid`) or their account, for 30 minutes
(`helloMinutes`), at most 1,000 in all (`hellos`, the oldest dropped first). One at a time per
visitor: a hello is waiting for their tab, then being taken by it, then opened, and another
is refused (409) until the one before is in their conversation; one said after that replaces
it in Live.

- Admins only; editors, members and the demo get 403. It needs the step-up, is audited as
  `support.hello_said` with the page and the surface (never the words), and has a budget of 10
  a minute per admin (`hellosPerMinute`). It answers 404 when the visitor has left Live, 409
  when the bubble doesn't show on their page or a hello to them is waiting or being taken,
  else 202 with the row's new state.
- The visitor's next beat (once a visible minute on the site, counted across pages) answers that
  a hello waits; the bubble then asks `POST /api/support/hello`, which takes it (once) and
  answers `{hello, me}`. Someone signed in on a browser that chatted as a visitor has those
  chats handed to their account first (`claim`, as `GET /api/support/me` does), so the hello
  finds their open one. Only then does it go in, as the service's `hello` (`service.ts`): the
  contact asking (their account's, the visitor their support cookie names, else a new visitor,
  given the cookie), their open conversation, else a new one started on that page, waiting on
  them. Only one is open at a time (part C): the hello takes the same per-contact lock as a
  customer's message, so it never opens a second. It's the team's message from whoever said
  hi, assigned to them when nobody has it, and goes through the same step as a reply
  (`teamReplied`): the events, the agent's draft cleared (PRD 142), the real-time event.
- A hello isn't an answer. Into a conversation waiting on the team (`open`) it leaves the status,
  the customer's wait (PRD 143's waiting email) and the team's read mark alone, so the question
  there still counts in Open chats, Right now and the inbox's unread. Into a snoozed one it ends
  the snooze, as a reply does. It's never emailed or pushed: the conversation is marked emailed and
  pushed as it goes in, unless a reply before it is still waiting to be, which then goes as it
  would have (with the hello in it). A blocked contact's hello goes nowhere. The read-only
  guard lets the demo's bubble take one as a visitor (`visitorWrites`).
- Live shows the row "Waiting for their tab", then Open chat to the conversation. A visitor
  who already has a chat that isn't resolved gets Open chat to it in place of Say hi: by their
  account, or by the support cookie their beats carry (`createLiveChat` notes which contact each
  browser is while they're listed).
- The bubble doesn't take a hello while a message of theirs is on its way (`whileSending`): a
  visitor's first message and a hello at once would each make them a contact. The next beat
  asks again.
- In the browser (`features/support/hello.ts`, `peek.tsx`, `peek.css`) the hello peeks above
  the chat button with who said it and the words (clipped at 140, `peek`), Open and Dismiss
  buttons, and a live region for screen readers; it never opens the panel by itself, and
  opening the panel puts it away. The button shows it unread.

**The team's presence.** While an admin has the admin open and in view, the shell says so every
minute (`useTeamHere` in `features/admin/team-here.ts`, `POST /api/admin/support/here`, 204):
admins only, not while impersonating, and neither a change nor audited, so no step-up. Anyone
heard from in the last 2 minutes (`hereMs`) makes `widget.here` true, and the bubble says "We're
here" with a green dot in place of the office hours, and doesn't ask for an email with the first
message as it does when away. Presence and hellos live in one server process: a second replica
would need a shared store.

**Tests.** `apps/server/tests/unit/support-hello.test.ts` (the store and its states, presence,
where the bubble shows), `apps/server/tests/integration/live-hello.test.ts` (who may say hi, the
audit, the beat's answer, the take, the cookie and the never-emailed conversation, the open chat
on a row, the demo's stand-in ids, a hello into a question that stays open and unread, a reply's
email that still goes, a visitor's chats claimed before a hello, a page without the bubble, a
second hello into the open chat and a new one once it's resolved, presence),
`apps/web/tests/support-hello.test.tsx` (the peek, opening and dismissing it, waiting out a
send, "We're here"), the Say hi and beat tests in `apps/web/tests/live.test.tsx`, the app
screens by path in `apps/web/tests/support-widget.test.tsx`, and the e2e specs
`apps/web/tests/e2e/live-hello.spec.ts` and `live.spec.ts`.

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
new-conversation limit, the settings (a partial save, faces, bad hours and paths), typing both
ways, Seen, the app's Support page (its list, a new conversation, replying into an older
one, and another customer's refused), and one open at a time (a new one and a reopen refused
while one is open, two sent at once, the open one listed and shown first). `support-files.test.ts`
covers files both ways (types by their bytes, the limits, a note's file kept from the customer,
another customer's refused, the image's sandbox, a blocked contact's refused, files picked
before signing in, the sweep's order and grace, a failed store leaving no row) and the push,
`tests/unit/support-uploads.test.ts` the upload limits and the read timeouts, and
`support-samples.test.ts` the sample conversation. The web side has
`apps/web/tests/admin-support.test.tsx` (the inbox, typing in it), `support-widget.test.tsx`
(the bubble: Which pages, the greeting and faces, office hours, suggestions, typing and Seen),
`support-files.test.tsx` (files, two uploads at a time, a send keeping files picked meanwhile,
the sound) and `support-settings.test.tsx` (the settings screen), with the e2e specs
`admin-support.spec.ts`, `support-widget.spec.ts` (with Your chats, a new chat after a
resolved one, and a refused one showing the open chat) and `support-page.spec.ts` (the app's
Support page, on a phone too, and one open at a time) in `apps/web/tests/e2e/`. `install.spec.ts`
checks the bubble clears the "Add to home screen" card and a toast. The app's other specs run with
the app's bubble off (`stubShell`); `E2E_APP_BUBBLE=1` turns it on, to run them on a phone now and
then and check it covers nothing a screen needs.

The agent (PRD 142): `apps/server/tests/integration/support-agent.test.ts` (the modes, the
draft and its Send, Edit and Discard, the handover in words and by button, conversations the
agent leaves alone and the draft that's out of date there, Make it an answer with nobody's
name or email left),
`apps/server/tests/unit/support-agent.test.ts` (asking for a person, the scrubbing),
`apps/web/tests/support-agent.test.tsx` and the e2e spec
`apps/web/tests/e2e/support-agent.spec.ts`.

Running support well (PRD 143): `apps/server/tests/integration/support-team.test.ts` (saved
replies and who may write them, the agent tool, round robin in turn and with nobody available,
the waiting email once a wait, snooze, waking and a reply ending it, and the rating with its
email links). On the web, `admin-support.test.tsx` covers the `/` picker and
`support-widget.test.tsx` the rating, picked from a link; `admin-support.spec.ts` and
`support-widget.spec.ts` cover them end to end, and `support-page.spec.ts` the rating link on
the app's Support page. `support-hours.test.ts` counts a wait's minutes in office hours, and
checks the jumping count against a minute at a time, across the clock changes.

Reports and the transcript (PRD 143, part B1): `apps/server/tests/integration/support-reports.test.ts`
works a week by hand (office hours and every minute, the agent's row, the sample left out, a
hello that isn't an answer, an unanswered hello that isn't a conversation, a chat resolved
without a reply that isn't waiting), checks the CSV against the JSON, who may read them and
their limit, and sends a transcript (a visitor and an unconfirmed address refused, no notes,
someone else's refused, the fourth in an hour refused, the per-IP limit, a long chat's newest
500, the demo refused). `support.test.ts` checks an account's reply link names the chat only
where it's signed in. On the web,
`admin-support-reports.test.tsx` and `support-widget.test.tsx`; end to end,
`admin-support-reports.spec.ts` (desktop and phone) and `support-page.spec.ts`.
