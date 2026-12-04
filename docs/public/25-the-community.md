---
title: The community
summary: Give your members a community at /community on your own site, with spaces by plan, threads, mentions and reactions, a bell and emails for what's new, a daily or weekly digest, events with RSVPs, reminders and replays, an app members add to their phone's home screen, and reports, slow mode, holds, mutes and bans to keep it calm.
section: Growth
covers-features: community
covers-screens: /admin/community
covers-settings: community, community-email
covers-tools: draft_community_post, create_community_event, community_digest, community_moderation_queue, community_moderate
covers-api: Community
sources: apps/server/src/modules/community/**, packages/contracts/src/community.ts, packages/contracts/src/community-events.ts, apps/web/src/features/community/**
---

The community is where your members talk to each other and to you, on your own domain, with the accounts, plans and courses they already have. Nobody signs up anywhere else, and nothing about your members leaves your site.

::video{demo="community" title="Community"}

## What members see

Members open `/community` (you can change the address in **Admin → Site settings → Community**). They see:

- **the feed**: recent posts from every space they can read, with what's new since their last visit;
- **the spaces** beside it. A space they can't read still shows, locked, with what opens it ("For Pro members…");
- **threads**: a post with replies one level deep, quotes, reactions and @mentions. A post marked as a question can have one reply marked as its answer;
- **search** over the posts and replies they can read;
- **the bell** in the site's header: replies to them, mentions, reactions to their posts and, when they report a post, what a moderator did about it.

A thread shows new replies while it's open, and the feed says when there's new activity. Nobody signed out reads anything: the community asks them to sign in or make an account.

## Set up spaces

1. Go to **Admin → Community** and choose **New space**.
2. Give it a name, an address and an emoji, and pick its kind: **discussion** (anyone who reads it posts), **announcements** (only admins and moderators post; members reply) or **course** (for a course's students).
3. Choose who reads it: everyone signed in, any paid plan, some plans, or a feature.
4. Set **slow mode** if you want members to wait between posts and replies there: from 10 seconds to an hour. Moderators and admins aren't slowed.

A new site starts with three spaces, Announcements, Introductions and Questions, with a welcome post and two starter threads by its first admin. Edit or delete them like any other.

## Events

Run calls, workshops and meetups for your members at `/community/events` (the **Events** link under All posts).

1. In **Admin → Community → Events**, choose **New event**.
2. Give it a title, the space it's in (whoever reads the space sees the event), when it starts and ends and in which time zone, and where: **online** with your meeting's link (Zoom, Meet or any) or a stream's link, or **in person** with an address. Add a host, a limit on places, a description and a cover if you like.
3. Leave **Published** on to show it now, or off to keep it as a draft.

Members see a month calendar (an agenda on phones) in their own time zone, and answer **Going**, **Maybe** or **Can't go**. With a limit on places, going past it joins a waitlist, and when someone drops out the next in line gets the place and is told. The meeting's link shows on the event's page to the people going, from 15 minutes before it starts. It's never in an email or a calendar file, so it doesn't get passed around. A stream's link shows to everyone who sees the event.

Members going or maybe get a reminder a day before and an hour before, in the bell and by email, and everyone who answered hears if you cancel it or change its time. Each event has **Add to calendar** (a file, Google Calendar or Outlook), and under **Notifications** each member has their own calendar address that a calendar app subscribes to, with the events they answered.

**Who answered** lists who's going, who's waiting and who said maybe, with a button to copy the people going. **Cancel event** keeps it on the calendar, marked cancelled.

**Replays.** After it ends, edit the event: add the recording (a video from your media library, or a link), notes and a summary of the chat. Then **Replay as a lesson** puts it at the end of the course module you choose, with the video and the notes, and the event's page links to it.

## Notifications and emails

Each member chooses what they hear at **Notifications** (the link under the bell, or `/community/settings`):

- **the digest**: the most active posts from their spaces, every day, every week (the default, on Mondays) or never. It goes after 08:00 UTC to members who have opened the community at least once, and is skipped when they've been in the community since the last one or when there's nothing to show;
- **mention and reply emails**, sent as they happen, each with its own on or off;
- **each space**: new posts, replies and mentions, or only replies and mentions, or nothing, set apart for the bell and for email;
- **events they answered**: reminders, a new time, a cancellation, and a place opening up for them.

Every email has a one-click link that turns that kind of email off, with no sign-in, and a link back to these settings. Members can choose their digest on members' home too.

Community emails go out through your newsletter's sending: the same domain, provider and suppression list. Until sending is set up in **Admin → Newsletter → Sending**, nothing is sent and nothing piles up to send later. An address that bounced or was marked as spam gets no community email either.

## On members' phones

Your site installs like an app, with no app store:

- **Add to home screen.** On a phone, a signed-in member who has come back a few times (never on their first visit) sees **Add this site to your home screen**: an **Install** button in Chrome and Edge, and Safari's two steps on iPhone and iPad. **Not now**, or turning down the browser's own dialog, puts it away for two months. It uses your **App icon** and **Primary** colour (**Admin → Site settings**), and opens at members' home (the dashboard until you publish it).
- **A tab bar.** Opened from the home screen, a bar along the bottom leads to **Home**, **Community**, **Courses**, **Notifications** (with the unread count) and **Profile**.
- **Offline.** Pages they've opened stay readable without a connection. Anything else shows an offline page with the last lesson they opened, so a member on a train can keep reading. Signing out clears it.
- **Notifications on their devices.** Under **Notifications**, a member taps **Turn on notifications** and from then on what lands in their bell reaches that phone or computer, even with the site closed. Nobody is asked on arrival. On iPhone and iPad it works once the site is on the home screen. Signing out, or someone else signing in on that browser, turns it off there.

Push needs three server settings, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`: run `pnpm --filter @repo/server push:keys` once, set the pair on your server with a `mailto:` address, and keep it (a new pair turns every member's notifications off). Until then the Notifications page says device notifications aren't set up, and the bell and emails work as before.

## Moderation

Give members a role in **Admin → Community → Moderators**, for one space or for all of them. Admins moderate every space. In their spaces, moderators can hide, delete and restore (for 30 days), pin, close and move posts.

**Reports.** Members choose **Report** on a post or reply, with a reason and an optional note. It goes to the space's **Moderation** queue, grouped per post with the reasons and notes, never with who reported it. A report nobody acts on goes to every admin, by email too, after the time you set under **Moderation** (24 hours to start with); in a space with no moderator of its own, it goes to the admins at once. Whatever the moderator does (leaves it up, hides it or deletes it), the people who reported it hear in the bell, never from whom.

**Holds.** Turn on **Hold new members' first post** and a member's first post or reply waits in the queue until a moderator approves it. Until then only they and the moderators see it.

**Mutes.** A moderator can mute a member in their spaces for 1, 3, 7 or 30 days, or until they unmute them. A muted member still reads, but can't post, reply or react there, and is told until when.

**Bans.** An admin can ban someone from the queue, or by email under **Banned**. A banned member can't open the community at all. Their account, plan and courses stay as they are.

Every moderation action is in the audit log.

## Agent drafts

Your connected agent can draft a post in a space with `draft_community_post`. Nothing goes up until an admin publishes it under **Drafts from agents** in Admin → Community, as their own post: agents never post as members. An agent can draft an event the same way with `create_community_event`: it waits unpublished under **Events** until you publish it. Agents can also read the week's activity (`community_digest`) and the moderation queue, and admins' agents can act on it (`community_moderate`). Turn them on in **Admin → Agents** first.

## Analytics

**Admin → Analytics → Community** shows active members, posts and replies each week for the last 12 weeks, how many new members took part in their first week, and whether paying customers whose members take part stay and pay more than quiet ones. Every number is counted; nothing is estimated.
