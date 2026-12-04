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
