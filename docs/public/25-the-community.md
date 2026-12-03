---
title: The community
summary: Give your members a community at /community on your own site, with spaces by plan, threads, mentions and reactions, a bell and emails for what's new, a daily or weekly digest, and reports, slow mode, holds, mutes and bans to keep it calm.
section: Growth
updated: 2026-12-03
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

## Notifications and emails

Each member chooses what they hear at **Notifications** (the link under the bell, or `/community/settings`):

- **the digest**: the most active posts from their spaces, every day, every week (the default, on Mondays) or never. It goes after 08:00 UTC to members who have opened the community at least once, and is skipped when they've been in the community since the last one or when there's nothing to show;
- **mention and reply emails**, sent as they happen, each with its own on or off;
- **each space**: new posts, replies and mentions, or only replies and mentions, or nothing, set apart for the bell and for email.

Every email has a one-click link that turns that kind of email off, with no sign-in, and a link back to these settings. Members can choose their digest on members' home too.

Community emails go out through your newsletter's sending: the same domain, provider and suppression list. Until sending is set up in **Admin → Newsletter → Sending**, nothing is sent and nothing piles up to send later. An address that bounced or was marked as spam gets no community email either.

## Moderation

Give members a role in **Admin → Community → Moderators**, for one space or for all of them. Admins moderate every space. In their spaces, moderators can hide, delete and restore (for 30 days), pin, close and move posts.

**Reports.** Members choose **Report** on a post or reply, with a reason and an optional note. It goes to the space's **Moderation** queue, grouped per post with the reasons and notes, never with who reported it. A report nobody acts on goes to every admin, by email too, after the time you set under **Moderation** (24 hours to start with); in a space with no moderator of its own, it goes to the admins at once. Whatever the moderator does (leaves it up, hides it or deletes it), the people who reported it hear in the bell, never from whom.

**Holds.** Turn on **Hold new members' first post** and a member's first post or reply waits in the queue until a moderator approves it. Until then only they and the moderators see it.

**Mutes.** A moderator can mute a member in their spaces for 1, 3, 7 or 30 days, or until they unmute them. A muted member still reads, but can't post, reply or react there, and is told until when.

**Bans.** An admin can ban someone from the queue, or by email under **Banned**. A banned member can't open the community at all. Their account, plan and courses stay as they are.

Every moderation action is in the audit log.

## Agent drafts

Your connected agent can draft a post in a space with `draft_community_post`. Nothing goes up until an admin publishes it under **Drafts from agents** in Admin → Community, as their own post: agents never post as members. Agents can also read the week's activity (`community_digest`) and the moderation queue, and admins' agents can act on it (`community_moderate`). Turn them on in **Admin → Agents** first.

## Analytics

**Admin → Analytics → Community** shows active members, posts and replies each week for the last 12 weeks, how many new members took part in their first week, and whether paying customers whose members take part stay and pay more than quiet ones. Every number is counted; nothing is estimated.
