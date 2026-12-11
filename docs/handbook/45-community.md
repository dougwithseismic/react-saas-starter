---
title: Community
summary: The members' community at /community (an address Site settings can change), in the site's look. Spaces of discussion, announcements or a course's students, readable by plan, feature or enrolment. Posts with replies one level deep, quotes, @mentions, answers, reactions, unread markers and search. Version history, and soft delete a moderator can undo for 30 days. The header's bell. Moderators per space or for all, checked on the server and audited. Admin → Community for spaces, groups and moderators. Sample spaces, a welcome post and a sample chat space for a community with none. Part A2 - notification settings, mention and reply emails, the digest, reports with escalation, slow mode, first posts held, mutes, bans, agent drafts and tools, Analytics → Community and live updates. Part B - events in a space with a month calendar, going/maybe/can't go with a waitlist, the meeting's link 15 minutes before, reminders by bell and email, calendar files and a private calendar feed, and a recording made into a course lesson. Part C - points from reactions, answers, finished courses and events, nine levels the owner names, spaces and courses that open at a level, the member directory, a leaderboard by 7 days, 30 days or all time, admins' corrections and reaction-ring flags. Part D - the installable app: a manifest with the site's name, icons and colours, a service worker with an offline page and the member's last lesson, Add to home screen from the third visit, a phone tab bar when it's opened from the home screen, and the bell's notifications pushed to devices, off until the server has VAPID keys. Part E - events that repeat every week, every two weeks or every month, an answer for one date or every date, a change to one date or the ones after it, notes and the chat's summary on a past event's page, sample events on a new site, and the /features/events page. PRD 124 part A - questions before joining the community or a space, approved or declined from the moderation queue with the bell, an email and a push, and profile fields the owner chooses, on members' pages and in the directory, where a list's answers filter it. PRD 118 part A - direct messages between members: an inbox with unread counts and a new-message picker by name, live over the site's own real-time channel, who can message me, blocks nobody is told about, reports with the messages around them, and unread messages in the bell, the tab bar, push and one batched email. PRD 118 part B - chat spaces: a kind of space whose messages arrive live, newest at the bottom, each with its own thread, reactions and mentions, under the space's access rule, slow mode, held first messages and moderators. PRD 118 part C - an online event's live room: its YouTube or Vimeo stream on the page, a live chat and a Q&A with upvotes and answered questions, the host's pinned message and who's in the room, then the pinned message, top questions and chat in the event's summary and replay.
area: Product
order: 45
---

## What it does

The community is where members talk to each other and to the team, on the site's own domain,
with the site's members, plans and courses. Part A1 of PRD 102 is the talking; part A2 adds
emails, the digest, reports, muting, slow mode, holds and bans. Part B adds events, and part E
events that repeat and sample events. Part C adds points, levels, the member directory and the
leaderboard. Part D makes the site an app members put on their home screen. PRD 124 part A
asks people questions before they join, and adds the owner's own profile fields. PRD 118 adds
direct messages (part A), chat spaces (part B) and an online event's live room (part C).
PRD 120 adds polls to posts.

Members get, at `/community`:

- **the home feed**: recent posts from every space they can read, newest activity first, with
  "N new posts since your last visit" and a New badge on each;
- **the spaces** beside it (a drawer on phones). A space they can't read still shows, locked,
  and opening it says what unlocks it ("For Pro members…", "For students of Launch it. Start
  the course to join in."). Its posts are never sent to them;
- **a space** at `/community/<space>`, with its pinned posts first;
- **a thread** at `/community/<space>/<post id>`. A post has a title (optional in discussion
  spaces), a body in the formatted text editor (PRD 97) with images, and an optional link
  preview. Replies are one level deep, and a reply can quote another. A post can be marked as
  a question, and its author or a moderator marks one reply as the answer;
- **@mentions**: the Mention button, or `@` in the editor's link box, finds people who can read
  the space. A mention shows the member's current name, never the text typed. A link written to
  look like a mention of someone the post didn't mention shows as plain text. A member's
  mentions notify at most 40 people in 10 minutes, and nobody hears about the same member more
  than once a minute;
- **reactions** from a fixed set (👍 ❤️ 🎉 💡 😂), with real counts and who reacted;
- **profiles** (PRD 101, part A2): an author with a profile shows with its name, and with its
  photo and a link to their page at `/members/<handle>` when their profile allows it (see
  [Members' home](members-home#profiles)). Mentions, the mention picker and the reactions list
  still show account names;
- **unread markers** on each post and a count on each space, cleared when the thread is opened;
- **search** over the posts and replies in the spaces they can read (`?q=` in the address). Its
  box shares the toolbar with the Spaces button and Messages, Moderation and Settings; where they
  don't all fit beside it (a phone, a narrow column) those three take a row of their own, so the
  box keeps room for its words. On a phone the Spaces button is its icon, as the others are;
- **edits**: free for 15 minutes, then the post or reply says "edited". Every earlier version is
  kept, and the author and moderators can read them under Earlier versions;
- **the bell** in the site header: replies to them, mentions, and reactions to their posts
  (grouped: "Ana and 4 others reacted to your post"), new posts in spaces they follow, and what
  a moderator did with a post they reported or wrote ("A moderator checked your report and left
  the post up"). It's read every minute and whenever the tab comes back. Opening one marks it
  read. Its foot links to Notifications;
- **live updates** (part A2): an open thread is read again every 15 seconds, so new replies
  appear, and the feed checks every 30 seconds (and when the tab comes back) and shows a
  **New activity** button rather than moving what's being read;
- **Notifications** at `/community/settings` (the gear in the toolbar, part A2): the digest
  (every day, every week or never), mention emails, reply emails, and for each space they can
  read what they hear in the bell and by email, apart: new posts, replies and mentions; only
  replies and mentions (the default); or nothing. "Nothing" in a space also stops its mention
  and reply emails. Each change saves at once. Members' home's Email section has the digest
  choice too, with a link here;
- **Report** on someone else's post or reply (part A2), with a reason (spam or a scam,
  harassment or hate, off topic, something else) and an optional note. A second report of the
  same post by the same member is taken as already done. Moderators don't get the button.
- **Polls** (PRD 120) under a post. See [Polls](#polls).
- **Events** (part B) at `/community/events`, linked under All posts. See [Events](#events).
- **Members** and the **Leaderboard** (part C) at `/community/members` and
  `/community/leaderboard`, linked under Events. See [Levels and members](#levels-and-members).

### Events

An event sits in a space and takes its rule: whoever can read the space sees the event, and a
locked space's events are never sent. Members get:

- **the calendar** at `/community/events`: a month grid on wide screens (`?month=2026-12` in the
  address, with the months either side and This month), an agenda of what's coming up grouped by
  day on phones, and Past events below. Times are in the member's own time zone. An event that
  runs past midnight shows on each day it touches, its time on the first;
- **On now**: an event that's on, or starts within 15 minutes, leads, above the calendar and
  above the community's home feed (`OnNowInFeed`), marked **On now** or **Starting soon**. It's
  read from the events list by the browser's clock (`onNow` in `events.tsx`, ticking every 15
  seconds), so it shows without waiting for the next read, and the agenda's Coming up has the
  rest;
- **an event's page** at `/community/events/<id>`: its cover, title, when (with the event's own
  time when it reads differently, "(Fri 4 Dec, 19:00 GMT where it's run)"), where, the host, the
  space and the description. A cancelled event stays, marked;
- **an answer**: Going, Maybe or Can't go, with how many are going, maybe and waiting, and the
  places left when there's a limit. Going past the limit is **Join the waitlist**; the member
  sees their place in line, and the first in line gets a place that opens, and is told. While
  the event is on, the page stops asking: **Who's going** shows the counts, and a member who
  isn't going presses **Join in** (it answers Going) by the meeting's place on the page, which
  then shows **Join the meeting**. Add to calendar shows only before it starts;
- **the meeting's link** for an online event: **Join the meeting** shows to members going, the
  host and the space's moderators from 15 minutes before it starts until it ends. Before then the
  page says when it will appear. A stream's link (**Watch the stream**) shows to anyone who sees
  the event. Neither is ever in a calendar file or an email;
- **add to calendar**: an `.ics` file, Google Calendar and Outlook links;
- **reminders** in the bell and by email, to members going or maybe: a day before (while more
  than two hours are left) and an hour before. Members who answered (the waitlist too) hear about
  a cancellation or a new time; a new time is reminded again. Notifications has **Events you
  answered** to turn the emails off;
- **Your calendar** in Notifications: a private address a calendar app subscribes to, holding
  the events they answered going, maybe or the waitlist to (coming up, and the last 60 days).
  **Make a new address** stops the old one;
- **a replay**: once an event has ended and an admin made its recording a lesson, the page links
  to **Watch the replay**;
- **what was covered** (part E): once an event has ended, its page shows the notes and, under
  **From the chat**, the chat's summary, when an admin wrote them;
- **a series** (part E): a date of an event that repeats says how ("Every week on Thursday",
  and its last date if it has one) on its card and its page. **Answer for** picks **This date**
  or **Every date**. Every date answers each date still to come and each date added later, and
  shows what they answered for the series; when one date is full, Going joins that date's
  waitlist. A member can still change one date. Each date keeps its own answers, reminders,
  calendar file and place in the feed;
- **the live room** (PRD 118 part C): an online event's page, from 15 minutes before the start
  until the end, holds its stream, a chat and a Q&A. See [The live room](#the-live-room).

An online event with no meeting link or stream yet says so ("The host hasn't added the
meeting's link yet"), rather than promising one. The join, stream and replay buttons sit in one
place on the page (`EventStage`), with the live room there while it's open.

The read-only demo account sees real events with their title, description, place and host
hidden, never a meeting's or stream's link, and can't answer or subscribe. Sample events show
their words while they're still the sample's; anything the owner changed or added, any link and
the host stay hidden.

**Admins**, in **Admin → Events** (PRD 147 moved them there from Admin → Community, whose card
now links to `/admin/events?audience=space`, and `/admin/community#events` redirects; see
[Events](events)): New event (who it's for, a space, start
and end in a time zone, which defaults to the site's, online with a meeting link or a stream, or
in person with an address, a host, a limit on places, a description and a cover), Published or a
draft, **Edit**, **Who answered** (going, then the waitlist, then maybe, with Copy who's going;
an online event also lists who came to its live room, marked **Came**),
**Cancel event** (it stays listed, and who answered is told), **Delete** (one still to come
that people answered must be cancelled first, so they're told), and after it ends:
the recording (a video from the media library or a link), notes and the chat's summary, then
**Replay as a lesson**, which adds a published lesson at the end of a course's module with the
video, the notes and the chat's summary. An agent's events (`create_community_event`) arrive as
drafts there.

A new event can **Repeat** every week, every two weeks or every month (the same weekday of the
month, such as the second Thursday or the last Friday), with an optional **Last date**. The form
shows how it reads ("Every week on Thursday"). The first eight dates are made at once and the
series keeps eight ahead. Each date can run until the next one starts. A date in a series is
listed with its series' rule, and **Edit** asks what to **Change**, the way calendars do:

- **This date**: the change is for this date alone;
- **This date and the ones after it**: only the fields that changed go to this date and every
  later date that hasn't started, and the dates after it are made with them. A new time moves
  them all to the new weekday and time. **Last date** ends the series there, or with no end
  carries on. Dates past a new last date go; one people answered is cancelled, so they're told.
  Notes, the chat's summary and the recording stay with their own date.

**Cancel event** and **Delete** ask the same: this date, or this date and the ones after it,
after which the series makes no more dates. How often it repeats can't change: end the series
and start a new one. Agents can't make a series.

**Sample events** (part E). A new site's calendar isn't empty either. The site patch,
`site:reset` and demo staging add, after the sample spaces: **Office hours**, every week on
Thursday at 17:00 in the site's time zone, in Questions, so it never goes stale; and a **Live
lesson** six days ago, in Announcements, with its notes and the chat's summary, and the sample
course's first lesson as its replay when that lesson is there. Both are online and hosted by
the first admin. Neither has a meeting link: the owner adds theirs in Admin → Community →
Events, so no third-party address is made up, and nobody is made up to answer. They come once:
a community with events, or where an admin has added or deleted one, never gets them.

### Levels and members

Members earn **points** when others find what they share useful, and climb nine **levels**:

- **what earns points**: a reaction from someone else on their post or reply (1 point), their
  reply marked as the answer to someone else's question (5), finishing a course (10, once) and
  going to an event, counted once it's over (3). Their own reactions and answers never count,
  and one person's reactions count up to 5 times a day (UTC) toward another's points. Points
  are counted from what happened, never kept as a total, so a removed post, a reaction taken
  back or an answer unmarked takes its points with it;
- **levels** start at 0, 5, 20, 65, 155, 515, 2,015, 8,015 and 33,015 points, named Level 1 to
  Level 9 until the owner names them. A member's level shows as a small numbered ring beside
  their name on posts and replies, on their profile ("Level 3: Regular") and in the directory;
- **what a level opens**: a space can be for members at a level and above, and a course can open
  for them too (as well as its plans or email). A locked space says "Unlocks at level 3…", and
  a locked course "It unlocks at community level 3";
- **the Leaderboard** page: the member's level with how far they are from the next, the ten
  members with the most points in the last 7 days, 30 days (the default) or all time
  (`?window=week|month|all`), their own place when they're not in the ten, each level with what
  it opens (the spaces and courses whose names they can see), and how points work. The owner
  can turn the board off; the page then shows the levels alone;
- **Members**: everyone whose profile shows to members (PRD 101), most points first, 24 a page,
  with their photo, name, level, a Team or Moderator badge, where they are, when they joined,
  their bio, the owner's profile fields they filled in (PRD 124; never the private ones) and
  their newest posts in spaces the viewer can read. Search (name, handle, bio and text fields),
  location, a level and up, when they joined, and an answer to each list field (`?field=<field
  id>:<answer>`, one per field) filter it, all in the address so a filtered list can be shared.
  A filter on a field that's gone or private is ignored. A hidden profile, someone banned from the site or the community,
  isn't listed, and banned people are off the leaderboard.

**Admins**, in Admin → Community → **Levels** (`#levels`): each level's name and the points it
starts at, what each kind of contribution is worth, how many of one person's reactions count a
day, and **Show the leaderboard**. New values apply to everything already earned. **Members'
points** finds a member by name or email (the top 20 without a search) and shows where their
points came from, with **Correct**: points added or taken away with a reason, kept in the audit
log. The moderation page (`/community/moderation`) shows admins **Possible reaction rings**: two
members who reacted to each other's posts 10 times or more each way in the last 7 days, with
**Looks fine** to dismiss the pair for a week.

The read-only demo account sees the directory, the leaderboard and Admin's points with real
people's names, bios, places and reasons hidden, and its searches find only the demo's people.

Nobody signed out reads anything: the community asks them to sign in or create an account. The
read-only demo account can read but can't post, reply, react or mark anything read. It reads
real members by their initials, without avatars or a link to their profile's page, and what they wrote, its picture and its
link preview hidden (`community/privacy.ts`, PRD 114). A real reply on a template post is
still hidden, and its search matches a reply by the reply's own id and author.

**Moderators** are members an admin names in Admin → Community, for one space or for all of
them. Admins moderate every space. In the spaces they moderate they can hide and show again,
delete and restore (for 30 days), pin, close to replies and move posts. They see hidden and
deleted posts, marked, where members don't. A moderator of one space who tries any of this in
another is refused, and the refusal is in the audit log. In a space they can't read, they're
told the post isn't there, as anyone is, and that's in the audit log too.

Members' home (PRD 101) links to the community, at its current address, once the member can
read one of its spaces. The two can't overlap: members' home refuses an address at or under the
community's base, and the community refuses a base at or above members' home.

**Moderation, part A2.** Moderators and admins get a **Moderation** link in the toolbar, with
how many items wait, opening `/community/moderation`:

- **reports**, grouped per post: how many, the reasons with counts, up to five notes and when
  the first came, never who reported it. **Leave it up** dismisses them, **Hide** or **Delete**
  acts on the post; either way every open report on it closes, and each reporter hears the
  outcome in the bell, never from whom. A report nobody acts on is **Sent to admins** after the
  community's limit (`escalateHours`, 24 to start with, 1 to 168), by email too; in a space with
  no moderator of its own it goes to admins at once;
- **held posts**: with **Hold new members' first post** on, a member's first post or reply
  waits (`held_at`) until a moderator approves or declines it. Only its author (marked "Waiting
  for approval") and the moderators see it, and nobody is notified until it's approved.
  Moderators and admins are never held;
- **Mute**: a moderator mutes a member in a space they moderate, or everywhere if they moderate
  every space, for 1, 3, 7 or 30 days or until unmuted, with a reason only moderators see. A
  muted member still reads, but can't post, reply or react there, and the composer says until
  when. Admins and the space's moderators can't be muted. The queue lists the mutes, each with
  Unmute. A mute everywhere also stops comments on lessons and posts (PRD 101 part B), and
  Admin → Comments' Mute writes the same mute, so one place says who can't write;
- **Ban** (admins only, from the queue or Admin → Community → Banned by email): every space
  closes to them and they read "You can't take part in this community". It removes their
  moderator roles. Their account, plan and courses stay. Admins can't be banned.

**Slow mode** is per space (Off, 10 or 30 seconds, 1, 5 or 15 minutes, or an hour): a member
waits that long between posts and replies there, and a refusal (429) says how long is left.
Moderators and admins aren't slowed. The composer says when it's on.

**Admins**, in Admin → Community (`/admin/community`):

- make **spaces**: a name, an address, an emoji, a description, a type and who can read it:
  - types: **discussion** (anyone who can read it posts), **announcements** (only admins and
    moderators post; members reply) and **course** (for a course's students);
  - who reads it: everyone signed in, any paid plan, some plans, a feature or the buyers of a
    product ("Bought a product"; the paywall's rules, PRD 94), or the students of a course.
    "Free with your email" isn't offered: everyone here is signed in. A space naming a product
    the store hasn't got isn't saved (400), and the store won't delete a product a space names;
- put spaces in **groups**, and order both;
- add and remove **moderators** by email, for a space or all spaces;
- set each space's **slow mode** (part A2);
- in **Moderation** (part A2): what's waiting, a link to the queue, how many hours before a
  report goes to admins, and Hold new members' first post;
- publish or discard **Drafts from agents** (part A2): posts an agent drafted with
  `draft_community_post`, published as the admin's own post (`#drafts` on the page);
- **Banned** (part A2): who's banned, Unban, and ban by email with a reason;
- **Export members** (PRD 134, in the page's header): a CSV with a row per person who has
  posted, replied, reacted or visited the community, by name: their name, email and handle,
  level, level name and points as the community counts them, posts and replies still up (not
  hidden, deleted or held, nor in a thread that's down), first and last visit, and whether
  they're banned. It's `GET /api/admin/exports/members` (`modules/site-export/`, admins only,
  not audited; the read-only demo's button is off, saying why). The demo's made-up people are
  left out (see [Admin panel](admin-panel), export what you own);
- add the community's page from the template if it's missing.

**Analytics → Community** (`/admin/analytics?view=community`, part A2): active members
(posted, replied or reacted), posts and replies this week and for each of the last 12 weeks, how
many members who joined one to eight weeks ago took part in their first week, and, over the last
90 days, paying organisations whose members took part beside quiet ones: how many, how many
cancelled and what they paid. Hidden, deleted and held posts don't count.

Admin → Site settings → Community (`/admin/site/community`) changes the address, to one or
two parts the app doesn't use (`/club` or `/talk/members`). It's refused while a page has that
address or one under it, and once it's moved Admin → Pages refuses a page there or under it.

**Sample spaces.** A new site's community isn't empty. The site patch, `site:reset` and demo
staging add three spaces to a community that has none: Announcements (only admins and
moderators post), Introductions and Questions, all for everyone signed in. Announcements has a
pinned welcome post, and the other two a starter thread each, posted by the site's first admin,
who can edit them as their own. Nothing else is made up: no replies, reactions or members. They
come once. A community with spaces, or where an admin has added or deleted one, never gets them,
and spaces an owner removes don't come back. With no admin yet, the spaces come without the
posts. Like any space, one holding a post can't be deleted: move the post first, or lock the
space to admins.

**A sample chat space.** With the sample spaces comes Lounge, a chat space for everyone signed
in, after them in the list. The first admin's pinned welcome message says what the chat is for
and that replying to a message opens a thread beside the chat, and two replies by them under it
show one. It comes once, and not to a community that already has a chat space, has a space at
`/community/lounge`, or where an admin has deleted a space; an owner who removes it doesn't get
it back. With no admin yet it waits until there is one.

**Made-up people are labelled.** The template never adds members, but the demo site's seed adds
a few replies to the sample threads by people it made up (introductions, and a question
answered; see [Admin panel](admin-panel)). Their replies don't move a thread up or count in a
digest, and quoting or mentioning one of them tells nobody. Wherever the community names an
author (a post, a reply, a chat message, the thread beside the chat, a search result, a quote
and the moderation queue), one of them has a **Sample data** badge beside the name, whose hover
says the demo made them up and they can't sign in.

**On the home page** (PRD 106, part B). Under the sample course in the home page's Teach band,
"Ask, share and hear from the team" says what the community is, with **Join with a free
account** (sign-up, then back to `/community`), How it works (`/features/community`) and "Built
with Community" (`communityShowcase` in `site-template/showcases.ts`; see [Site
editor](site-editor)). Sample spaces are open to anyone signed in and sign-up asks for no email
confirmation first, and a sign-up whose `redirect` is under `/community` skips the app's
onboarding (workspace, team, tips) until they open the app, so the button leads straight in.
It's template content: an owner edits or
removes it like any section.

The community's page is a system page designed in the editor, like the newsletter's: the
Community block with its heading and intro. The pages list badges it Community, and it can't be
deleted. Its feed is never invented: the editor's canvas says what members see, and an empty
space says so plainly.

### The installed app

Part D lets members put the site on their phone's home screen and use it like an app:

- **installing**: the site has a manifest (`/manifest.webmanifest`) with its name, the App icon
  from Site settings (and the starter's own icons at the sizes it doesn't cover), Primary as
  the theme colour and Page as the background. It opens at members' home. On a phone's browser,
  a signed-in member gets **Add this site to your home screen** from their third visit, never
  the first: an **Install** button where the browser offers one (Chrome, Edge), and Safari's
  steps on iPhone and iPad ("Tap Share, then Add to Home Screen"). **Not now** keeps it away
  for two months;
- **the tab bar**: opened from the home screen on a phone, a bar along the bottom leads to
  **Home** (members' home), **Community**, **Courses**, **Notifications** (with the bell's
  unread count) and **Profile** (their page once they've saved one, else members' home, where
  they make it). Community and Notifications show once the member can read a space. The
  lesson player's bar and the cookie banner sit above it. Videos go full screen from their own
  controls;
- **offline**: pages the server let be stored are kept as they're opened, the 30 most recent,
  and the build's files once fetched. Offline, a kept page shows; any other shows **You're
  offline** with the member's last lesson (its title, course and text, kept in this browser
  when they opened it, only a lesson they could read in full) and the pages they opened
  recently. A members-only page rendered for someone is marked private, so it's never kept.
  Signing out (or switching account) forgets the lesson and the kept pages, and turns push off
  in that browser unless the member who turned it on is the one signed in now;
- **notifications on this device**: the Notifications page (`/community/settings`) now opens
  with **Recent**, the bell's list, and **On this device**. A member taps **Turn on
  notifications**, the browser asks, and from then on what lands in their bell is pushed to
  that browser within a minute: one notification says what the bell says ("Bo replied to you",
  with the post's title) and opens it; several at once say "3 new notifications" and open the
  community. Each browser is turned on on its own, up to 10 per member, and **Turn off**
  stops it. Push is never asked for on load. A browser that can't, an iPhone not yet added to
  the home screen, and notifications blocked in the browser each say so. Until the server has
  its VAPID keys, the section says "Notifications on your devices aren't set up on this site
  yet. You'll still see them in the bell." and nothing is asked for. The read-only demo
  account can't turn it on.

### Joining

PRD 124, part A lets the owner ask people a few questions before they join, and let each one in:

- **turning it on**: Admin → Community → **Joining** (`#joining`), **Approve new members
  first**, with up to five questions, each a written answer (up to 1,000 characters) or one of a
  list (2 to 10 answers), needed or optional. A question just added waits to be written: what's
  missing ("Question 1: Write the question", "Give at least two answers to choose from") shows
  when **Save** is pressed, and nothing's saved until it's put right. A space can ask its own the same way, in its
  dialog (**Approve members first**), for the people its rule already lets in. Turning it on
  lets in everyone who already took part: for the community, everyone who has visited it; for a
  space, everyone who posted, replied, opened a thread, reacted, followed it or answered one of
  its events there, and every visitor who can read it now (its feed's readers leave no other
  trace). Turning it off lets in everyone waiting. The questions are kept for next time;
- **asking**: until they're in, every space is locked to a new member (or the one space), and so
  are the member directory and the levels page while the community asks; the home page or the
  space shows the questions with **Ask to join**. Once they've asked it
  says the request is waiting. Their answers are kept with the questions as they were asked,
  in order, and answers to questions no longer asked are dropped. Admins, the team and the
  read-only demo account are never asked; a moderator of any space isn't asked by the community,
  and a space's own moderators aren't asked by it. While the community asks, members-only
  profiles open only to those it has let in (see [Members' home](members-home));
- **deciding**: the request waits in the moderation queue under **Asking to join**, with who
  asked (their name linking to their page as their profile allows), where and their answers.
  Admins decide the community's, even before there are any spaces; a space's moderators (and
  admins) decide the space's. A
  moderator who tries the community's is refused and it's audited
  (`community.moderation_refused`); someone who moderates nowhere is told it isn't there.
  **Approve** lets them in; **Decline** asks first, and they can ask again 7 days on. The
  queue's count and Joining's "N requests waiting" include them;
- **hearing**: the member hears once in the bell ("You're in: your request to join the community
  was approved"), once by email ("You're in: <site>'s community", or "Your request to join…"
  with the date they can ask again) and once by push on their devices.

The read-only demo account can't ask, and has no queue (it can't moderate).

**Profile fields.** Admin → Community → **Profile fields** (`#profile-fields`): up to 12 fields
every member's profile asks for, each a line of text (up to 200 characters), one of a list (2 to
20 answers) or an https link, in the order set with the arrows. A **private** one shows only to
admins and the member. Members fill them in under Profile on members' home; the filled-in ones
show on their page and their directory card, and a list's answers filter the directory. A new
kind clears everyone's answers to the field, so does showing a private one (they were given as
private, and the dialog says so), an answer taken off a list clears it for those who
chose it, and deleting a field deletes the answers. The demo account sees which fields there
are, never a real member's answers.

### Direct messages

PRD 118 part A lets members write to each other one to one:

- **starting one**: **Message** on a member's card in the directory and on their profile page
  opens the conversation (one per pair of members; a second Message opens the same one). It's
  only offered to a signed-in member who can write, never for themselves;
- **New message** in the inbox (`/community/messages?new=1`) opens a picker: type at least 2
  letters of a member's name and it offers up to 8 members, by the name and photo they show,
  and picking one opens the conversation (started if need be). It offers only members who've
  shown themselves to the community: a saved profile that isn't hidden, or a post, reply or
  chat message (or a message in an event's room) other members can read. Someone who has only
  opened the community isn't offered, nor is a hidden profile, whatever they've posted. Of
  those, only members this member may message now: not themselves, nobody banned, waiting on
  the join questions or the demo account, nobody this member blocked, nobody taking messages
  from nobody, and someone taking messages only from people they've messaged once they've
  written. A name matches from the start of any word; emails are never searched or shown.
  Someone who blocked the member still shows (and what's sent is withheld), so the picker
  tells nobody about a block. A member who can't write (muted, taking messages from nobody,
  the demo) is told why instead of being shown names. The empty inbox says how to start a
  conversation, and the directory's empty state links to the picker (**Message a member by
  name**), so a new community with no profiles still has a way in to anyone who has posted;
  when nothing matches, the picker says members show once they've made a profile or posted.
  Opening and closing it replace the address rather than add to history, and closing it puts
  focus back on **New message**. Searches are limited to 60 a minute;
- **the inbox** (`/community/messages`, the **Messages** link in the community's toolbar and
  at the top of the Notifications page) lists conversations newest first, each with the other
  person, the last message and how many are unread. It updates while it's open;
- **a conversation** (`/community/messages/<id>`) shows the newest 50 with **Load older
  messages** above, and stays at the bottom as messages arrive. Enter sends (Shift+Enter is a
  new line), up to 4,000 characters. A message from the other person arrives without a reload,
  and opening the conversation (while it's on screen) marks it read. A member removes their own
  message for both people ("Message removed"), and reports the other person's with the
  community's Report form;
- **who can message me**: on the Notifications page, **Everyone in the community**, **People
  I've messaged** or **Nobody**, checked on every message, in conversations already there too
  (they stay to read). **Nobody** works both ways: a member who takes messages from nobody
  can't send any either, so nobody writes into a conversation the other can't answer. Someone
  who can't write is told why ("Bo isn't taking messages.");
- **blocking**: **Block** in a conversation asks first, then the member stops hearing from that
  person: no messages, counts, pushes or emails, for what they'd already sent too. The blocked
  person isn't told. What they send
  still looks sent to them. The Notifications page lists who's blocked, each with **Unblock**;
- **reports**: a reported message goes to **Reported messages** in the moderation queue, for
  admins and moderators of every space only, with the five messages before it and two after
  as they were when it was reported. A moderator leaves it up, removes it, mutes the sender in
  every space or (an admin) bans them. Nobody else on the team reads members' messages;
- **knowing there's one**: unread messages count in the bell (with a **Messages** row at the
  top of its list) and on the phone tab bar's Notifications. A message left unread for a moment
  is pushed to the member's devices (the sender's name and up to 140 characters; several say
  how many). One left unread for 15 minutes comes in one email for all such conversations,
  saying who wrote and how many, never what. **Messages you haven't read after a while** on
  the Notifications page turns that email off;
- **the demo account** sees its inbox's counts and names, never a message's text, and can't
  send, start or report.

### Chat spaces

PRD 118 part B adds a fourth kind of space, **Chat**, beside discussion, announcements and
course. An admin picks it in Admin → Community, where the choice says what each kind is
(`spaceTypeHints`: for chat, one running conversation, newest at the bottom, with a thread per
message). A chat space is read and opened by the same
access rule as any space, and its moderators, mutes, bans, slow mode and held first posts work
as they do on posts:

- **the chat** at `/community/<space>` shows the newest 50 messages, oldest at the top, with
  **Load older messages** above, a day line ("Today", "Yesterday", a date) between days, and a
  **New** line before the first message from someone else since the member last read it.
  Messages from one person within 5 minutes share one name and photo. It stays at the bottom as
  messages arrive, unless the member has scrolled up to read, when a **New messages** button
  takes them down. Pinned messages show in a strip above it;
- **writing**: a box at the bottom, up to 4,000 characters, with no title or link preview.
  Enter sends (Shift+Enter is a new line), and **Mention** adds `@Name`, which becomes a
  mention when sent. Slow mode says how long to wait, and a member's first message, when
  first posts are held, says it waits for a moderator: only they and the moderators see it;
- **live**: another member's message, an edit, a reaction, a reply count or a moderator's
  change shows without a reload, over the real-time channel. A chat open while the stream can't
  connect is read again every minute;
- **threads, beside the chat**: **Reply in thread** on a message (or its "N replies · last …")
  opens its thread in a panel beside the chat, which stays where it was:
  `/community/<space>?thread=<message id>`, so the thread can be linked to and Back closes it.
  The panel shows the message, a line with how many replies it has, the replies oldest first,
  and a box like the chat's: Enter replies (Shift+Enter is a new line), **Mention** adds
  `@Name`, slow mode and a held first reply say so as in the chat. Replies arrive live, and the
  chat's count follows. Escape, the **×** button or Back closes it, and the member is back on
  the message's thread link; Escape leaves it open while the box holds a draft, or the mention
  picker, a reaction picker or a delete's question is open (Escape closes those instead). What's
  typed in a thread's box stays with that thread while the chat is open: closing and opening it
  again, or a phone turned or a window narrowed past the phone's width, keeps it. A thread
  opened from the chat closes by stepping back, so there's no second chat to step through; one
  opened from a link or a reload closes in place. Opening another message's thread takes the
  open one's place, and one opened as Escape closes another waits for that to land. A read that
  fails on the way (a dropped connection, a restart) keeps the thread on screen and its draft;
  only a message that's gone (404) or out of reach (403) replaces it with a note. Below 1,100
  pixels wide the spaces fold into the **Spaces** drawer while a thread is open, and on a phone
  the thread takes the whole screen with **← <space>** to go back. The message's own address,
  `/community/<space>/<message id>` (the bell's, emails' and search's links, `#reply-<id>`
  included), opens the chat with that thread open and scrolls the panel to the reply; someone
  signed out lands on the space's sign-in card, whose **Sign in** and **Create an account**
  come back to the same thread and reply; nothing of the post page shows on the way. Opening
  a thread marks it read, as the post page does, and again as each reply from another member
  arrives while it's open and in view; a hidden tab marks it when it's shown again. Replies
  that were unread when it opened, or came while the tab was hidden, say **New** until the
  thread is closed; one that arrives while the member is looking doesn't. A closed thread
  shows "Replies are closed." where the box was (a moderator keeps the box, with a line saying
  so). A chat message can't be moved to another space, nor a post moved into a chat;
- **reactions, edits and moderation** are the post's: the reactions bar, **Edit** (the 15-minute
  rule and earlier versions), **Delete**, and for moderators **Pin**, **Hide**, **Approve**,
  **Restore**, **Mute** and **Ban**. On a phone they always show; elsewhere on hover or focus.
  In the thread panel a message and its replies have reactions, **Edit**, **Delete**,
  **Report** and **Earlier versions** (for the author and moderators), and for moderators
  **Approve**, **Hide**, **Show again**, **Restore** and **Mute**; the message also has
  **Pin**/**Unpin** and **Close**/**Reopen**. **Edit**, in the chat and in the panel, is a box
  like the one members write in, holding the text with mentions as `@Name`: Enter saves (as
  an edit, so the 15-minute rule and earlier versions apply), Escape or **Cancel** leaves it
  as it was, and either way focus goes back to **Edit**. A chat thread has no title, quotes or
  answers;
- **unread**: the space's count in the spaces list is others' messages since the member last
  read the chat, which opening it (while it's on screen) marks;
- **left out on purpose**: chat messages don't appear in the home feed, the "new since your
  last visit" count, the digest, the week's top posts or a member's posts in the directory, and
  following a chat space with "new posts" doesn't announce each message. Mentions and replies
  in a thread still notify as on posts. Agents can't draft into a chat;
- **the demo account** reads the chat without its text and can't write or react there.

### Polls

PRD 120 puts a poll under a post (never a reply):

- **writing one**: **Add a poll** in the composer gives a question, two to ten answers (each on
  one line, no two the same), **Members can choose more than one answer**, **Anonymous**
  (moderators see the counts, not who voted for what), an optional closing time, and **Results
  show** after they vote or only to moderators. The composer checks it before anything is sent
  ("Answer 2: …"), and a closing time already past is refused. A poll can't be changed once
  it's posted. Agents' drafts can carry one, and Admin → Community → Drafts shows it;
- **voting**: a member who can reply in the space chooses and taps **Vote**. They see the counts
  then (or straight away once it has closed), with their own answer marked, and can **Change my
  vote** or **Take my vote back** until it closes. Until they vote it says "Vote to see the
  results."; a moderators-only poll says "Only the team sees the results." and shows a member
  only their own answer. A muted member, a removed post and a post waiting for a moderator
  can't be voted in, and say why. The feed marks a post with a poll **Poll**;
- **closing**: its author or a moderator taps **Close the poll**, which sets its closing time to
  now. A closed poll shows the counts to whoever the poll shows them to, and takes no votes;
- **who voted**: the space's moderators (and admins) see the counts beside the answers without
  voting, and **See who voted** lists each answer's votes and the members who chose it, unless
  the poll is anonymous. The read-only demo account sees the counts only: no names, no vote.
  Admin → Community's drafts show an agent's poll with its closing time; one past it can't be
  published, only discarded and asked for again;
- **not in chat**: a chat message can't have a poll.

### The live room

PRD 118 part C puts a live room on an online event's page from 15 minutes before it starts
until it ends. We host no video: the room plays the event's stream link and talks beside it.
Who sees the event sees the room; members who can write in its space chat and ask in it:

- **the stream**: a YouTube or Vimeo link plays in the page once a member presses **Play the
  stream** (nothing loads from them before: YouTube's poster waits for a yes to other sites'
  content, and until then the button says where it plays from); any other link, a Zoom
  webinar's say, opens in a new tab with **Open the stream**, and the page's own Watch the
  stream link steps aside;
- **Live now** (or **Opening soon** in the 15 minutes before) and **who's in the room**: their
  photos and "N here", from the page saying every 30 seconds that it's open;
- **the host's pinned message**, one at a time, above the chat and the Q&A, with who wrote it
  and its **Unpin**, **Hide** and **Delete**. It shows only there: the chat and the questions
  leave it out (`unpinned` in `room.tsx`; the Q&A tab's count too, and "No other questions
  yet" shows when it's the only one), and it goes back to its place when it's unpinned. Pin,
  Unpin, Hide and the others move or swap the button pressed, so the focus goes to the button
  that undoes it where the message now is (the strip's Unpin after Pin, its Restore after Hide),
  or to its tab when the open tab doesn't show it;
- **Chat**: the latest 200 messages, oldest at the top, staying at the bottom as they arrive.
  Messages are plain text up to 500 characters; Enter sends;
- **Q&A**: questions up to 300 characters, most upvoted first. A member upvotes others'
  questions (not their own), once each, and takes it back with a second press. The host marks
  one **Answered**;
- **the host and moderators** (the space's, and admins) **Pin**, **Unpin**, **Hide** and
  **Restore** any message, **Mark answered**, and delete any; a member deletes their own;
- **the space's rules**: a muted or banned member can't write or vote, and slow mode counts the
  room's messages (moderators are never slowed). With **Hold new members' first post** on, a
  member none of whose posts has gone live can't write in the room until one is approved; the
  room says so. Reports aren't used in the room;
- **on a phone** (the page under 810px) the stream sticks under the header while the chat below
  it scrolls, and to the top of the screen when the header slides away; a stream that plays on
  its own site (Open the stream) doesn't stick. The admin's page toolbar (Edit page) steps
  aside while the host writes in the room, so it never covers the message box (see
  [Site editor](site-editor));
- **afterwards** the room takes no more messages, and the pinned message, the top 10 questions
  and the chat become the event's **From the chat** summary, once, unless an admin wrote one.
  A replay made into a lesson carries it. **Who answered** marks who came;
- **the demo account** sees the room's counts and shape without its words, and can't write,
  vote or be counted. Nor is a member counted while an admin acts as them.

## How it works

**The page.** `GET /api/pages?path=/community/...` asks the community hook in
`pages/routes.ts` (after members' home, the store, courses and the newsletter). For any address
under the community's base it answers with the `community/home` system page and
`community: { path, at }`, where `at` is the home, a space or a post (`communityAddress`). The
hook is asked even for an address a page could have, because the base can be moved to one. Site
settings refuses a base a page already has, and `checkCommunityBase` in `pages/service.ts`
refuses to make, rename, move or duplicate a page to the base or under it (409, "/talk is the
community's address…"), so no page is ever hidden behind it. `/community` itself is reserved
like the app's other addresses. Members' home is asked first, so if it's given an address under
the base it answers there. The page carries no posts: the block reads them in the browser with
the member's own session, so nothing private is ever in the server's HTML or cache, and the
server render shows the frame only. Community pages are `noindex`.

**Who reads a space.** `service.ts` builds a scope from the session: the member's plans (their
organisation's subscription), their course enrolments (`viewerOf` from courses) and whether
they're staff, plus the spaces they moderate. `spaceOpens` in the contracts decides:

- staff and the space's moderators always;
- nobody signed out;
- a course space: an enrolment in a course that still opens for them (a lapsed plan closes it
  again);
- otherwise the paywall's `passes`. A rule this build can't read opens for no one else.

Every read goes through it: the feeds, a thread, search, reactions, history, the members picker
and the bell. A post in a space the member can't read is a 404 (403 with what unlocks it for a
space's own feed), so its existence doesn't leak. A reply is judged by its thread's space, never
by its own row's `space_id`: opening, reacting, searching and moderating all look at the thread. The bell checks again when it's read, so a
notification from a space that has since closed for them disappears.

**Joining** (PRD 124, part A). `community_settings.join` and `community_spaces.join` hold
`{ on, questions }` (`readJoinSettings`: nothing saved is off; a value this build can't read
still asks, with no questions, so a broken value never opens the door). `community_join_requests`
holds each request: the member, the space (null for the community), `pending`, `approved` or
`declined`, `asked` or `existing` (let in when it was turned on), the answers with their
questions' labels, who decided and when, and when the bell, the email and the push took it. Two
partial unique indexes keep one pending or approved request per member for the community and per
space, so a double click or a race is a 409. The scope reads the member's requests once
(`joinStateOf`): while the community's state isn't null, every space is closed to them and its
lock says why (`lockOf`: banned, then the community's, then the space's, then the space's rule);
a space's state is worked out only for someone its rule lets in. `joinGate` says who's asked,
for `scopeFor` and `readsSpace` alike: staff and read-only accounts never, a moderator of any
space not by the community, and a space's moderators not by that space. While the community
asks, `belong.ts` refuses the directory and levels with the lock's words (403). Turning approval on runs `letInExisting` before it's saved:
visitors for the community; for a space, its authors, readers, reactors, followers and event
answers in SQL, then each remaining visitor `readsSpace` lets in by the rule as it stands (20 at
a time), and turning it off
runs `letInWaiting`. Deciding (`decideJoin`) updates the row only while it's pending, so two
moderators at once get one decision and a 409. Asking spends the member's post budget. The
bell's join notices are read from the decided `asked` rows (`kind: "join"`), the email is
`joinDecisions` in `mail.ts` (key `join:<id>`, claimed by `emailed_at`) and the push claims
`pushed_at` like the others.

**Profile fields** (`members/profile-fields.ts`). `member_profile_fields` (label, kind, options,
private, position) and `member_profile_values` (one row per member and field, deleted with
either). Saving a profile checks each answer against the fields asked now
(`profileFieldProblem`); an empty answer deletes it and one left out is kept, and the form sends
only the answers it changed, so one an owner's change made stale stays until it's edited. An
answer to a field deleted mid-save is a 400, not a 500. The directory
reads the non-private values for the page's members at once, matches `q` against text fields,
and adds an `exists` filter per `field` pair for a field that shows. The member's page shows the
non-private ones (masked for the demo by `privacyFor`), Admin → Users all of them, and the
member their own answers by field id (`MyProfile.answers`).

**Posts and replies** are one table, `community_posts`: a reply has `parent_id`, and `quote_id`
when it quotes a reply in the same thread. A reply to a reply is refused. A reply locks its
thread's row (`FOR UPDATE`) and takes the thread's space as it is then; a move locks the post
before it moves the post and its replies. So a reply sent while its thread moves lands where the
thread went.

Bodies are checked like other Markdown (`communityBodyProblem`): links to the site, https,
mailto or tel, and images from the media library or https. Quotes and lists nest 10 deep at
most (`communityLimits.nesting`), and a body holds at most 1,000 formatting marks (`*`, `_` and
`~` outside code blocks, `communityLimits.marks`). Thousands of levels overflow the Markdown
parser's stack, and emphasis takes time that grows with the square of its marks. So the check
scans each line's quote and list markers before it parses anything, never throws (a stack
overflow while parsing is a refusal too), and answers 400. In the browser a body past those
limits (saved before them) isn't parsed at all: the same line scan (`communityBodyUnsafe`) says
"This post can't be shown." in its place, and every other body renders inside an error boundary
that says the same if it still can't be drawn. Either way the rest of the thread works. Images
upload to the media library's Community folder.
A link preview is read once when the post is saved (`link-preview.ts`), through the webhooks'
address guard: public https addresses only, no redirects, no cookies, at most 256 KB within
4 seconds. No image is taken from the page, and when anything fails the preview is the site's
name.

**Edits and history.** Every edit keeps the text it replaces in `community_post_versions`; one
more than 15 minutes after posting also sets `edited_at`. The edit reads the row with
`SELECT … FOR UPDATE` in its transaction and saves the version from that, so two edits at once
each keep the text the other replaced. Only the author edits.

**Removal.** Hiding sets `hidden_at`; deleting sets `deleted_at`. Members stop seeing it
everywhere (feeds, search, the thread, the bell, counts), and a deleted post takes its replies
with it. A moderator restores a deleted post or reply within 30 days; after that, restoring is
refused (410) and it leaves the moderators' view too: opening it by its id is a 404 for them as
for everyone. Authors can delete their own; that isn't moderation and isn't audited.

**Mentions** are links to `#member-<id>` (`mentionMarkdown`). Saving a post, reply or edit
records each person mentioned in `community_mentions`, once per post, and only if they can read
the space. Each new row notifies them once, so an edit never notifies twice. A reply notifies the
post's author, and the author of the reply it quotes, unless the reply mentions them (that's
its own notification) or they wrote it.

Two limits keep mentions from becoming spam. A member's mentions notify at most 40 people per
10 minutes (`communityLimits.mentionNotices`, `communityMentionWindowMs`), counted from their
mention notifications. A post, reply or edit that would go over is refused (429) before anything
is saved; a mention the post already had doesn't count again. And nobody is told about the same
member's replies or mentions more than once a minute (`communityNoticeGapMs`): the mention is
kept, the notification skipped. A thread's `names` holds only the people its posts recorded, and
the browser shows a `#member-` link to anyone else as plain text, so a link can't pass itself
off as a mention.

**Reactions** are one row per member, post and emoji (`community_reactions`), so a second
reaction with the same emoji changes nothing. Counts are counted, not stored. Reactions to a post
group into one notification for its author (`group_key`), with the latest names first.

**Unread and visits.** `community_reads` holds when each member last opened each thread; a post
is unread when its last activity is later (or, never opened, later than their first visit).
`community_visits` holds each member's visit: one starts after 30 minutes away, and "new since
your last visit" counts posts by others since the visit before.

**Notifications** (`community_notifications`) have `kind` (reply, mention, reaction, and in
part A2 post and outcome), `actors`, a `group_key` for grouping, `detail` (an outcome's:
approved, declined, hidden, deleted, report acted or dismissed), `read_at` and `emailed_at`. A
new post notifies everyone whose level for its space is "all" in the app or by email; the bell
shows only what their app level for the space lets through (`bellRows`: nothing but outcomes
from a space set to "none", new posts only from one set to "all"), so a member who wants new
posts by email only gets the email and no bell row. An outcome never names the moderator.
Someone the demo seed made up (a `sample_` id) never gets a row: a member who quotes or mentions
one tells nobody (`notify` and `announce` leave them out), and `mail.ts`'s `mailable` leaves them
out of every community email, direct messages' included.

**Emails** (part A2, `mail.ts`). The server's ticker runs `createCommunityMail(...).run()` every
minute. Everything goes through the newsletter's sending (PRD 100): its transport, its block (no
provider, records not passing, sending paused) and its suppression list
(`newsletter_suppressions`; that's the only list it reads). While sending is blocked nothing is
claimed, and an instant email older than two days is let go, so a site without a provider builds
up no backlog. Each run:

1. **instant emails**: unread mention, reply and new-post notifications not yet looked at
   (`emailed_at` null), for people whose settings ask for one and who can still read the space.
   Each is claimed in `community_emails` on a unique `(user_id, key)` before it's sent, and
   `emailed_at` is set, so two servers never send one twice; a send the provider was too busy
   for gives its claim back and the next tick tries again with the same idempotency key;
2. **digests** after 08:00 UTC, daily each day and weekly on Mondays, within a day of when they
   were due: up to 200 a run. The digest is the five most active posts since the period began
   in spaces the member can read, not their own (`topPosts`: replies and reactions since then,
   then newness; replies by `sample_` people don't count). It goes to members who have opened the community at least once (they have a
   `community_visits` row). It's skipped, and the period settled, when they've visited since it
   began or when there's nothing to show;
3. **report alerts**: open reports past the limit get `escalated_at`, and each such post emails
   every admin once per round of reports (`report-post:<post>:<the round's first report>`), so a
   post reported again after its reports were settled alerts again; an admin whose send is
   retried still gets it. With a link to the queue;
4. **comment emails** (PRD 101 part B): a reply to someone's comment on a lesson or post (their
   reply emails, this setting shared) and a comment on a lesson someone teaches or a post they
   wrote (`community_member_settings.comment_emails`), read from the comments service's queue
   (`comments.unmailed`), never to whoever wrote it and only to someone who can still read it,
   claimed as `comment:<id>:<reply|comment>` like the instant emails. Their one-click topic is
   `reply` or `comments`.

Every email carries `List-Unsubscribe` with a one-click POST
(`/api/community/email/unsubscribe/one-click`) and a "turn these off" link to
`/email/community?token=…`, a page in the site's look that turns that topic off on arrival with
no sign-in and links to Notifications. The token is an HMAC of the member and the topic (the
digest, mention emails, reply emails, comments on what they teach or wrote, or one space's new
posts) with `BETTER_AUTH_SECRET`.
Claims older than 180 days are pruned once a day.

**Moderation** routes (`/api/community/posts/{id}/hide`, `pin`, `close`, `move`, `restore`, and
`DELETE` on the post) check the member moderates the post's space (and, for a move, the space it
goes to) on the server. A refusal throws `CommunityRefusal`; the route records
`community.moderation_refused` in the audit log with the post, the space, the action and
whether they moderate anywhere, then answers with the refusal's status: 403, or 404 when the
post is in a space the actor can't read, so the probe learns nothing it couldn't see. Someone
who moderates nowhere gets that same 404 unaudited, like any member. Successful moderation is
audited by the audit middleware's rules in `audit/actions.ts` (`everyone: true`, since
moderators aren't admins), and so is every Admin → Community write.

**Sample spaces** (the A1 follow-up). `templateCommunity` in `site-template/community.ts` holds
them: spaces with `sample_space_` ids, and posts with fixed UUIDs, since a thread's address needs
one. `installCommunitySamples` in `samples.ts` adds them in one transaction, under an advisory
lock, with a `community.samples_added` audit entry. It adds nothing when that entry, a
`community.space_created` or `community.space_deleted` entry, or any space is there. The posts
are by the oldest admin who isn't banned (demo staging names its admin), and are marked read for
them, as their own posts are; with no admin, there are none. The site patch runs it where the
template is or is being added, like the sample products, and prints one line ("Community: added
3 sample spaces, a welcome post and 2 starter threads, posted by …", or "Community: no sample
spaces added, because …"). `--skip community-samples` leaves them out.

**Sample chat.** `templateChat` in `site-template/chat.ts` holds the Lounge
(`sample_space_lounge`), its welcome message and its two thread replies, with fixed UUIDs.
`installCommunityChatSample` in `chat-sample.ts` adds them in one transaction under an advisory
lock, with a `community.chat_sample_added` audit entry: the space after the others, the message
pinned and moved on to its last reply, all by the oldest admin who isn't banned (demo staging
names its admin), marked read for them. It adds nothing when that entry or a
`community.space_deleted` entry is there, when any space is a chat, when another space has the
slug `lounge`, without the sample spaces (a dry run that adds them counts them), or with no
admin. The site patch, `site:reset`, the template's install and demo staging run it after the
sample poll, and the patch prints "Chat: added a sample chat space, Lounge, with a welcome
message and a thread of 2 replies under it, posted by …" (a dry run says "adds"), or "Chat: no
sample chat space added, because …". `--skip chat-samples` leaves it out. The demo account
reads its words in full while they're still the template's (`chatLines` in `privacy.ts`, as
`sampleWords` does for the sample events), with the author masked: once the owner edits the
message or a reply, it's theirs, and reads "Hidden in the demo" in the chat, the thread, a
search (which compares the hit's excerpts) and the history, where only versions still the
template's read whole. The template's other sample posts read whole whatever they say now, as
before.

**Sample people's replies** (the demo seed only). `scripts/demo-sample-data.ts` also writes six
replies on the template's Introductions and Questions posts by Northwind Studio's sample people
and a sample customer (`modules/demo/sample-community.ts`), fixed UUIDs, inserted with no
notification, report or hold, and leaving each thread's `activity_at` as it was, so no digest
picks the thread up; only on posts that are there and open, and `--remove` deletes them before
the sample people. Their times are their own before the run, or, when any would come before
its post, the whole thread spread evenly between the post and the run, in order. The demo
account reads them whole, names too (their authors are `sample_`), and a quote of one
(`sampleCommunityReplyIds`). `AuthorName` in `features/community/body.tsx` draws `SampleBadge`
(the `cm-badge` with `data-role="sample"`, `sampleDataCopy.badge` with `.person` as its title)
beside any author whose id `isSampleData`, so every place that names an author with it labels
them; a search hit carries `sample: true` for one (`communityView`'s search keeps author ids on
the server), and a quote's header finds its reply's author in the thread. Demo staging runs this
step again after it adds the sample spaces, since its sample data comes first.

**Limits.** Each member's writes are rate limited per server: 20 posts, 60 replies, 300
reactions, 30 images and 200 moderation actions per 10 minutes. The Mention box's lookups
(`GET /api/community/members`) are limited to 60 a minute. The read-only middleware refuses
every write from the demo account, and the queue, reports and mutes it reads are masked like
everything else it reads (`communityView(...).queue`).

**Part A2's tables** (migration `0105_community-run`): `community_member_settings` (digest,
mention and reply emails), `community_space_settings` (each member's app and email level per
space), `community_reports`, `community_mutes`, `community_bans`, `community_drafts` and
`community_emails`; with `held_at` on posts, `slow_mode_seconds` on spaces, `escalate_hours`
and `hold_first_posts` on the settings, and `detail` on notifications. Report outcomes,
approvals and declines, mutes, bans, the settings and drafts published or discarded are audited
(`audit/actions.ts`); a member's report itself isn't, so the log never shows who reported.

**Agent tools** (part A2, `agent-tools/community-tools.ts`): `community_digest` (the last
seven days, admins), `draft_community_post` (admins; a draft for an admin to publish, never a
post), `community_moderation_queue` (moderators and admins) and `community_moderate` (admins
only, since every agent write here is an admin's). Part B adds `create_community_event`
(admins; an unpublished event in a space by its address). Part C adds `community_levels` (the
levels, values, cap and leaderboard switch, and a member's points by id or email),
`community_set_levels` (any of those, merged over the saved levels and checked with
`communityLevelsSchema` before `saveLevels`, audited `community.levels_updated`) and
`community_correct_points` (as Members' points, audited `community.points_adjusted`), all
admins'; the demo account reads them masked, finds a member by email only among its own, and
never writes. See [Agent tools](agent-tools).

**Events** (part B, `events.ts` and `event-routes.ts`, migration `0115_community-events`).
`community_events` holds each event: its space, start and end (an event runs 14 days at most),
time zone, place (`online` or `in_person`), meeting and stream links, address, host, capacity,
`published_at`, `cancelled_at`, and after it, the recording, notes, the chat's summary and
`replay_lesson_id`. `community_event_rsvps` is one row per member and event, `going`, `maybe`,
`not` or `waitlist`, and the waitlist's order is `updated_at`. `community_member_settings` gains
`event_emails` and `calendar_token`.

- **Who sees it.** `readable` asks the community's scope: the event's space must open for them,
  it must be published (unless they're staff), and a ban closes every event. A locked one says
  what its space's card says (`lockOf`); one they can't see at all is a 404.
- **Answers.** `PUT /api/community/events/{id}/rsvp` with `{ choice }` locks the event's row
  (`FOR UPDATE`), so two people can't take the last place. Going past the capacity is the
  waitlist (and asking again keeps the place); leaving going, a larger capacity or none fills
  places from the waitlist oldest first (`promote`), each told with a `promoted` notice. An
  event that's ended or cancelled refuses answers (409). 60 answers per member per 10 minutes.
- **The meeting's link** is in an event's answer only for who's going, the host and the space's
  moderators (staff too), from `joinOpensAt` (15 minutes before) until the end. Lists never
  carry it. Calendar files and emails are built without it (`calendarOf`).
- **Notices.** `community_event_notices` rows (`day`, `hour`, `moved`, `cancelled`,
  `promoted`) are unique on `(user_id, key)`: the reminder's key carries the start time, so a
  moved event is reminded again and no server makes one twice. `remind()` runs in the mail
  tick. The bell merges them with the community's notifications (kind `event`, the event's
  title, a link to its page), and only while the member still reads the space. `mail.ts`'s
  `eventNotices` emails them to members with `event_emails` on, through the newsletter's sending
  and suppressions, claimed in `community_emails` like the rest. It shares `eachMailable` with the
  instant emails: a batch is marked as the run's first, then nobody suppressed, read-only, banned
  or out of the space gets one. A notice someone doesn't want (`event_emails` off, a draft) is
  marked and skipped, not left to crowd the batch, and a reminder for an event that's started
  or been cancelled isn't sent.
- **Calendar files.** `GET /api/community/events/{id}/ics` is one event (`calendarFile` in the
  contracts: escaped, folded at 75 octets, `STATUS:CANCELLED` when it is). `POST
  /api/community/calendar` (`{ reset }`) returns the member's feed address,
  `/api/community/calendar/<nonce>.<hmac>.ics`: the nonce is `calendar_token`, signed with
  `BETTER_AUTH_SECRET` and compared in constant time (`signature.ts`, which the emails'
  one-click links use too, each with its own purpose). The feed needs no session, reads as its
  member's scope each time, and a reset nonce stops the old address. The read-only account can't
  make one.
- **Admin.** `/api/admin/community/events` (list, create), `PATCH`/`DELETE …/{id}`, `…/cancel`,
  `…/attendees` and `…/replay`, all `requireAdmin` and audited (`community.event_created`,
  `_updated`, `_cancelled`, `_deleted`, `_replayed`). A change is checked as the whole event
  merged with it; a new start (by a minute or more, worked out under the row's lock) tells
everyone who answered (`moved`). A delete is refused (409) while the event is published, still
to come and answered: cancel it first. The replay locks the event's
  row, adds the lesson with the courses service (`addLesson` with the page made by
  `importedLessonContent`, published), and stores its id, so a second click can't make two.
- **The demo account** reads events through `communityEventsView` (`privacy.ts`). Calendar files
  and the feed hide a real event's words in the service itself (`calendarOf` with the member's
  `privacyFor`), so no route can forget. Sample events (`isSampleEvent`: a sample series' date
  or the sample past event's fixed id) keep a title, description, notes or summary only while it
  equals the template's text (`sampleWords`), so an owner's own words on a sample date are
  masked like any real event's; their links, address and host are always masked. Events demo
  staging makes (`sample_` ids) are the demo's own and read whole.

**Series** (part E, migration `0123_community-event-series`). `community_event_series` holds a
series: its space, `every` (`weekly`, `fortnightly`, `monthly`), `time_zone`, `anchor_at` and
`anchor_index` (where the dates step on from), `minutes`, `until`, the host, `template` (what new
dates start as: the title, description, cover, place and links, places and published) and
`last_index`, the furthest date made or passed over, so a deleted date isn't made again. Each
date is a `community_events` row with `series_id` and `series_index` (unique together) and its
own UUID, so everything part B does to an event (answers, notices, the replay, the feed) works
on a date unchanged. `community_event_series_rsvps` holds members' answers for every date.

- **The dates.** `seriesDateAt` in the contracts steps from the anchor by 7 or 14 days, or to
  the same weekday of the month (a fifth week reads as the last), at the anchor's wall-clock
  time in the series' zone, so 17:00 stays 17:00 when the clocks change. `extendSeriesIn` keeps
  eight dates ahead (`seriesAhead`): under the series' row lock it makes the next ones up to
  `until`, skips dates already past, and carries every-date answers onto the new dates in the
  order they were given (going past the places joins the waitlist). The mail tick runs
  `extendSeries()` before the reminders.
- **Answers.** `PUT …/rsvp` with `{ choice, forSeries: true }` locks the series, then each date
  in index order (the only lock order a series uses), stores the series answer and answers
  every date still to come in a space the member can read. A non-repeating event refuses it
  (409).
- **Changes.** `PATCH` takes `applyTo` (`this` or `following`) and, for following, `repeatUntil`.
  Following applies only the fields given that differ from this date's to this date and the
  later ones that haven't started (each checked whole, its date named in a problem), never their
  notes, summary or recording, and writes them to the template. A new time re-anchors the series
  at this date. A new `until` judges each later date by its new time (this date always stays),
  cancels the ones people answered, with a notice, deletes the rest and sets `last_index` to the
  last date kept; clearing it makes more. The tick skips a series whose next date is past its
  `until` without opening a transaction. Cancel and delete take `?applyTo=following`, and end
  the series at the date before (`until`). A delete is refused (409) if any date still to come
  has answers; deleting every date removes the series.
- **Calendar files.** One VEVENT per date, the same as a single event: each date's `.ics`, and
  the feed lists each date a member answered, every-date answers included. No RRULE, so a
  changed or cancelled date reads right in every calendar app.

**Sample events** (part E). `templateCommunity.events` in `site-template/community.ts` holds
the weekly office hours (`sample_series_office_hours`) and the past live lesson (a fixed UUID).
`installEventSamples` in `event-samples.ts` adds them in one transaction under an advisory lock,
with a `community.event_samples_added` audit entry, hosted by the oldest admin who isn't banned
(demo staging names its admin), in the site's time zone (`site_settings.time_zone`). It adds
nothing when that entry, a `community.event_created` or `community.event_deleted` entry, or any
event is there, with no admin, or without the sample spaces. The site patch prints one line
("Events: added weekly office hours and a past live lesson with its notes, hosted by …", or
"Events: no sample events added, because …"). `--skip event-samples` leaves them out.

**Sample poll** (PRD 120, part B). `templatePolls.community` in `site-template/polls.ts` is a
post in Announcements, "Vote on the next live lesson" (a fixed UUID), asking which lesson of the
sample course the next live lesson should cover: four answers, one each, results after a vote,
never closing. The site patch and `site:reset` post it after the sample events with
`installCommunityPollSample` (`modules/polls/samples.ts`), once, in one transaction under an
advisory lock, by the oldest admin who isn't banned, with a `community.poll_sample_added` audit
entry. Nobody is made up to vote. It adds nothing when that entry is there, when any post has a
poll, without the Announcements space, or with no admin (it comes once there is one). The demo
account reads its words in full (it's in `templatePosts` in `privacy.ts`), with its author
masked. The patch prints "Polls: posted a sample poll in Announcements, …" or why not;
`--skip poll-samples` leaves it out, and the newsletter's sample poll too (see
[Newsletter](newsletter)).

**Levels** (part C, `points.ts`, `belong.ts` and `belong-routes.ts`, migrations
`0116_community-levels` and `0161_community-point-totals`). `community_settings.levels` holds the owner's levels as JSON
(`communityLevelsSchema`: nine names, climbing thresholds from 0, points per kind, the daily
reaction cap and the leaderboard switch); `readCommunityLevels` falls back to the defaults.
`community_point_adjustments` holds admins' corrections (points, reason, by whom) and
`community_point_reviews` the dismissed ring pairs (sorted ids, when). `community_posts` gains
`answered_at`, set when an answer is marked and cleared when it's unmarked.

- **Counting.** `countedSql` in `points.ts` builds one CTE per kind over live posts and replies
  (not hidden, deleted or held, nor their thread): reactions by someone else, ranked per giver,
  receiver and UTC day so only the first `reactionCap` count; answers where the thread's
  `answer_id` is a live reply in it by someone other than the asker, dated `answered_at`;
  `course_enrolments.first_completed_at`; `going` RSVPs on published, uncancelled events that
  have ended; and the sum of corrections. A window (`since`) counts from then, and a day's cap
  is still counted from that day's start; the 7- and 30-day leaderboards count this way on each
  request. `standingsOf` (and `standingOf` for one) turns the counts into points, the
  breakdown, the level, its name and the next one. `readLevels` keeps the setting in each
  process for 10 seconds, and saving writes through, so another server sees a change within
  that.
- **Stored counts.** Reactions and answers, the costly kinds, are counted once per member and
  kept in `community_point_totals` (one row per member, deleted with the account): the counts,
  the `reaction_cap` they were counted with, `stale`, `version` and `counted_at`. They're
  counts, not points, so new point values apply at once. The community's own writes mark the
  people they touch after the write (`markStale`, or `markPostsStale` for a post, its thread's
  replies included): a reaction given or taken back, an answer marked or unmarked, a post
  hidden, shown, deleted, restored, approved or declined, and an account deleted (Better Auth's
  `user.delete` hooks mark whoever it had reacted to). A mark sets `stale` and adds one to
  `version`, adding a row if there's none. `standingsOf` recounts the people it's asked for
  whose row is missing, stale, counted with another cap or a day old (`recountAfterMs`);
  `countedAllTime` (the all-time leaderboard, the directory and its level filter, Admin's
  points search) first recounts every due row, under an advisory lock so one server does it,
  then reads the rows. A recount is one statement that counts and upserts in id order and
  writes the version it read: a mark landing meanwhile leaves the row stale. Courses, events
  and corrections are still counted on every read (an event earns as it ends, which nothing
  marks). A change outside these writes (a script, a sample's removal) is put right within a
  day, or at once with `markStale`.
- **The backfill.** The migration only adds a row, marked stale and never counted, for every
  member who wrote a post or reply; the first all-members read counts them, once, with the cap
  then saved. It doesn't count in SQL, since the cap and the live rules live in `points.ts`,
  and a stale row is recounted by the same code as any other. No row means nothing earned from
  posts.
- **Unlocks.** `spaceAccessSchema` gains `{ level }` (2 to 9) and `courseAccessSchema` gains
  `level` (null for none). The viewer's level is worked out on the server: `createViewers` in
  `paywalls/access.ts` takes a `level` reader (`levelOfUser`), and the courses service's
  `viewerOf` asks for it too, so `spaceOpens` and `rulesOpen` read `viewer.level`. A page's
  paywall asks only for a course's lessons (`viewers.of(c, { level })`), since page rules have no
  level. Level 1 is everyone, so it's never a rule.
- **Authors.** `peopleById` in `service.ts` reads the standings of everyone it lays out, so a
  post's or reply's author carries `level`; search results and the bell, which show only names,
  pass `{ levels: false }`.
- **Routes.** `GET /api/community/directory` (`/api/community/members` is the mentions lookup)
  and `GET /api/community/levels?window=` for members, refused signed out (401) or banned (403).
  `GET`/`PUT /api/admin/community/levels`, `GET /api/admin/community/points?q=`,
  `GET`/`POST /api/admin/community/points/{userId}`, `GET /api/admin/community/point-flags` and
  `POST /api/admin/community/point-flags/dismiss`, all `requireAdmin`; the writes are audited
  (`community.levels_updated`, `community.points_adjusted`, `community.point_flag_dismissed`).
- **The demo account** reads people through `privacyOf`: names, photos, places, bios, emails and
  correction reasons masked, profile links dropped, and a search limited to sample rows
  (`sampleRow`) or itself.

**The installed app** (part D, migration `0119_community-push`).

- **The manifest.** `seo/manifest.ts` builds it from `site.identity()`, members' home's path
  (`/dashboard` until members' home is published, as the tab bar's Home), the App icon and the published colours; `seoRoutes` serves it with `X-Render: on` (so Caddy
  answers with it, not `index.html`), cached for five minutes. The App icon is listed only when
  it's a square public image in the media library (`appIconOf`), at the size it was measured,
  since a phone given the wrong size won't install. The renderer adds `<meta name="theme-color">`.
- **The service worker** is `apps/web/public/sw.js`, served as a file (`/srv` in production),
  registered by `features/install/device.ts` once the page has loaded, never in a frame.
  Navigations go to the network first; a response that's `ok`, same-origin HTML and not
  `private` or `no-store` is kept in `pages-v1` (newest last, 30 kept). `/assets/` files come
  from `files-v1` once fetched (the 200 most recent). `/offline.html`, the manifest and the
  icons are fetched fresh and kept as a fallback; only `offline.html` must be there for the
  worker to install. What the server answers (`serverPaths`: Caddy's `@backend` list, `/mcp`
  and `/preview`) is never touched, navigations to it included, nor is anything else. A new
  `version` drops the old caches. Courses saved for offline (PRD 137, see [Courses](courses))
  live in their own cache, `offline-courses`, which no `version` drops and signing out doesn't
  empty (the page decides, with `forgetUnlessOwner`). The worker reads the saves' index from the
  `offline-courses` IndexedDB (never creating it) at start and on `offline-saved`, and answers a
  saved request from it only when the network fails or answers 5xx: a saved lesson's pages API
  copy (by its path alone), the course's progress, a quiz's form and the files the save holds,
  with a byte range (206) for a saved video. A navigation to a saved lesson, or to
  `/account/offline` with anything saved, gets the saved `/index.html` before a kept page or
  the offline page. Nothing else changes: what isn't saved goes through as before.
- **The offline page** (`public/offline.html`) is static: it reads the lesson from
  `localStorage["offline-lesson"]` (written by `rememberLesson` from the site page, for a lesson
  with nothing sealed and not a preview), the kept pages' titles from `pages-v1`, and the
  site's name and colour from the kept manifest, all written with `textContent`. With courses
  saved for offline it lists them too (**Saved on this phone**, from the IndexedDB, opened
  without creating it), each linking to its first lesson, and links to `/account/offline`.
- **Signing out, or in.** `useResetAuthState` (after sign-out, sign-in, sign-up, two-factor and
  switching account) calls `forgetThisDevice`: the lesson goes and the worker is told
  `signed-out` and empties `pages-v1`. Push stays only when the member who turned it on
  (`localStorage["push-owner"]`, noted when the server took the subscription) is the one signed
  in now, so signing in again after a session ran out keeps it; otherwise the subscription is
  unsubscribed (the push service then answers 410 and the server drops the row). On this
  device re-sends a subscription only for its owner, so the server keeps it among their 10.
  A subscription made with an older VAPID key is replaced when they turn it on again.
- **The tab bar and the prompt** (`features/install/host.tsx`) are drawn from the router's root
  for a signed-in member on a phone (`max-width: 767px`), not on `/admin`, each loading its
  code and stylesheet only when it shows. `display-mode: standalone` (or Safari's
  `navigator.standalone`) picks the tab bar, which sets `data-tab-bar` on `<html>` for the room
  it needs. The prompt counts visits with `lib/visit.ts` (it listens for `site:visit-started`,
  since the site page counts the visit after the prompt may have drawn), holds Chrome's
  `beforeinstallprompt` in `device.ts`, and waits while the cookie banner shows. While it shows
  it publishes the room it takes as `--site-install-room` (`lib/foot-room.ts`), so the support
  bubble rises above it. The bell's
  count now carries the community's `path`, which the tab bar links to.
- **Web push.** `community_push_subscriptions` holds each browser's endpoint and keys (unique by
  endpoint, so a browser moves to whoever subscribed with it last; each member keeps their 10
  newest). `GET /api/community/push` says whether push is on and gives the public key;
  `POST /api/community/push/subscriptions` (signed in, not banned; 409 with the sentence above
  while push is off) and `DELETE` with `{ endpoint }` (their own only). An endpoint must be a
  known push service over https on the default port (`communityPushEndpointOk`: Google's,
  Mozilla's, Apple's and Microsoft's), so the server never posts anywhere else. The read-only
  middleware refuses the demo account's writes.
- **The tick** (`push.ts`, every minute from `src/index.ts`) finds members with a subscription
  and notifications or event notices from the last hour that weren't pushed, claims them by
  setting `pushed_at` (so two servers never push one twice), and skips the demo account, banned
  members and anyone with no open space. It reads `community.notifications(scope)`, the bell's
  own list, and pushes only unread ones it claimed, so a push never says more than the bell
  would: a space they can no longer read, a hidden post or a muted space sends nothing. A 404
  or 410 from the push service deletes the subscription. Without `VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (`pushKeysFrom`), `createCommunityPush` has no sender:
  the tick does nothing, subscribing is refused with the sentence, and production logs
  `pushSetupHint` once at start. Nothing throws.

- **The real-time channel** is one Server-Sent Events stream per browser tab, `GET
  /api/realtime` (`modules/realtime/routes.ts`), for the signed-in person (401 signed out, 429
  past 10 tabs, counted from the check on, so tabs opened at once can't all get past it while
  their topics are checked). It always hears `user:<their id>`; `?topics=space:<id>,event:<id>` asks for more
  (parts B and C), each checked against who may read it when the stream opens and again at
  every heartbeat (a comment every 25 seconds), when the session is checked too. `publish` in
  `modules/realtime/hub.ts` inserts the event into `realtime_events` and `NOTIFY`s its id on
  `realtime` in one statement, so an event written inside a transaction goes out only when it
  commits; each server instance `LISTEN`s on one connection of its own (`listen` in
  `packages/db`, with TCP keepalive and a `select 1` every 30 seconds, so one dropped without a
  word is replaced and its streams told `reset`) and sends the event to
  its streams on that topic, so any number of instances share it. Event ids only go up: a
  browser that reconnects sends `Last-Event-ID` (or `?lastEventId=` after the tab reopened it)
  and gets what it missed from the last 10 minutes, or `reset` (refetch) after longer, past
  500 events, or when this instance lost its `LISTEN` for a moment. `signal` sends a passing
  event (`support.typing`) in the `NOTIFY` payload itself: no row and no id, so it's never
  replayed. Events are pruned after an
  hour, every 10 minutes. A read-only account hears events masked (`mask`): no message text.
  `ready` carries an SSE `retry:` of 1 to 10 seconds at random, so the tabs a restart drops
  reconnect spread out rather than all at once. Screens refresh on `ready`, `reset` and their events through
  `refreshLive` (`lib/refresh-live.ts`): a query still on its first fetch is started again (that
  answer may predate the stream), and the rest are marked out of date. In the browser,
  `lib/realtime.ts` keeps one `EventSource` for the tab
  (`useRealtime`, `useRealtimeEvent`, `useRealtimeTopic`): a new topic reopens it and catches
  up, a stream the server refused is tried again after 2 seconds, then 4, up to 5 minutes, and
  a tab hidden for a minute closes its stream and reopens it when it's back.
  `community/live.tsx` (loaded by `live-host.tsx` at the router's root once someone is signed
  in, so a visitor's page never downloads it; it reads no session of its own, as a second read
  when it mounts would redraw the page) opens it for a member who can read a space and
  writes each event into TanStack Query's cache; on `ready` and `reset` it refetches the
  messages and the bell's count, so nothing sent before the stream opened (or committed out of
  id order while it was away) is missed. A `reset` reaches every tab at once when an instance
  lost its `LISTEN`, so each waits up to 5 seconds at random before refetching. Handle every event as if it might come twice. Caddy doesn't compress `/api/realtime`, which
  would hold events back.
- **Direct messages** (`modules/messages/service.ts`). `direct_conversations` has one row per
  pair (`pair_key`: both ids, lower first, unique), `direct_participants` each side's
  `last_read_at`, `pushed_at` and `emailed_at`, and `direct_messages` the bodies. Both people
  must be in the community: signed in, not banned and able to read a space; a member muted in
  every space can't send (staff and moderators of every space can't be muted, as in spaces),
  and the read-only account can't be written to. An admin impersonating a member can't open
  their messages or stream (`readsBlockedWhileImpersonating` in `admin-security.ts`), subscribe
  a device to their pushes, or read their messages through the agent tools. Who may write is
  checked on every send (`canSend`): a block either way, the other person's `whoCanMessage`
  (`community_member_settings`), and for **People I've messaged** whether they've written to
  the sender before; a sender on **Nobody** is refused too (`nobodyText`). Sending is limited to
  20 a minute, 100 an hour to one person, and 50 new conversations a day (opening one that's
  there spends none); like the server's other limits, these are counted in memory, per
  instance. A
  message to someone who blocked the sender is kept with `withheld`: the sender sees it as
  sent, and it's left out of everything the other person reads, counts, is pushed, emailed or
  streamed. Each send, removal and read publishes `message.created`, `message.removed` or
  `conversation.read` to both people's `user:` topics (the read to the reader only). Unread is
  counted from the other person's messages after `last_read_at`, never stored, and only while
  the sender still reaches the member: not blocked by them, not banned, not muted everywhere
  (`stillReaches` in `counts.ts`, which push and email use too, so a block or a ban stops them
  for messages already sent). The bell's count (`GET /api/community/notifications/count`)
  carries it as `messages`.
- **The new-message picker.** `GET /api/community/messages/people?q=` (`recipients` in the
  service; 2 to 60 characters, 60 searches a minute) answers `{ people, cannotSend }`. A
  member who can't write at all (the demo, muted everywhere, on **Nobody**: `cannotWrite`)
  gets no names and the reason in `cannotSend`; a banned member or one waiting on the join
  questions is refused like the other message routes. Otherwise it matches the shown name
  (the profile's display name, else the account's) from the start of any word, never the
  email or an account name behind a display name. The query keeps people who've shown
  themselves (a `member_profiles` row, or a `community_posts` row that isn't hidden, deleted
  or held, or a `community_event_messages` row that isn't hidden) without a hidden profile,
  and leaves out a site ban, a community ban (not on admins, as `scopeFor` ignores it for
  staff), read-only roles, anyone the community's approval hasn't let in (no approved
  community request, not staff or a moderator) while it asks, a block by the searcher and a
  `whoCanMessage` that refuses them. `reachable()` then checks each match's scope (a space they
  can open, a space's own questions) 20 at a time, reading 40 matches a page until 8 are found
  or the matches run out (400 at most), so people it can't offer never crowd out one it can.
  The result is `DirectPerson`s. A block the other way isn't filtered, so the picker can't reveal one.
  Picking someone calls `POST /api/community/messages`, which checks every rule again. The web
  app keeps the picker open in the URL (`?new=1`).
- **Reports.** `direct_message_reports` keeps the reason, the note and the excerpt (the five
  messages before and two after, with names, as they were), unique per reporter and message;
  a second report from the same member answers `{ already: true }`. `GET
  /api/community/messages/reports` and resolving one need an admin or a moderator of every
  space (`everywhere` in the moderation queue). Removing sets `removed_at` and empties the
  body, in the message's `message.created` event in `realtime_events` too, so a reconnecting
  tab's replay doesn't carry it.
- **Push and email.** `communityPush.messages()` runs every 10 seconds from `src/index.ts`:
  each conversation's unread messages, once the latest has waited 10 seconds (so one read on
  screen isn't pushed), claimed by `pushed_at`; one push per conversation with tag
  `message-<id>`, which the next replaces. `messageEmails` in `mail.ts` runs with the instant
  emails: per member, every conversation whose unread messages began at least 15 minutes ago
  and weren't emailed, in one email, claimed by `emailed_at`, through the newsletter's sending
  and suppressions. Neither goes to the demo account, a banned member or for a withheld or
  removed message, nor for one from a sender who no longer reaches the member (`stillReaches`).
- **Agent tools.** `my_messages` and `read_my_conversation`
  (`agent-tools/message-tools.ts`) read the calling member's own inbox and conversations only,
  read-only, and never mark anything read. Over `/api/agent/tools` or a cookie's `/api/mcp`
  they refuse an admin impersonating the member (403 `FORBIDDEN`).
- **The `messages` address.** `/community/messages` is the inbox, so migration `0127_messages`
  moves a space that sat at `messages` to `messages-space`, or `messages-space-` and the start
  of its id when that's taken. Old links to that space's posts land on a conversation that
  isn't there.
- **Chat spaces** (part B) are `type: "chat"` in `community_spaces`. A message is a top-level
  `community_posts` row with no title and no link, and its thread is its replies, so reactions,
  mentions, edits and their history, reports, holds, slow mode, mutes, the 15-minute edit rule
  and moderation are the posts' own. `createPost`, `edit` and `reply` refuse a title or a link
  in a chat and anything past 4,000 characters (`assertChatBody`); `move` and `createDraft`
  refuse chat; `saveSpace` won't change a space with posts into or out of a chat (409). Posts
  in a chat spend a `chat` budget of 120 in 10 minutes per member per instance, not the posts'.
  `GET /api/community/spaces/{slug}/chat` (`?before=` the oldest's `createdAt|id`) reads 50
  messages, newest last, with their visible reply count and latest reply, reactions, what the
  viewer may do, the pinned ones (first page only; what members see, for moderators too), names
  for mentions, the viewer's `readAt` and a `note` when they can't write. `POST
  …/chat/read` upserts `community_chat_reads` (`user_id`, `space_id`, `read_at`), and the
  overview's count for a chat is others' visible messages after `read_at`, or after the
  member's first visit. `postSpaceIds` keeps chat spaces out of the feed, the fresh count and
  the digest, `announce` skips followers' "post" notices in a chat, and the week's top posts and
  the directory's recent posts leave chat out. `connect` registers `hearsChat` with
  `realtime.authorise("space", …)`, so a stream gets `space:<id>` only for a chat the member
  can open, checked again at each heartbeat; every change that alters what a chat shows
  (`createPost`, `edit`, `reply`, `react`, `moderate`, `approve`, `decline`) publishes
  `chat.changed` with the space's id and the thread's id only. The browser (`useLiveChat` in
  `chat.tsx`) reads the chat or the thread again through the API, which decides what this
  member may see, so held, hidden and demo-masked text never travels on the stream. Bursts are
  read once per 300 ms; `ready` and `reset` read everything on screen again. The demo account
  reads `chat` through `communityView(...).chat` (`privacy.ts`), which hides a message's text
  as it does a reply's.
- **A chat thread beside the chat** (the wave pass, `chat-thread.tsx` and `thread-link.tsx`,
  web only). The open thread is the `thread` search parameter (a message id; anything else is
  ignored), read from the router's `searchStr`; the site's route keys its page by pathname, so
  opening and closing a thread doesn't reload the page. `ChatWithThread` wraps `ChatSpace` and
  provides `ChatThreadContext` (`thread-link.tsx`, so `chat.tsx` and `chat-thread.tsx` don't
  import each other), which gives the chat's thread links (`useThreadLink`) a click that
  navigates to `?thread=<id>` with `resetScroll: false` and no view transition, and
  `aria-expanded` (with `aria-controls` naming the panel, `chat-thread-panel`, while it's
  open); a click with a modifier opens the link in a tab. Opening from no thread remembers the
  history entry it came from; closing steps back when the current entry is the next one with
  the same address (`closesBack`), and otherwise replaces it. A thread opened while a close is
  on its way is queued until the address lands. The panel reads
  `GET /api/community/posts/{id}` (`threadOptions`, the post page's query), replies with
  `POST …/replies` through the chat's `ChatComposer` with a `thread`, which invalidates the
  thread and the chat, and listens with `useLiveChat` on the space's topic, reading the thread
  again when `chat.changed` names it (or on `ready` and `reset`), so no other transport or
  event is involved. With data in hand, a failed read shows nothing unless it's a 404 or 403.
  The box keeps its draft in a map of `ChatDraft`s by thread, held by `ChatWithThread`. Escape
  is read in the capture phase (is a popover open, a confirm or editor focused, a draft in the
  box?) and handled in the bubble phase, which always takes the key (`preventDefault`). On a
  phone the modal dialog ignores a `cancel` while an Escape is being handled (a flag set by a
  capture-phase `keydown` and cleared on the next task; WebKit sends one even after the page
  took the key), so it never closes the thread around a draft; any other close request, such
  as a back gesture, still closes it. `ConfirmButton` takes Escape itself to put its button
  back. Editing, in the chat's messages and the panel alike, is `ChatEditBox` with
  `useEditInPlace` (`chat.tsx`, which puts focus back on Edit): a plain box holding the body
  with its mention links turned back into `@Name` (and written back on save), `PATCH
  /api/community/posts/{id}` with the body, as `EditComposer` sends; Escape is taken there.
  Pin and close are `useModerate` (`POST`/`DELETE …/pin` and `…/close`) on
  `post.can.moderate`, earlier versions are the post page's `History` on
  `can.edit || can.moderate`; `move` refuses a chat message, so there's no **Move**. The panel marks the thread read with `POST …/read` when it opens and whenever
  another member's latest visible reply changes, only while `document.visibilityState` isn't
  `hidden` (a `visibilitychange` checks again), then reads the overview and the feeds again.
  `useNewReplies` keeps the **New** flags: replies `unread` in the first read, or first seen
  while the tab was hidden. A message of another space at a made-up address goes to that
  space. In the block, `/community/<chat space>/<id>` renders `ToChatThread`
  (`thread-link.tsx`), which replaces the address in a layout effect with the chat's
  `?thread=<id>` (and the hash), so notifications, emails and search need no change; the
  post page, given a chat message at another space's address, renders `ToChatThread` in place
  of the post, so it never draws a chat message (and has no chat labels left). The space's
  `SignInCard` keeps the search and hash in its return address. Below `809.98px`
  (`useMediaQuery`) the panel is in a modal `<dialog>`. The post page doesn't listen on a
  chat's topic.
- **An event's live room** (PRD 118 part C, `room.ts` and `room-routes.ts`, migration
  `0131_event_room`, numbered at merge). `community_event_messages` holds the room's messages
  (`kind` `chat` or `question`, `body`, `pinned_at`, `answered_at`, `hidden_at`/`hidden_by`),
  `community_event_votes` one row per question and voter, and `community_event_presence` one
  row per event and member (`first_seen_at`, `last_seen_at`); `community_events` gains
  `room_summarised_at` and `room_version`. A CHECK keeps `kind` to the two, and a partial
  unique index to one pinned message per event. Every route reads the event through the events service's `readable`,
  so the space's rule, publishing and bans apply, and an in-person event has no room (404). It's
  open from `joinOpensAt` until `ends_at` unless cancelled; writing needs a person who isn't
  read-only (403), muted in the space (403) or waiting on a held first post (403, the
  community's `firstPostWaits`), while it's open (409). Bodies lose control characters and bidi
  overrides. `GET
  /api/community/events/{id}/room` reads the pinned message, the latest 200 chat messages,
  questions by votes then age, who's present (seen in the last 75 seconds, the first 50) and how
  many came; `POST …/room/messages` (`{ kind, body }`), `DELETE …/messages/{id}`, `POST
  …/messages/{id}/moderate` (`pin`, `unpin`, `hide`, `restore`, `answer`, `unanswer`; the host,
  the space's moderators and admins; pinning unpins the rest in one transaction, hiding unpins),
  `PUT`/`DELETE …/messages/{id}/vote` and `POST …/room/presence` each answer with the room as
  the writer reads it. Per member: 120 messages, 300 actions and 100 heartbeats in 10 minutes.
  Every change runs in a transaction that first moves `room_version` on, which holds the
  event's row, so a room's changes go one at a time: slow mode (the space's
  `slow_mode_seconds` over the member's room messages) is checked inside it, and two pins at
  once leave one. The read is split: what every member sees alike (messages, vote counts,
  who's here and how many came, names with levels) is kept a second per room, apart for
  moderators, keyed by `room_version` so no instance serves it after a change; each viewer adds
  their own votes and what they can do. `GET` takes the viewer's scope from `hearingScope`
  (kept two seconds); writes build it fresh; a read-only or signed-out viewer's read is never
  kept. After the commit, a change publishes `room.changed` with the event's id on
  `event:<id>`, at most once a second per event (the last of a burst goes at the end of its
  second); `realtime.authorise("event", …)` gives that topic only to who can read the event
  (online), checked again at each heartbeat (with `hearingScope`), and the browser reads the
  room again after a spread 0.4 to 1.2 seconds. A heartbeat records presence only while the
  room is open and publishes nothing (someone coming in reads it fresh, to see themselves).
  While an admin impersonates, the heartbeat only reads the room, and its path is in the audit
  log's `notChanges`. `summariseRooms()` in the mail tick takes online events ended in the last 30 days with no
  `room_summarised_at`, locks each row, and writes `eventRoomSummary` (contracts) into
  `chat_summary` unless an admin wrote one: who came and how many asked and said, the pinned
  message, the top 10 questions and as much of the chat (oldest first) as fits under 19,000
  characters, with "And N more messages." Members' words are escaped so they never format, and
  addresses (`http://`, `https://`, `www.`) go in as code, so none becomes a link nobody chose.
  The summary is taken once: a message hidden afterwards stays in it until an admin edits it.
  The replay fills the summary first when the tick hasn't. `…/attendees` adds who came (`came`, the
  first heartbeat), with `rsvp` null for someone who came without answering. The demo account
  reads the room through `eventRoomView` (`privacy.ts`); the read-only middleware refuses its
  writes.

**Polls (PRD 120).** A post's poll is kept on its row (`community_posts.poll`, jsonb, and
`community_drafts.poll` for agents' drafts) as `Poll`: its id, question, answers with ids, one
or several, closing time, who sees the results and anonymous. `settlePoll` gives the ids on the
server. Votes are rows in `poll_votes` (one per answer chosen, keyed by poll, voter and answer;
the voter is `u:<user id>`), shared with the newsletter's polls; counts are always counted from
them, never stored, and only for answers the poll still has (a vote that read the poll before
an edit can land after it). `modules/polls/service.ts` does the counting, voting and tallies;
`community/service.ts` decides who may do what (`pollReaderOf`): a voter is a signed-in member
not on the read-only demo, and a muted member, a removed post or a held one is refused. The
team (who sees the counts whatever the poll says) is the space's moderators and the read-only
demo; who chose what is for moderators, never the demo, never in an anonymous poll.

- A thread's response carries `poll` (`PollView`: the answers with counts or nulls, voters, the
  reader's own answers, `canVote`, `canClose`, a note and `canSeeVoters`); a feed card carries
  `poll: true`. The server decides `canClose` (the author or a moderator, not the demo) as it
  decides the rest, and doesn't count the votes for a reader who may not see them yet.
- `PUT /api/community/posts/{id}/poll` with `{ choices }` replaces the member's vote (none takes
  it back): 403 with `pollReaderOf`'s reason for someone who can't vote (the demo, muted, a
  removed or held post), 409 once it's closed, 400 for an answer that isn't the poll's or two in
  a one-answer poll. A vote is written in a transaction behind an advisory lock for that voter, so two at
  once never leave two answers.
- `POST .../poll/close` (the author or a moderator) sets `closesAt` to now.
  `GET .../poll/results` (moderators, and the demo with no names) is the tally: votes per
  answer and the people who chose each. Both 404 for a post the member can't read, as every
  community read does.
- Publishing an agent's draft carries its poll. Nothing edits a draft's poll, so one past its
  closing time is a 409 (`takeDraft`) and the draft stays for discarding.
- A member's votes go with their account (`user_id` cascades).

## Where it lives

- `packages/contracts/src/community.ts`: limits, space types and access (`spaceOpens`,
  `spaceLockText`), reserved space addresses, the community's address (`communityPathSchema`,
  `communityAddress`, `communityHref`), mentions, body checks, every request and response
  schema, and the bell's sentences.
- `packages/contracts/src/site-template/pages/community.ts`: the template's `community/home`
  page.
- `packages/contracts/src/site-template/community.ts`: the sample spaces and posts.
- `packages/db/src/schema/community.ts` and migration `0087_community.sql`: settings, groups,
  spaces, posts, versions, reactions, mentions, moderators, reads, visits and notifications.
- `apps/server/src/modules/community/service.ts`: the community service facade and public
  re-exports, composing single-responsibility sub-modules inside `apps/server/src/modules/community/`:
  `shared.ts` (types, constants, errors, SQL predicates and pure helpers), `scope.ts` (settings
  cache, `scopeFor`, `readsSpace`, `pageAt`), `helpers.ts` (post/author/reaction/read/slow-mode/hold
  lookups), `feeds.ts` (`overview`, `feed`, `thread`, `search`, `reactors`, `history`, `mentionable`,
  `read`, `visit`), `posts.ts` (`createPost`, `edit`, `reply`, `react`, `setAnswer`), `chat.ts`
  (chat spaces and live `hearingScope`), `polls.ts` (post poll voting, closing and tallies),
  `preferences.ts` (per-space and email preferences, `turnOff`), `notifications.ts` (mentions,
  announcements, outcomes and the header bell), `join.ts` (join requests and approval gating),
  `moderation.ts` (post moderation, moves, holds, reports, mutes and bans), `queue.ts` (the
  moderation queue and badge counts), `digests.ts` (`week`, `digestFor` and `analytics`), and
  `admin.ts` (Admin → Community spaces, groups, layout, moderators, settings and agent drafts).
- `apps/server/src/modules/community/routes.ts`: `/api/community/...` for members and
  `/api/admin/community/...` for admins, the rate limits and the audited refusals.
- `apps/server/src/modules/community/link-preview.ts`: link previews.
- `apps/server/src/modules/community/mail.ts`: instant emails, digests, report alerts and the
  one-click tokens (signed by `signature.ts`); `analytics.ts`: Analytics → Community; ticked from `src/index.ts`.
- `apps/server/src/modules/agent-tools/community-tools.ts`: the agent tools.
- Events (part B): `packages/contracts/src/community-events.ts` (limits, statuses, the input
  schemas, calendar files and links, the replay's words); `packages/db/drizzle/0115_community-events.sql`;
  `apps/server/src/modules/community/events.ts` (the service) and `event-routes.ts`; in the web
  app `events.tsx` (the calendar and an event's page), `event-time.ts` (local days and months),
  `admin/events.tsx` (Admin → Community → Events), and the calendar card in `settings.tsx`.
- Series and sample events (part E): `packages/db/drizzle/0123_community-event-series.sql`; the
  series' rules, labels and input in `community-events.ts`; the sample events in
  `site-template/community.ts`; `apps/server/src/modules/community/event-samples.ts`, which
  `site-patch.ts`, `scripts/site-reset.ts` and `scripts/demos-stage.ts` call. The public page is
  `/features/events` (`feature-catalogue.ts`, `feature-index.ts`) with the docs page
  `docs/public/63-events.md`.
- `packages/db/drizzle/0105_community-run.sql`: part A2's tables and columns.
- `apps/server/src/modules/community/samples.ts`: adding the sample spaces and posts, and the
  site patch's line about them; `site-patch.ts`, `scripts/site-reset.ts` and
  `scripts/demos-stage.ts` call it.
- `apps/server/scripts/demos-stage-community.ts`: the community clip's activity, on demo
  staging only: a question by the sample people with replies, reactions, a mention and its
  answer marked; a reply Jordan reported; and a first post held for approval, so the clip's
  thread and queue aren't empty. The `community` recipe in `apps/web/tests/demos/recipes/teach.ts`
  opens that question by name.
- `apps/server/src/modules/pages/routes.ts`: the community hook in the pages API;
  `pages/service.ts`: `checkCommunityBase`, no page at or under the base.
- `apps/server/src/modules/audit/actions.ts`: the `community.*` audit rules.
- `apps/web/src/features/community/`: the Community block (`block.tsx`), feeds (`feed.tsx`),
  the thread (`thread.tsx`), the composer (`composer.tsx`), bodies, avatars and reactions
  (`body.tsx`), the bell (`bell.tsx`, in `site/blocks/nav.tsx`), queries, and `admin/` for Admin
  → Community and the address card in Site settings. Part A2: Notifications (`settings.tsx`),
  Report, Mute, approvals and the queue (`moderation.tsx`), the email link's page
  (`email-link.tsx`), and `admin/moderation.tsx` for the Moderation, Drafts and Banned cards.
- `apps/web/src/features/admin/community-report.tsx`: Analytics → Community.
- `apps/web/src/features/members/email.tsx`: the digest card on members' home, shown when `GET /api/community/preferences` lists a space they can read.
- `apps/web/src/features/members/blocks.tsx`: the Community link in members' home's welcome.
- `apps/server/src/modules/members/profiles.ts`: `cards`, the profiles laid over authors
  (`createCommunity(db, { profiles })`); `AuthorName` in `body.tsx` links to the page.
- Levels (part C): `packages/contracts/src/community-levels.ts` (points, levels, the directory's
  query, the leaderboard, admin's schemas); `communityLevelCount` and `unlockLevelSchema` in
  `paywalls.ts`; `packages/db/drizzle/0116_community-levels.sql` and
  `0161_community-point-totals.sql`; `apps/server/src/modules/community/points.ts` (counting,
  the stored counts and their marks), `belong.ts` (the directory, the
  levels page and admin) and `belong-routes.ts`; in the web app `belong.tsx` (Members and the
  Leaderboard), `LevelBadge` in `body.tsx`, `admin/levels.tsx` (Levels and Members' points) and
  the rings in `moderation.tsx`.
- The installed app (part D): `apps/server/src/modules/seo/manifest.ts` (the manifest) and its
  route in `seo/routes.ts`; `apps/web/public/sw.js`, `public/offline.html` and
  `public/icons/`; `apps/web/src/features/install/` (`device.ts` for the worker, the lesson,
  the device checks and push in the browser; `host.tsx`, `tab-bar.tsx`, `install-prompt.tsx`
  and `install.css`); `community/on-device.tsx` (Recent and On this device on the
  Notifications page). Push: `communityPush*` in `community.ts`,
  `packages/db/drizzle/0119_community-push.sql`, `apps/server/src/modules/community/push.ts`
  and `push-routes.ts`, the VAPID settings in `config/env.ts`.
- Joining and profile fields (PRD 124, part A): `packages/contracts/src/community-join.ts`
  (questions, settings, answers, the lock's words, the queue's request), the profile fields in
  `member-profiles.ts` and the directory's `field` filter in `community-levels.ts`;
  `packages/db/drizzle/0125_join-questions-and-profile-fields.sql`; in `shared.ts` and `join.ts`
  (re-exported from `service.ts`) `joinStateOf`, `lockOf`, `askToJoin`, `decideJoin`, `letInExisting` and `letInWaiting`;
  `apps/server/src/modules/members/profile-fields.ts` and its routes in `profile-routes.ts`; in
  the web app `join.tsx` (the questions and the request's state), the queue's **Asking to join**
  in `moderation.tsx`, `admin/join.tsx` (Joining and the questions editor), `admin/move.tsx` (the
  arrows), `admin/profile-fields.tsx`, and the fields in `belong.tsx`.
- Polls (PRD 120): `packages/contracts/src/polls.ts` (the poll, its input and limits,
  `settlePoll`, `pollEditLosses`, the view and tally, `pollClosingText`);
  `packages/db/src/schema/polls.ts` and `packages/db/drizzle/0130_polls.sql`;
  `apps/server/src/modules/polls/service.ts`; `community/polls.ts` (wired through `community/service.ts`) and
  `routes.ts`; `community_poll_results` in `agent-tools/community-tools.ts`. In the web app
  `features/polls/` (`poll-card.tsx`, the card every poll shows in; `draft.ts`, the editors'
  answer list and closing-time helpers; `polls.css`) and `community/poll.tsx` (the composer's
  fields and the thread's poll). The sample polls (part B): `site-template/polls.ts` and
  `apps/server/src/modules/polls/samples.ts`, which `site-patch.ts` and `scripts/site-reset.ts`
  call; `/features/community` and `/features/newsletter` name polls (`feature-catalogue.ts`).

- Direct messages (PRD 118 part A): `packages/contracts/src/messages.ts` (limits, who can
  message me, every request and response) and `realtime.ts` (the stream's topics and events);
  `packages/db/src/schema/messages.ts` and `packages/db/drizzle/0127_messages.sql`;
  `apps/server/src/modules/realtime/` (`hub.ts`: publish, LISTEN, replay and masks;
  `routes.ts`: the stream); `apps/server/src/modules/messages/` (`service.ts`, `routes.ts`,
  `counts.ts`); `messageEmails` in `community/mail.ts` and `messages()` in `community/push.ts`;
  `agent-tools/message-tools.ts`. In the web app `lib/realtime.ts`; in `features/community/`
  `messages.tsx` (the inbox and a conversation), `message-queries.ts`, `message-button.tsx`,
  `live.tsx`, the Messages section and link in `settings.tsx`, the bell's Messages row,
  `MessageReportCard` in `moderation.tsx`; the Message button in `belong.tsx` and
  `members/member-profile.tsx`; `deploy/Caddyfile` leaves the stream uncompressed.
- Chat spaces (PRD 118 part B): `communityChatSchema`, `communityChatMessageSchema` and
  `communityLimits.chatMessage`/`chatPage` in `packages/contracts/src/community.ts`,
  `chat.changed` in `realtime.ts`; `community_chat_reads` in `packages/db/src/schema/community.ts`
  and `packages/db/drizzle/0129_chat_spaces.sql`; in `community/shared.ts` and `community/chat.ts`
  (wired through `community/service.ts`) `isChat`, `chatChanged`, `hearsChat`, `chatMessagesOf`,
  `chat` and `readChat`, the routes in `routes.ts`; in the web app `features/community/chat.tsx` (the chat, its composer and
  `useLiveChat` and `ChatEditBox`), `features/community/chat-thread.tsx` (the thread beside
  the chat), `features/community/thread-link.tsx` (the thread's address, the chat's links to
  it and `ToChatThread`), `chatOptions` and `markChatRead` in `queries.ts`, the `cm-room` and `cm-tp`
  styles in `community.css`. The sample chat: `site-template/chat.ts` and
  `apps/server/src/modules/community/chat-sample.ts`.
- An event's live room (PRD 118 part C): `packages/contracts/src/community-room.ts` (limits,
  timings, the room's schemas and `eventRoomSummary`), `room.changed` in `realtime.ts`; the three
  tables in `packages/db/src/schema/community.ts` and `packages/db/drizzle/0131_event_room.sql`;
  `community/room.ts` (`createEventRoom`, `roomSummaryOf`), `room-routes.ts`, `summariseRooms`
  and `attendees` in `events.ts`, `eventRoomView` in `privacy.ts`; in the web app
  `features/community/room.tsx` (`LiveRoom`, `roomShows`), `roomOptions` and `room` in
  `queries.ts`, `EventStage` in `events.tsx`, the `cm-live` styles in `community.css`.

## Change it

### Add a space type

1. Add it to `spaceTypes` and `spaceTypeLabels` in `community.ts`.
2. Decide who posts in `service.ts` (look for `announcements`), whether its posts need a title
   (`needsTitle`), whether they belong in the feed and digest (`postSpaceIds`), and what the
   composer asks for (`titleNeeded` in `composer.tsx`). A kind that isn't posts, as chat isn't,
   gets its own view in `SpaceView` (`block.tsx`).
3. Add it to Admin → Community's type picker in `admin/page.tsx`, and a case to the integration
   test.

### Add a way to open a space

1. Add the rule to `spaceAccessSchema`, and a case to `spaceOpens`, `spaceLockText` and
   `spaceAccessSentence`.
2. Give the scope what it needs in `scopeFor` in `service.ts` (part C's level comes through the
   viewer, `createViewers`' `level` reader).
3. Add it to Admin → Community, and test that a member below it sees the lock and none of the
   posts.

### Add a way to earn points

1. Add the kind to `communityPointKinds`, `communityPointLabels`, the levels' `points` and the
   defaults in `community-levels.ts`, and `pointBreakdownSchema`.
2. Add a CTE to `otherKindsSql` in `points.ts` (counted from rows that already exist, with the
   window's `since`, on every read), join it into `countedOf`, and add it to `breakdownOf`,
   `standingsOf` and `pointsSql`. If counting it on every read is too slow, store it beside
   reactions and answers instead: a column on `community_point_totals`, a CTE in
   `postKindsSql`, and `markStale` after every write that changes it.
3. Add its field to Admin → Community → Levels (`admin/levels.tsx` reads the kinds), and a case
   to `tests/integration/community-levels.test.ts`.

### Add a notification kind

1. Add it to `communityNotificationKinds` and `communityNotificationSentence`.
2. Write it with `notify` in `service.ts` only for people `readsSpace` lets in.
3. Add a case to the bell's test in the integration test.

## Rules

- Every read checks the space on the server. Never return a post, reply, count, name or
  notification from a space the member can't read, and answer 404 for one, not 403.
- Judge a reply by its thread's space, never its own `space_id`.
- The page response carries no posts. Members' data is read in the browser with their session.
- Moderation is checked against the post's space on the server, and every refusal by someone
  who moderates anywhere is audited, 404s included.
- A body is checked before it's parsed, and a check never throws: keep new body rules out of
  the parser's recursion, or catch it.
- Lock the row (`FOR UPDATE`) before writing what depends on it: the thread for a reply, the
  post for a move or an edit.
- Never invent activity: counts are counted, empty states say so, and the editor shows no sample
  posts. The sample spaces' posts are the first admin's, with nothing around them.
- Don't hand-edit the migration journal. Generate migrations with `pnpm db:generate`.
- Send community mail only from `mail.ts`, through the newsletter's sending and its
  suppressions, and claim each email in `community_emails` before it goes.
- Never tell a member who reported a post or which moderator acted.
- A held post is no one's but its author's and the moderators' until it's approved: keep
  `held_at` out of every other read, count and notification (`visibleSql`).
- Agents draft; they never post as anyone.
- Points come from what happened; a correction is the only points written by hand, with a
  reason. The stored counts are a cache of a count: mark the people a write touches
  (`markStale`) after it, never before, and never write a count any other way.
- Push says only what the bell says: build a push from `community.notifications(scope)`, never
  from rows read around it, and claim rows (`pushed_at`) before sending.
- Without VAPID keys push is off and says so; it never throws, as email works without its keys.
- Never ask for notification permission on load: only after the member taps the button.
- A request to join is decided by an admin (the community's) or that space's moderators,
  checked on the server; every refusal by someone who moderates anywhere is audited.
- Never let a broken or unreadable join setting open the door: it asks, with no questions.
- A private profile field shows to admins and the member only: keep it out of the page, the
  directory's cards, its filters and its search.
- The service worker keeps only what the server let be stored. A personal render must keep
  `Cache-Control: private, no-store`, and the worker must keep refusing those. The one
  exception is a course saved for offline (PRD 137): the page stores it, after the server's
  plan said those lessons are open to the member, and the worker only reads it, network first.
  Never let the worker write to `offline-courses` or answer a saved copy while the network
  answers.
- Nobody on the team reads members' messages. Only a reported message's excerpt reaches the
  moderation queue, and only admins and moderators of every space see it.
- Never tell a blocked member they're blocked: keep `withheld` messages out of every read,
  count, push, email and event for the person who blocked them.
- Publish real-time events with `publish` in `realtime/hub.ts`, inside the transaction that
  writes what they say, and check who may hear a new topic in `allowed` and at each heartbeat.
- The read-only account never sees message text: not in the inbox, a conversation, the
  stream or an agent tool.
- A `chat.changed` event carries ids only. Never put a message's words on a `space:` topic:
  everyone listening reads them again through the API, which leaves out what they can't see.
- A poll's counts are counted from `poll_votes`, never stored, and shown only as `pollReaderOf`
  allows. Who chose what is never sent for an anonymous poll or to the demo account.

## Check it

- `pnpm --filter @repo/server exec tsx --test tests/unit/community.test.ts`: addresses, who a
  space opens for, mentions, bodies (nesting and formatting marks, thousands deep refused
  without throwing), the bell's sentences, link previews, the sample spaces' copy and the site
  patch's line about them.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community.test.ts`: Admin → Community, pages refused under a moved base,
  who reads what, a locked space's posts kept out of every route (a moderator's probe a 404,
  audited), deep bodies a 400, mentions with their budget and once-a-minute rule, reactions,
  edits at once each keeping a version, moderators (a moderator of one space refused in
  another, and audited), a reply sent mid-move, a reply judged by its thread's space, soft
  delete and restore (gone for moderators too after 30 days), the members lookup limit, and the
  demo account.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-run.test.ts` (part A2): settings and levels, instant emails once
  each, nothing claimed while sending is blocked, the digest (skipped after a visit, for another
  choice or with nothing to show), the one-click link (the demo account too), reports (never who
  reported, outcomes in the bell, admins at once with no space moderator), a moderator refused
  in another space, escalation and the admins' email, mutes, slow mode, holds, bans, drafts,
  analytics and the agent tools.
- `pnpm --filter @repo/server exec tsx --test tests/unit/community-join.test.ts` (PRD 124):
  what join settings and profile fields can be saved, answers checked, where someone stands
  (waiting, declined for a week, then asked again), the lock's precedence, the bell's lines,
  the directory's filters and the audit rules.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-join.test.ts` (PRD 124): those who took part let in when it's
  turned on, a new member locked out and asked, answers refused, a repeat a 409, the queue for
  an admin and a space's moderator, a moderator refused the community's (audited), someone who
  moderates nowhere told it isn't there, the demo with no queue, approve once (audited), the
  bell, the email and the push once each, a decline held for a week, a space's own questions
  decided by its moderator, turning it off letting everyone waiting in; profile fields made,
  refused for members and the demo, checked, shown without the private one, masked for the demo,
  all of them in Admin, the directory's filters and search, an answer taken off a list cleared,
  a new kind clearing all, a private field shown clearing all (a shown one hidden keeping them),
  the order and deleting; a space's approval letting in its followers, reactors and a visitor who
  reads its feed, but not a visitor the community hasn't let in.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test
  tests/integration/community-samples.test.ts`: the sample spaces, on a database of their own:
  kept out by spaces already there or added or deleted before, the spaces without posts when
  there's no admin, the site patch's dry run and line, the add by the first admin, a member's
  view, a second run adding nothing, and the owner's spaces left alone.
  `tests/integration/community-chat-sample.test.ts`: the sample chat, on a database of its own:
  kept out by no sample spaces, no admin, a chat space, the slug taken or a space deleted before
  (an owner's added space doesn't); the site patch's dry run and line, the add (after the
  sample spaces, pinned, its thread), a member's chat and thread, the demo's view (words kept,
  author masked), a second run, and the owner's edit hidden from the demo (chat, thread, search
  and history). `tests/integration/demo-sample-community.test.ts`: the demo seed's replies: none
  without the sample posts, a closed post left out, threads spread whole under a post an hour,
  a day or two days old, the dry run's lines, the add leaving threads where they were with
  nobody notified, a member's view and search with `sample_` authors, a real reply quoting and
  mentioning them telling only the post's author and counting alone in the digest, the demo's
  view in full with the seed's quotes, a second run, and `--remove`. In the web app,
  `tests/community-sample-badge.test.tsx` checks the Sample data badge.
- `pnpm --filter @repo/web exec playwright test community`: a member posts, another replies and
  mentions them and the bell shows it; a moderator hides a post; a body that can't be drawn and
  a made-up mention; a locked space; desktop and mobile, with no sideways scrolling at 390px.
  `members-home` checks the Community link at a moved address.
- `pnpm --filter @repo/server exec tsx --test tests/unit/community-events.test.ts` (part B):
  event addresses, status and when the link shows, calendar files (escaping, folding, no meeting
  link), Google and Outlook links, the input rules, recordings and the bell's event sentences;
  part E's series dates (weekly across the clocks changing, fortnightly, the second and the last
  weekday of the month), their labels and last days, and the series' input and change rules.
  `pnpm --filter @repo/web exec vitest run tests/community-events.test.ts`: months, weeks and
  the days an event touches.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-events.test.ts` (part B): a locked space's events kept out, drafts
  hidden, answers and the waitlist (two at once for the last place), the meeting's link only for
  who's going and only from 15 minutes before, cancelling and moving with their notices,
  reminders once each, the emails, calendar files and the feed (a reset address refused), the
  replay lesson, the demo account and the agent tool. `tests/integration/demo-privacy.test.ts`
  also sweeps an event a real member hosts and answers: its page, Admin's list, Who answered and
  its calendar file, as the demo login.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-event-series.test.ts` (part E): a series' eight dates at one
  wall-clock time, an answer for one date or every date (the waitlist on a full date), more
  dates made with the answers carried and never twice, this date or the ones after it changed,
  a new time and a last date, cancelling and deleting the rest, and the feed's dates.
  `tests/integration/community-event-samples.test.ts`: the sample events, on a database of
  their own: kept out by events already there or added or deleted before, by no admin or no
  sample spaces, the site patch's dry run and line, the add (eight dates, the past event's
  notes and replay), a member's view, the demo's (words kept, host masked) and a second run.
- `pnpm --filter @repo/web exec playwright test community-events`: finding an event on the
  month grid and the agenda, answering going, the link at the doors' time, the waitlist,
  Notifications' event emails and calendar address, and Admin → Community → Events; part E's
  answer for every date, a past event's notes, a new weekly series, a change to the following
  dates sending only what changed, and cancelling the rest of a series.
- `pnpm --filter @repo/server exec tsx --test tests/unit/community-levels.test.ts` (part C):
  levels from points, progress, the owner's levels and corrections, the directory's query, a
  space and a course that open at a level, and the levels' agent tools (who may call them,
  partial changes checked like Admin's form, a member by id or email, audits).
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-levels.test.ts` (part C): reactions capped per giver a day and
  never your own, answers (a self-answer earns nothing), a finished course, ended events only,
  corrections (audited), a level opening a space and a course, new values applying to what was
  earned, the leaderboard's windows and switch, the directory's listing and filters (a level-two
  post kept off a lower member's view), reaction rings and their dismissal, admin-only routes,
  the demo account, and a ban taking someone off both. The stored counts match a count from
  scratch after reactions, one taken back, an answer marked and unmarked, a thread hidden, a
  post deleted and restored, a correction, a cap changed, an event ending, an account deleted
  and the migration's backfill. The agent tools: refused to members, signed out and (writing)
  the demo, off until turned on, and setting levels and correcting points audited.
  `demo-privacy.test.ts` sweeps a real member with points, a correction naming them and a ring.
- `pnpm --filter @repo/web exec playwright test community-levels`: the directory's filters in the
  address, the leaderboard by period with what each level opens, and Admin → Community → Levels
  with a correction.
- `pnpm --filter @repo/server exec tsx --test tests/unit/community-install.test.ts` (part D):
  which push services are taken, a subscription's keys, push off without all three settings,
  what a push says (one or a count), and the manifest's name, colours and icons.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-push.test.ts` (part D): without keys, off, refused with the
  sentence and the tick idle; with keys, who may subscribe (not signed out, not the demo
  account), endpoints refused (http, a port, credentials, localhost, a lookalike host), an
  endpoint moving to its last subscriber, someone else's endpoint left alone, 10 browsers each,
  and the tick: one push or a count, once, nothing older than an hour, nothing from a closed
  space, nothing to the demo account, and a gone endpoint removed. No push service is called.
- `pnpm --filter @repo/server exec tsx --test tests/unit/polls.test.ts` (PRD 120): the poll's
  rules, ids kept by an edit and what an edit costs, closing, and the newsletter email's vote
  links. `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-polls.test.ts`: a poll refused (one answer, two the same, a past
  closing time), counts hidden until a vote, changing and taking back, refusals (signed out, the
  demo, two answers, an unknown one), moderators' who voted, the demo's counts with no names,
  closing by its author only, an anonymous poll, a moderators-only one, the agent tools (a
  draft with a poll, published, and its results), a vote for a removed answer counting for no
  one, and a draft past its closing time refused. `playwright test community` writes a poll,
  votes and changes it, shows a moderator the counts and who voted, and closes it.
  `tests/integration/poll-samples.test.ts` (part B): the sample polls, on a database of their
  own: kept out by no Announcements space, no admin or polls already there, and off a first
  issue that's missing, unpublished, has a poll or was edited; the site patch's dry run and
  lines, the add, a member's votes in both, the demo's view (words kept, author masked) and a
  second run.
- `pnpm --filter @repo/web exec playwright test install`: the tab bar opened from the home screen
  (each tab, the unread count, where it leads), the install prompt waiting for the third visit
  (Chrome's Install, Safari's steps, Not now), and the offline page with the last lesson
  (Chromium). `community` checks push saying it isn't set up; `courses` checks a lesson kept
  for the offline page and a locked one not.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/messages.test.ts` (PRD 118 part A): starting and sending, who can message
  me (each choice, an existing conversation kept), blocks (withheld, nothing for the blocker,
  nothing said to the blocked), a member muted everywhere, a banned member, unread counts and
  reading, removing, reports (the excerpt, `already`, staff only, dismiss and remove), push
  and the batched email once each, the email preference kept when another is saved, the
  stream (401, the person's own topic, a topic they can't read left out, catching up with
  `Last-Event-ID`, `reset`, the demo's masked events) and the agent tools.
  `demo-privacy.test.ts` checks the demo login sees no message text; `member-profiles.test.ts`
  that a profile gives its account's id only to a signed-in member who can write.
  `message-picker.test.ts` checks the new-message picker: the query's length, a name found
  without a profile once they've posted and by its display name, never by an email, wildcards
  taken literally, and left out (and refused on start where it applies): someone who never
  opened the community, someone who only opened it (offered once they post, and not once the
  post is deleted), a hidden profile with posts, **Nobody**, **People I've messaged** until
  they've written, someone the searcher blocked, a banned member (an admin with an old ban row
  still offered), the demo account and a member waiting on the join questions; someone who
  blocked the searcher still offered; the demo, a muted member and one on **Nobody** told why;
  8 at most; picking twice opening the same conversation; and 24 applicants whose names come
  first not hiding the one member let in after them.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-chat.test.ts` (PRD 118 part B): a chat space, a title, a link or
  a long message refused, the stream's `space:` topic for a chat only and `chat.changed` with
  ids only, a mention notifying and following not announcing, unread and reading, the feed and
  directory leaving chat out, a thread reply notifying, a reaction, moving and drafts refused,
  the kind kept once there are posts, pinned and hidden, slow mode (not for moderators), a held
  first message approved, the demo's hidden text and refused read, and paging back.
- `TEST_DATABASE_URL=... pnpm --filter @repo/server exec tsx --test --test-concurrency=1
  tests/integration/community-room.test.ts` (PRD 118 part C): who reads a room and when it's
  open, the `event:` topic only for who can see the event and dropped after a ban, chat and
  questions, lengths, votes (not your own, once), pinning one at a time, answering only
  questions, hiding and restoring, deleting, a mute, a ban, slow mode (not for moderators), the
  demo's masked room, presence and who came, and the summary once after it ends, kept from an
  admin's own and carried by a replay. `tests/unit/community-room.test.ts`: the summary's
  shape, escaping and cut.
- `pnpm --filter @repo/web exec playwright test event-room`: a member plays the stream, is
  counted in the room, chats, sees another's message arrive, upvotes and asks; the host pins,
  hides and marks answered; no room until 15 minutes before.
- `pnpm --filter @repo/web exec playwright test chat-spaces`: a member reads a chat, mentions
  someone, sees a reply arrive live, reacts, and replies in the thread where the next reply
  arrives live; the thread opens beside the chat (the whole screen on a phone), takes a reply
  with Enter, hears another's live, closes with Escape (focus back on the message's link),
  Back and its button, and opens again from its address and from the message's own; Escape in
  its mention picker or a draft leaving it open (on a phone too, where it's a modal dialog);
  someone signed out following a link to a reply and signing in back to it; a held first
  message, slow mode, and a moderator approving, pinning and hiding; the demo account paging
  back and told it can't write.
- `pnpm --filter @repo/web exec vitest run tests/chat-thread.test.tsx`: the `thread`
  parameter, when closing steps back, and the panel opening beside the chat, replying, a live
  reply, Escape keeping a draft, the close button after a link, Back, a missing message, a
  phone's Back button, a failed refetch keeping the thread and draft (a 404 not), the draft
  across the phone's width and a close, the links' `aria-expanded`, Escape taking a delete's
  question back, a thread opened straight after Escape, editing a message in the chat and a
  reply in the panel in the plain box (Escape and Enter, focus back on **Edit**), a
  moderator's **Pin** and **Close**, a member's closed note, and marking read (and **New**) as replies arrive in view and once a
  hidden tab is shown.
- `pnpm --filter @repo/web exec vitest run tests/realtime.test.tsx`: one stream per tab,
  topics reopening it from the last event, the backoff, a hidden tab closing and reopening,
  and new or removed messages in the cache.
- `pnpm --filter @repo/web exec playwright test messages`: a member messages another from the
  directory, the reply arrives live and is read, the inbox, the bell and its Messages row; a
  report, a block, who can message me, unblocking, the email preference, and a moderator of
  every space muting everywhere and removing the reported message; and starting one from the
  inbox's **New message** (the hint under 2 letters, picking a name, the conversation opening,
  Cancel and Escape putting focus back on the button, Back not reopening it, and the
  directory's empty state linking to the picker). `install` checks the tab
  bar's badge counts messages too.
- By hand: in Admin → Community make a space for everyone signed in and name a member as its
  moderator, then open `/community` as that member in another browser. For push, set the VAPID
  keys (see the deployment page), add the site to a phone's home screen, turn notifications on
  and reply to that member from another account. For messages, open `/community/members` as
  two members in two browsers and message one from the other, or choose **New message** in
  the inbox and type the other's name. For a chat space, make one in
  Admin → Community (kind **Chat**) and open it as two members side by side. For the live
  room, add an online event starting in the next few minutes with a YouTube stream link and
  open its page as a member and as its host.
