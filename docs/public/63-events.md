---
title: Events
summary: Run calls, workshops and meetups for your members in your community, once or every week, every two weeks or every month, with Going, Maybe and Can't go, a waitlist, reminders in the bell and by email, calendar files and a feed, a live room with the stream, a chat and a Q&A, notes and the chat's summary after it ends, and the recording made a course lesson.
section: Growth
covers-features: events
sources: apps/server/src/modules/community/event*.ts, apps/server/src/modules/community/room*.ts, packages/contracts/src/community-events.ts, packages/contracts/src/community-room.ts, apps/web/src/features/community/events.tsx, apps/web/src/features/community/room.tsx, apps/web/src/features/community/admin/events.tsx
---

Events are the calls, workshops and meetups you run for your members, inside your [community](/docs/the-community) on your own site. Each one sits in a space and opens to whoever reads that space, so the plans that decide who reads also decide who comes. Members answer, get reminded and put it in their calendar, and once it's over the recording can become a course lesson.

::video{demo="events" title="Events"}

## What members see

Members open `/community/events`, the **Events** link under All posts. It follows the community's address, which you set in **Admin → Site settings → Community**. They see:

- **the calendar**: a month grid on a computer and an agenda grouped by day on a phone, with past events below. Every time is in the member's own time zone, and an event that runs past midnight shows on each day it touches;
- **On now**: an event that's on, or starts within 15 minutes, comes first, above the calendar and above the community's feed, marked **On now** or **Starting soon**;
- **an event's page**: its cover, title, when and where, the host, the space and the description. When the event's own time reads differently, it shows beside theirs;
- **an answer**: **Going**, **Maybe** or **Can't go**, with how many are going, maybe and waiting, and the places left when there's a limit. While the event is on, the page stops asking and shows who's going;
- **Add to calendar**, until it starts: a calendar file (.ics), and links for Google Calendar and Outlook;
- **What was covered**, once it's over: your notes and, under **From the chat**, a summary of the chat, when you've written them;
- **Watch the replay**, once you've made the recording a lesson.

Nobody signed out sees an event, and a space a member can't read keeps its events from them too. A cancelled event stays on the calendar, marked.

## Places and the waitlist

Give an event a limit on places and, once it's full, **Going** becomes **Join the waitlist**. Members on the waitlist see their place in line. When someone going changes their answer, or you add places, the first in line gets the place and is told in the bell and by email. Two members can't both take the last place.

## Online or in person

- **A meeting**: add your video call's link. **Join the meeting** shows on the event's page to the members going, the host and the space's moderators, from 15 minutes before the start until the end. Until then, the page says when it will appear. A member who turns up once it's on presses **Join in**, which answers Going, and gets the link.
- **A stream**: **Watch the stream** shows to everyone who can see the event, and while the event is on, the stream plays in its [live room](#the-live-room).
- **In person**: an address.

A meeting's or a stream's link is never in an email, a calendar file or a calendar feed, so it doesn't get passed around. An online event with neither yet says so on its page, so nobody waits for a link that isn't there.

## The live room

An online event's page becomes its live room from 15 minutes before the start until the end. We don't host the video: the room plays your stream and gives your members somewhere to talk beside it.

- **The stream.** A YouTube or Vimeo link plays right on the page when a member presses **Play the stream**. Nothing loads from YouTube or Vimeo before that, not even YouTube's preview picture until the visitor accepts other sites' content. Any other link, such as a Zoom webinar's, opens in a new tab with **Open the stream**.
- **Who's in the room.** Members' photos and how many are here now, from everyone with the page open.
- **Chat.** Messages arrive as they're sent, newest at the bottom. Press Enter to send; what you type while one is sending stays in the box.
- **Q&A.** Members ask questions and upvote the ones they want answered, so the most wanted rise to the top. They can't upvote their own.
- **On a phone** the stream stays at the top of the screen while members scroll the chat under it.
- **The host's tools.** The host, the space's moderators and admins pin one message above the chat, mark questions **Answered**, hide or restore a message, and delete any. Members can delete their own. The pinned message shows once, at the top, with **Unpin** beside it, and goes back into the chat when it's unpinned. If you're an admin hosting, the **Edit page** bar at the bottom of the screen slides out of the way while you type in the room.

The space's rules come with it: a muted or banned member can't write, and slow mode counts the room's messages too. With **Hold new members' first post** on, a new member joins the chat once one of their posts has been approved. When the event ends the room closes, and the pinned message, the top questions and the chat become its summary under **From the chat**, unless you wrote one yourself. Make the recording a lesson and the summary goes with it.

The read-only demo account sees how busy the room is, never what anyone wrote.

## Series

An event can repeat **every week**, **every two weeks** or **every month**. Monthly means the same weekday of the month, such as the second Thursday or the last Friday. A series can stop on a **last date**, or carry on with no end: the next eight dates are always on the calendar, and more are added as the weeks go by.

Each date is on the calendar in its own right, with its own answers, reminders and calendar file, and its page says how the series repeats.

- **Answer for** lets members pick **This date** or **Every date**. Every date answers each date still to come, and each date added later. If one date is full, Going joins that date's waitlist. Members can still change their answer for one date.
- When you edit, cancel or delete a date, you choose **This date**, or **This date and the ones after it**. A change to the ones after it only changes what you changed, so a new meeting link doesn't undo a different title you gave one date. A new time moves every following date to the new day and time.
- A new **last date** ends the series there. A date after it that people answered is cancelled, so they're told; the rest go.
- To change how often it repeats, end the series and start a new one.

## Reminders and calendars

Members going or maybe get a reminder a day before and an hour before, in the bell and by email. Everyone who answered, the waitlist too, hears when you cancel an event or change its time, and a new time gets its reminders again. Members can turn these emails off with **Events you answered** under **Notifications**.

**Your calendar.** Under **Notifications**, each member has a private address a calendar app subscribes to. It holds the events they answered going or maybe, or joined the waitlist for: those coming up and those from the last 60 days. **Make a new address** stops the old one working.

Event emails go out through your newsletter's sending, like the rest of the community's. Until sending is set up in **Admin → Newsletter → Sending**, members get the bell and no email.

## Set up an event

1. Go to **Admin → Community → Events** and choose **New event**.
2. Give it a title and the space it's in. Whoever reads the space sees the event: put it in a space for everyone signed in, or in one for the plans you choose.
3. Set when it starts and ends, and in which time zone (your site's, unless you pick another). To repeat it, choose **Every week**, **Every two weeks** or **Every month** under **Repeats**, and a **Last date** if it ends.
4. Choose where: online, with a meeting's link or a stream's link, or in person, with an address.
5. Add a host, a limit on places, a description and a cover if you like.
6. Leave **Published** on to show it now, or turn it off to keep it as a draft that only admins see.

## Run it

The list in **Admin → Community → Events** shows each event's status, space, time and answers. For each one:

- **Edit** changes it. Moving the start keeps its length, and everyone who answered hears about the new time.
- **Who answered** lists who's going, then the waitlist, then who said maybe, with **Copy who's going**. For an online event it also shows who came to the live room.
- **Cancel event** keeps it on the calendar, marked cancelled, and tells everyone who answered.
- **Delete** takes it away. An event still to come that people answered has to be cancelled first, so they're told.

Cancel and Delete each ask first, and every change is in the audit log. For a date in a series, Edit, Cancel and Delete ask whether it's for this date or for this date and the ones after it.

## Sample events

A new site comes with two sample events, so its calendar isn't empty: **Office hours** every Thursday at 17:00 in your site's time zone, in the Questions space, and a **Live lesson** from last week in Announcements, with its notes, a summary of the chat and the sample course's first lesson as its replay. Both are online and hosted by your first admin, and neither has a meeting link: add yours in **Admin → Community → Events**, or change them or delete them. They're only added to a calendar with no events, once.

## Replays

After an event ends, edit it to add the recording (a video from your [media library](/docs/the-media-library) or a link), notes and a summary of the chat. An online event's summary is already written from its live room, and you can change it. Then **Replay as a lesson** adds a published lesson at the end of the course module you choose, with the video, the notes and the chat's summary, and the event's page links to it with **Watch the replay**. See [Courses](/docs/courses).

## Agents

Your connected agent can draft an event in a space with `create_community_event`. It waits unpublished under **Events** until an admin publishes it. Turn the tool on in **Admin → Agents** first, and see [Agents and the API](/docs/agents-and-the-api).
