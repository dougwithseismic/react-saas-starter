# PRD 118: Direct messages, chat spaces and a live room for events

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Circle, Skool, Kajabi, Mighty and Patreon let members message each other, and `docs/MARKET.md`
lists direct messages as table stakes for a community. Our Circle comparison already says chat
is coming. Members today can only post and reply in spaces. This PRD adds talking in real time:
one-to-one messages with an inbox, chat spaces, and (part C) a live room on an event's page.

## Locked decisions

- Real time comes from the server we already run: Server-Sent Events from Hono, fanned out with
  Postgres `LISTEN/NOTIFY` so more than one server instance works. No third-party chat service.
- Messages live in Postgres beside the community. Better Auth sessions decide who's who; every
  read and write is authorised on the server.
- Admins don't read members' private messages. A reported message (and the few around it) goes
  to the existing moderation queue; nothing else is shown to staff.
- Moderation reuses the community's tools: mutes, bans, slow mode, held first posts, reports.
- The read-only demo account sees counts, never message text.
- Notifications reuse the bell, web push (PRD 102 D) and the email preferences, with unread
  messages batched into one email after a delay.

## Acceptance criteria

1. WHEN a member opens **Messages** THE SYSTEM SHALL show their conversations newest first with
   unread counts, and a conversation SHALL update live as messages arrive.
2. WHEN a member messages another THE SYSTEM SHALL respect the recipient's **Who can message me**
   setting (everyone in the community, people I've messaged, nobody) and blocks; a blocked person
   SHALL see nothing that tells them so.
3. WHEN a member reports a message THE SYSTEM SHALL put it, with the messages around it, in the
   moderation queue, and moderators SHALL be able to mute or ban from there.
4. WHEN a member opens a chat space THE SYSTEM SHALL show messages live, with replies in a
   thread, reactions, mentions and the space's access rule and moderation.
5. (Part C) WHEN an event is live THE SYSTEM SHALL show its stream embedded on the event's page
   with a live chat and a Q&A tab (upvotes, answered), the host's pinned message, and who's in
   the room; WHEN it ends the chat and top questions SHALL go into the event's chat summary and
   its replay lesson.

## Parts

- **Part A: messages.** The real-time channel, one-to-one messages, the inbox, unread badges in
  the bell and the phone tab bar, Who can message me, block, report, push and the batched email,
  agent tools that read a member's own messages only.
- **Part B: chat spaces.** A chat kind of space with live messages, threads, reactions,
  mentions, slow mode, held first messages, and the space's access rule.
- **Part C: the live room** (the user said go on 2026-12-04: "lets deliver everything thats
  planned"). An embedded stream
  (YouTube, Vimeo or a Zoom webinar's watch link) on the event page, the live chat and Q&A,
  attendance, and the transcript into the replay. No video is hosted by us.

## Tasks

- Read PRD 102 (community, moderation, events, push), PRD 101 (profiles) and handbook 45.
- Part A fixes the real-time contract (channel, event names, auth); B and C build on it.

## Built

### Part A (messages and the real-time channel)

Built 2026-12-04 on `autopilot/118a-messages`. Migration `0127_messages` (numbered at merge):
`realtime_events`, `direct_conversations`, `direct_participants`, `direct_messages`,
`direct_message_reports`, and `who_can_message` and `message_emails` on
`community_member_settings`. The Circle and Substack comparisons now say members message each
other (Circle's Chat row moves to `partly`: no chat spaces yet), so the template moves a point:
65 (numbered at merge).

- **The real-time channel** (`packages/contracts/src/realtime.ts`, `modules/realtime/`): one SSE
  stream per tab at `GET /api/realtime`, signed in only, 10 per person per instance. Topics are
  `user:<id>` (always) plus `space:<id>` and `event:<id>` asked for with `?topics=` (parts B and
  C register who may read them with `authorise`, checked at open and every 25-second
  heartbeat). `publish` inserts into `realtime_events` and `NOTIFY`s the id in one statement, so
  events go out on commit; each instance `LISTEN`s once and fans out. Ids only go up:
  `Last-Event-ID` (or `?lastEventId=`) replays up to 500 events from the last 10 minutes, else
  `reset`. A read-only account's events go through `mask`. Events are kept an hour. In the
  browser `lib/realtime.ts` shares one `EventSource` per tab (`useRealtime`,
  `useRealtimeEvent`, `useRealtimeTopic`): a new topic reopens it from the last event, a refused
  stream backs off from 2 seconds to 5 minutes, a tab hidden for a minute closes it. Part C's chat
  and Q&A add event types to `realtimeEventData` and an `event:` topic; nothing else changes.
- **Messages** (`modules/messages/`): one conversation per pair (`pair_key`), unread counted
  from `last_read_at`, never stored. Both people must be in the community (signed in, not
  banned, able to read a space); muted everywhere can't send; the demo can't be written to and
  reads counts only. Who can message me (everyone, people I've messaged, nobody) is checked on
  each send; an existing conversation stays readable. Nobody works both ways (a member on Nobody
  can't send either), so no one writes into a conversation the other can't answer. An admin
  impersonating a member can't open their messages or stream, subscribe a device to their
  pushes, or read them through the agent tools. Blocks: what a blocked person sends is
  `withheld`, shown only to them, with no count, push, email or event for the blocker; a block,
  a ban or a mute everywhere also stops the count, push and email for what was already sent. 20
  messages a minute, 100 an hour to one person, 50 new conversations a day (opening one that's
  there is free), 4,000 characters.
- **Reports**: the excerpt (five before, two after, as they were) is stored with the report, one
  per reporter and message (`{ already }` on a repeat). Only admins and moderators of every space
  list and resolve them: leave up, remove, mute everywhere, or ban (admins). Removing clears
  the text from the stream's replay too.
- **Notifications**: the bell's count carries `messages`; the bell has a Messages row, the tab
  bar's Notifications badge adds them, and the Notifications page links the inbox. Push runs
  every 10 seconds, once a message has waited 10 seconds unread, one per conversation (the
  sender's name and 140 characters, or a count). The email waits 15 minutes and batches every
  such conversation for a member, saying who and how many, never what; **Messages you haven't
  read after a while** turns it off.
- **Agent tools**: `my_messages` and `read_my_conversation` read the caller's own messages
  only, and don't mark them read.
- **The web app**: the inbox and a conversation (`messages.tsx`), Message on directory cards and
  profiles (a profile now gives its account's id to a signed-in member who can write), the
  Messages section on the Notifications page, Reported messages in the moderation queue, and
  `live.tsx` writing events into the cache.
- **Fixed on the way**: saving any email preference turned message emails back on (zod 4's
  `.partial()` still applies `.default()`), so `messageEmails` has no default in the input.
- **Tests**: `apps/server/tests/integration/messages.test.ts`, additions to
  `demo-privacy.test.ts` and `member-profiles.test.ts`, `apps/web/tests/realtime.test.tsx`,
  `apps/web/tests/e2e/messages.spec.ts` (desktop and mobile), and the tab bar's badge in
  `install.spec.ts`.
- Open, from the build: no search in messages; no typing indicators or read receipts; the
  reporter isn't told the outcome of a message report (post reports do tell them); deleting an
  account deletes its messages and the reports on them; stream and sending limits are per
  instance, not per cluster (counted in memory, as the server's other limits are); old links to
  posts in a space that sat at `messages` (moved by the migration to `messages-space`, or
  `messages-space-` and the start of its id) land on a conversation that isn't there, with no
  redirect (community addresses resolve in the browser, so a cheap one wasn't to be had).
- **From review**: an impersonating admin could read the member's messages through the agent
  tools and subscribe a device to their pushes; both refuse now. Blocks, bans and mutes now stop
  push and email for messages already delivered. Tabs opened at once can't pass the 10-tab
  limit together. The stream's `ready` carries a random `retry:` and the browser spreads its
  refetch after `reset`.

### Part A in production (2026-12-05)

- Merged as 28a9fd57 (#222); server and web deployed 23:19Z (2026-12-04). Production has 128
  migrations and the `direct_conversations`, `direct_messages`, `direct_participants`,
  `direct_message_reports`, `member_blocks` and `realtime_events` tables. No space sat at
  `messages`, so the data step moved nothing.
- `/api/community/messages`, `/api/community/messages/settings` and `/api/realtime` answer 401
  signed out; `/community/messages` and `/docs/the-community` load.
- Template point 65 patched `/compare/starter-vs-substack` and `/compare/starter-vs-circle`
  (both mention direct messages); a second dry run found 115 pages up to date.
- Renumbered at merge from 0125 to 0127, after PRD 124's 0125 and PRD 122's 0126. The rebase
  also brought the message tests' fixtures up to PRD 124's `join`, `joins` and profile `fields`,
  combined the moderation queue's empty text, and dropped `community/body#AuthorName` from the
  workshops left out, since this part adds its workshop.

### Part B (chat spaces)

Built 2026-12-05 on `autopilot/118b-chat`. Migration `0129_chat_spaces` (numbered at merge):
`community_chat_reads` (`user_id`, `space_id`, `read_at`). Space types gain `chat`. The Circle
comparison's Chat row moves to `yes`, and the Circle and Substack comparisons, the features page
and the community feature page say there are chat spaces, so the template moves a point: 67
(numbered at merge), touching `compare/starter-vs-circle`, `compare/starter-vs-substack`,
`features` and `features/community`.

- **A message is a post** (`modules/community/service.ts`): a top-level `community_posts` row
  with no title and no link in a `chat` space, and its thread is its replies. So reactions,
  mentions, edits with their history and the 15-minute rule, reports, held first posts, slow
  mode, mutes, bans, pins, hides, deletes and restores are the posts' own code, not a second
  copy. `createPost`, `edit` and `reply` refuse a title or a link in a chat and anything past
  4,000 characters; `move` and `createDraft` refuse chat both ways; `saveSpace` won't change a
  space with posts into or out of chat (409). Messages spend a `chat` budget (120 in 10 minutes
  per member per instance), not the posts' one.
- **Reading** (`GET /api/community/spaces/{slug}/chat`): 50 messages a page, newest last, with
  `?before=` the oldest's `createdAt|id` for older ones; each with its visible reply count and
  latest reply, reactions and what the viewer may do; the first page adds the pinned messages
  (what members see, for moderators too), names for mentions, the viewer's `readAt` and a
  `note` when they can't write. `POST …/chat/read` marks it read; a chat's count in the
  overview is others' visible messages since then, or since the member's first visit.
- **Live**: `connect` registers `hearsChat` for the `space:` topic, so a stream hears a chat
  only while the member can open it (checked at each heartbeat). Every change that alters what
  a chat shows publishes `chat.changed` with the space's and thread's ids only; the browser
  (`useLiveChat`) reads the chat or the thread again through the API, which decides what each
  member sees, so held, hidden and demo-masked text never travels on the stream. A chat open
  while the stream can't connect is read again every minute.
- **Kept out**: chat messages don't go in the feed, the fresh count, the digest, the week's top
  posts or the directory's recent posts, and following a chat with "new posts" doesn't announce
  each message. Mentions and replies in a thread still notify.
- **The web app** (`features/community/chat.tsx`): the chat in `SpaceView`, with Load older
  messages, day lines, a New line at the first unread message from someone else, messages
  from one person within 5 minutes grouped, a pinned strip, a New messages button when
  scrolled up, and a composer (Enter sends, Mention, slow mode and held notes). The thread is
  the post page, live, with Move hidden and "Message" for "Post". Message actions show on hover
  or focus, always on a phone.
- **Tests**: `apps/server/tests/integration/community-chat.test.ts` and
  `apps/web/tests/e2e/chat-spaces.spec.ts` (desktop and mobile).
- Open, from the build: every change makes an open chat read all its loaded pages again
  (coalesced to 300 ms), which is fine at a page or two; a chat's unread count elsewhere moves
  on the next overview read, not live; a thread opens as its own page, with no side pane on
  desktop; an approved held message keeps its place in time, so it can land above messages
  sent since; the week's and analytics' post counts include chat messages; the chat budget is
  per instance.

### Part B in production (2026-12-05)

- Merged as 02d78c68 (#232); server and web deployed 02:01Z. Production has 130 migrations and
  the `community_chat_reads` table (empty). The three sample spaces stay discussions and
  announcements; no chat space exists until an admin makes one.
- `/api/community/spaces/<slug>/chat` answers 404 for a slug with no space, and
  `/api/realtime?topics=space:…` answers 401 signed out. `/features/community` now mentions chat.
- Template point 67 replaced `/features`, `/features/community`, `/compare/starter-vs-substack`
  and `/compare/starter-vs-circle`; a second dry run found 115 pages up to date (`/store/product`
  left alone for its unpublished changes).
- Review fix before merge: who hears a chat topic is now worked out once per person for two
  seconds and only for chat spaces, instead of building the whole community scope on every
  published event for every listener.
- Open, from the review:
  - a held message's id is still published on the space's topic (listeners refetch and see nothing);
  - switching a space's kind isn't locked against a post or draft in flight;
  - the week summary and analytics count chat messages as posts;
  - mention names on older loaded pages use the newest page's names;
  - every listening tab refetches on each reaction toggle;
  - a heartbeat error keeps the previous topics (fixed in part C);
  - no tests yet for a private chat's topic being refused, a ban ending a listener's topic, or
    the chat message budget.

### Part C (the live room)

Built 2026-12-05 on `autopilot/118c-live-room`, rebased on polls (#230). Migration
`0131_event_room` (numbered at merge): `community_event_messages` (a CHECK on `kind`, and a
partial unique index for one pin per room), `community_event_votes`,
`community_event_presence`, and `community_events.room_summarised_at` and `room_version`. The events feature's
pitch and a point, the Circle comparison's events row ("Your stream, with live chat and Q&A")
and the Skool comparison's live calls answer mention the room, so the template moves a point:
68 (numbered at merge), touching `compare/starter-vs-circle`, `compare/starter-vs-skool`,
`features`, `features/events`, `features/community`, `features/courses`, `home` and `demos`
(the last four show the events feature's pitch).

- **The room** (`modules/community/room.ts`, `room-routes.ts`): an online event's page holds it
  from 15 minutes before the start until the end (not cancelled). Reading goes through the
  events service's `readable`, so the space's rule, publishing and bans decide who sees it; an
  in-person event has none (404). Writing needs a member who isn't read-only or muted, while
  it's open (409 before and after). With **Hold new members' first post** on, a member none of
  whose posts has gone live can't write in the room until one is approved (the room says so;
  moderators and the host aren't held). Chat messages are plain text up to 500 characters,
  questions up to 300, with control characters and bidi overrides stripped. Questions sort by upvotes then age; a member upvotes others' questions
  once and can take it back. The host, the space's moderators and admins pin one message at a
  time, hide and restore, mark questions answered and delete any message; members delete their
  own. Slow mode counts the room's messages (moderators aren't slowed). Budgets per member: 120
  messages, 300 actions and 100 heartbeats in 10 minutes.
- **Load**: each change moves `community_events.room_version` on in its own transaction, which
  also holds the event's row, so a room's writes go one at a time (two pins at once leave one;
  parallel sends can't slip past slow mode). What every member sees alike (messages, vote
  counts, who's here, names and levels) is read once and kept for a second per room, apart for
  moderators, and never served once the version moves on (on any instance); each viewer adds
  one query for their own votes. Reading the room takes the viewer's scope from `hearingScope`
  (kept two seconds); writes build it fresh. A read-only or signed-out viewer's read isn't kept.
- **Live**: `room.changed` (the event's id only) on `event:<id>`, a topic `authorise("event")`
  grants only to who can read the event, checked again at each heartbeat through the
  community's `hearingScope`. It's published after the change commits, at most once a second
  per event (a burst sends one more at the end of its second); the browser reads the room again
  after a spread 0.4 to 1.2 seconds, and every 20 seconds while it can't attend (the demo).
- **Who's in the room**: the page posts a heartbeat every 30 seconds while visible; seen in the
  last 75 seconds is present (first 50 shown), and anyone heard from while it was open came.
  Coming in publishes nothing; others see them on their next read. While an admin acts as a
  member, the heartbeat only answers with the room: they aren't counted as here or as having
  come, and it's left out of the audit log (`notChanges`). Chat, votes and moderation while
  acting stay allowed and audited, as community posts are.
  Admin → Events → Who answered lists who came, with `rsvp` null for someone who came without
  answering.
- **Afterwards**: `summariseRooms()` in the mail tick writes the room into the event's
  `chat_summary`, once (`room_summarised_at`), for online events ended in the last 30 days,
  never over an admin's own: who came and how many asked and said, the pinned message, the top
  10 questions and as much of the chat as fits, with "And N more messages." Members' words are
  escaped so they can't format, and addresses (`http://`, `https://`, `www.`) go in as code, so
  none becomes a link nobody chose. A replay made before the tick fills it first, so the lesson
  carries it too. The criterion's "transcript" is the room's chat and questions: with no model
  keys on the server there's no speech transcript or AI summary.
- **The stream**: YouTube and Vimeo play in the page after **Play the stream**
  (`videoEmbedSrc`, the privacy domains); YouTube's poster loads only once the visitor allows
  other sites' content, and until then the button says where it plays from. Any other link (a
  Zoom webinar's watch link, Loom) opens in a new tab. The page's Watch the stream link steps aside while the room shows.
- **The demo account** reads the room through `eventRoomView`, with names as initials and every
  word hidden; the read-only middleware refuses its writes and heartbeats.
- **Folded in from part B's review**: a heartbeat whose topic check fails now ends the stream
  instead of keeping the topics it had (`realtime/routes.ts`); the browser reconnects and
  catches up. The room's test covers an `event:` topic refused to who can't see it and dropped
  after a ban.
- **Tests**: `apps/server/tests/integration/community-room.test.ts`,
  `tests/unit/community-room.test.ts` and `apps/web/tests/e2e/event-room.spec.ts` (desktop and
  mobile).
- **Fixed from review**: the read load (above); the heartbeat while impersonating; the poster
  before consent; held first posts; two pins at once; a publish error inside the pin's
  transaction rolling it back while the route answered 200 (every publish now follows the
  commit); slow mode racing under parallel sends; control and bidi characters; `https://`
  links becoming clickable in the summary; no CHECK on `kind`; a comment in `privacy.ts` that
  had come loose from its function.
- Open, from the build and review:
  - reports aren't applied in the room (a mute, a ban, the hold, hiding and deleting are);
  - no notification says a room opened (the event's reminders already go an hour before);
  - the room's budgets are per instance;
  - the summary is taken once, at the first tick after the event ends: a message a moderator
    hides afterwards stays in it and in the replay lesson's copy, until an admin edits the
    summary;
  - a room's writes queue on the event's row: fine for a busy chat (a few a second), not for
    thousands of writers.

### Part C in production (2026-12-05)

- Merged as c555307e (#234); server and web deployed 05:35Z. Production has 132 migrations, the
  `community_event_messages`, `community_event_presence` and `community_event_votes` tables,
  `community_events.room_version` and the one-pinned-message index.
- `/api/community/events/<id>/room` answers 401 signed out for the three real events, and 404 for
  an event that doesn't exist.
- Template point 68 replaced `/`, `/features`, `/features/courses`, `/features/community`,
  `/features/events`, `/demos`, `/compare/starter-vs-skool` and `/compare/starter-vs-circle`; a
  second dry run found 115 pages up to date (`/store/product` left alone for its unpublished
  changes). `/features/events` now says an online event's page becomes a live room.
- The open items above stand. With parts A, B and C live, the PRD is done.
