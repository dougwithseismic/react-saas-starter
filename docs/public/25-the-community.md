---
title: The community
summary: Give your members a community at /community on your own site, with spaces by plan, threads, mentions, reactions and polls, a bell and emails for what's new, a daily or weekly digest, events with RSVPs, reminders and replays, an app members add to their phone's home screen, questions before people join, direct messages between members, live chat spaces, and reports, slow mode, holds, mutes and bans to keep it calm.
section: Growth
covers-features: community
covers-screens: /admin/community, /admin/site/community
covers-settings: community, community-email, direct, join
covers-env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
covers-tools: draft_community_post, create_community_event, community_digest, community_moderation_queue, community_moderate, community_poll_results, community_levels, community_set_levels, community_correct_points, my_messages, read_my_conversation
covers-api: Community, Messages
sources: apps/server/src/modules/community/**, apps/server/src/modules/polls/**, packages/contracts/src/community.ts, packages/contracts/src/community-events.ts, packages/contracts/src/community-join.ts, packages/contracts/src/polls.ts, apps/web/src/features/community/**/*.tsx, apps/web/src/features/polls/**/*.tsx, apps/server/src/modules/messages/**, apps/server/src/modules/realtime/**, packages/contracts/src/messages.ts, packages/contracts/src/realtime.ts
---

The community is where your members talk to each other and to you, on your own domain, with the accounts, plans and courses they already have. Nobody signs up anywhere else, and nothing about your members leaves your site.

::video{demo="community" title="Community"}

## What members see

Members open `/community` (you can change the address in **Admin → Site settings → Community**). They see:

- **the feed**: recent posts from every space they can read, with what's new since their last visit, and above them any [event](/docs/events) that's on now or starts within 15 minutes;
- **the spaces** beside it. A space they can't read still shows, locked, with what opens it ("For Pro members…");
- **threads**: a post with replies one level deep, quotes, reactions and @mentions. A post marked as a question can have one reply marked as its answer, and a post can ask a [poll](#polls);
- **search** over the posts and replies they can read;
- **the bell** in the site's header: replies to them, mentions, reactions to their posts and, when they report a post, what a moderator did about it.

A thread shows new replies while it's open, and the feed says when there's new activity. Nobody signed out reads anything: the community asks them to sign in or make an account.

Under the home feed, members who have been in the community long enough can review it, and their reviews show there marked with how long they've been a member; see [Verified reviews](/docs/verified-reviews).

## Change the address

The community is at `/community` until you change it in **Admin → Site settings → Community**. The link at the top of **Admin → Community** goes there too.

1. Type the new **Address**: one or two parts of lowercase letters, numbers and single hyphens, up to 80 characters, such as `forum` or `club/talk`.
2. Choose **Save address**. **Use /community** puts the original back in the field, ready to save.

Every space and thread moves with it: each space is at the address plus its own, such as `/forum/general`. Links to the old address stop working, so settle on it before you share links. An address is refused when the app already uses it, when one of your pages is at it or under it (move the page, or choose another address), or when members' home is there.

## Set up spaces

1. Go to **Admin → Community** and choose **New space**.
2. Give it a name, an address and an emoji, and pick its kind: **discussion** (anyone who reads it posts), **announcements** (only admins and moderators post; members reply), **chat** (one running conversation, newest at the bottom, where members reply to a message in its own thread) or **course** (for a course's students). Once a space has posts it can't become a chat, nor a chat stop being one.
3. Choose who reads it: everyone signed in, any paid plan, some plans, a feature, or people who bought one of your store's products. A space can't be saved naming a product the store hasn't got.
4. Set **slow mode** if you want members to wait between posts and replies there: from 10 seconds to an hour. Moderators and admins aren't slowed.

To ask people a few questions before they join a space, open it and turn on **Approve members first**. See [Joining](#joining) for the community as a whole.

A new site starts with three spaces, Announcements, Introductions and Questions, with a welcome post and two starter threads by its first admin. Edit or delete them like any other.

## Events

Run calls, workshops and meetups for your members at `/community/events` (the **Events** link under All posts), once or as a weekly, fortnightly or monthly series. Each event sits in a space, so whoever reads the space sees it. Members answer **Going**, **Maybe** or **Can't go**, with a waitlist when places are limited, get reminders in the bell and by email, and add events to their calendar. Once an event ends, its recording can become a course lesson. Set them up in **Admin → Community → Events**, and see [Events](/docs/events) for the whole of it.

## Polls

Ask your members a quick question. In a new post, choose **Add a poll**, write the question and two to ten answers, and choose:

- **Members can choose more than one answer**, or one each;
- **Anonymous**, so moderators see the counts but not who voted for what;
- **Closes**: a time voting stops, or leave it empty to keep it open;
- **Results show**: after they vote, or only to moderators.

Members who can reply in the space vote with a tap, see the results once they have, and can change or take back their vote until the poll closes. The post's author or a moderator can **Close the poll** early. The space's moderators and admins see the counts without voting, and **See who voted** lists who chose each answer, unless the poll is anonymous. A poll can't be edited once it's posted, so check the answers first. Every vote is counted on your server.

A new site comes with one, so you can see a poll working: **Vote on the next live lesson** in Announcements, posted by your first admin, asking which lesson of the sample course the next live lesson should cover. Nobody has voted in it yet. It's only added to a community with no polls, once, and you can remove it like any post.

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

## Joining

To let people in one by one, go to **Admin → Community → Joining** and turn on **Approve new members first**. Add up to five questions, each a written answer or one of a list, needed or optional. Until someone is approved, every space is locked to them, and the community shows your questions with **Ask to join**. Everyone who has already visited the community is let in when you turn it on, so nobody already taking part is shut out. A space that asks lets in everyone who can read it already.

To add a question, choose **Add a question**, write it (up to 200 characters) and pick its **Answer**: a **Written answer**, up to 1,000 characters, or **One of a list**, with 2 to 10 **Answers to choose from**, one a line. **Needs an answer** is ticked to start with; untick it to make the question optional. With no questions, people ask to join with one click. Choose **Save** when you're done. A space asks its own questions the same way, in its settings.

If a question is left blank, or a list has fewer than two answers, **Save** says which one needs fixing and saves nothing until it's put right.

While the community asks, members-only profiles open only to the people you've let in (and to the member, you and your moderators), not to everyone signed in.

Requests wait in the **Moderation** queue under **Asking to join**, with the answers. Admins decide them; a space's moderators decide requests for that space. **Approve** lets them in; **Decline** tells them, and they can ask again a week later. Either way they hear in the bell, by email and on their devices. Admins, moderators and your team are never asked. Turning it off lets in everyone still waiting. The **Joining** card shows how many requests are waiting, with **Open the moderation queue**.

**Profile fields.** Under **Admin → Community → Profile fields**, add up to 12 questions every member's profile asks, such as what they do or where they're at: a line of text, one of a list, or a link. Members fill them in on their profile. The answers show on their page and in the member directory, where a list's answers filter it. Mark a field **private** to see it yourself, in **Admin → Users**, without showing it to other members. Showing a private field later clears its answers, since members gave them as private.

## Direct messages

Members write to each other one to one. **New message** in their inbox finds a member by name (they type at least two letters), and **Message** on a member's card under **Members**, or on their profile, does the same: either opens a private conversation; replies arrive while it's open, without a reload, and Enter sends. **Messages** (in the community's toolbar, at the top of the bell and on the Notifications page) lists their conversations, newest first, with what's unread.

- **Who can message me.** On the Notifications page each member picks **Everyone in the community**, **People I've messaged** or **Nobody**. It applies to conversations they already have too, which stay to read. With **Nobody** they can't send messages either, so nobody is left unable to answer them.
- **Who shows when starting one.** New message offers only people who've shown themselves to the community: they've saved a profile, or posted, replied or written in a chat that other members can read. Someone who has only opened the community doesn't show, so in a brand-new community people appear once they make a profile or post. Of those, it leaves out a hidden profile, a banned member, someone waiting on your join questions, someone you blocked, and someone whose messages setting wouldn't let them hear from you. It searches names only, never emails. A member who can't send messages is told why instead.
- **Blocking.** **Block** in a conversation stops that person's messages, counts and notifications reaching them. The blocked person isn't told; what they send still looks sent to them. **Unblock** is on the Notifications page.
- **Knowing there's one.** Unread messages count in the bell and the phone tab bar, and go to members' devices with push turned on. A message still unread after 15 minutes comes in one email with any others, saying who wrote but not what. Members turn that email off under **Notifications**.
- **Privacy.** You and your team can't read members' messages. A member who reports a message sends it, with the few around it, to **Reported messages** in the moderation queue, which admins and moderators of every space see. From there they leave it up, remove it, mute the sender in every space, or (admins) ban them. The demo login sees how many messages there are, never what they say.

The messages arrive over a live connection to your own server, so there's no chat service to sign up for.

## Chat spaces

A **chat** space is a room where members talk live. Messages appear as they're sent, newest at the bottom, with a line where the new ones start since a member last looked, and **Load older messages** to read back. Members write in a box at the bottom (Enter sends), with **Mention** to bring someone in. Anything typed while a message is still sending stays in the box, here, in direct messages and in an event's live room.

- **Threads and reactions.** **Reply in thread** on a message opens its thread in a panel beside the chat, so the chat stays in view: the message, its replies and a box to reply in, where Enter sends and replies arrive live. The message shows how many replies it has. Escape, the **×** button or the browser's Back closes the thread (Escape waits while a reply is half written), and its address opens it again, so a thread can be shared as a link; someone signed out who follows one comes back to it after signing in. What a member has typed in a thread stays there if they close it and come back. On a phone it takes the whole screen, with a button back to the chat. Members react to messages and replies as they do to posts, and edit their own, in the chat or in a thread, in the same box they write in: Enter saves, Escape leaves it as it was. Replies that came in while a member wasn't looking say **New**. Moderators pin or close a message from its thread too; a closed thread says "Replies are closed." where the box was.
- **The same rules as any space.** Who can read and write is the space's access rule, and its moderators, slow mode, held first posts, mutes and bans apply to each message. A held first message waits for a moderator, and only its author and the moderators see it until then. Moderators pin messages to a strip at the top, hide, delete and restore them.
- **Kept out of the feed.** Chat messages don't go in the home feed, the digest or members' recent posts, and following a chat space doesn't send a notice for every message. Mentions and replies in a thread still notify. The space's unread count shows in the spaces list.
- **Privacy.** Only what a member may see travels to them. The demo login sees that there are messages, never what they say, and can't write.

## Moderation

Give members a role in **Admin → Community → Moderators**, for one space or for all of them. Admins moderate every space. In their spaces, moderators can hide, delete and restore (for 30 days), pin, close and move posts.

**Reports.** Members choose **Report** on a post or reply, with a reason and an optional note. It goes to the space's **Moderation** queue, grouped per post with the reasons and notes, never with who reported it. A report nobody acts on goes to every admin, by email too, after the time you set under **Moderation** (24 hours to start with); in a space with no moderator of its own, it goes to the admins at once. Whatever the moderator does (leaves it up, hides it or deletes it), the people who reported it hear in the bell, never from whom.

**Holds.** Turn on **Hold new members' first post** and a member's first post or reply waits in the queue until a moderator approves it. Until then only they and the moderators see it.

**Mutes.** A moderator can mute a member in their spaces for 1, 3, 7 or 30 days, or until they unmute them. A muted member still reads, but can't post, reply or react there, and is told until when.

**Bans.** An admin can ban someone from the queue, or by email under **Banned**. A banned member can't open the community at all. Their account, plan and courses stay as they are.

Every moderation action is in the audit log.

## Agent drafts

Your connected agent can draft a post in a space with `draft_community_post`, a poll included. Nothing goes up until an admin publishes it under **Drafts from agents** in Admin → Community, as their own post: agents never post as members. An agent can draft an event the same way with `create_community_event`: it waits unpublished under **Events** until you publish it. Agents can also read the week's activity (`community_digest`), a poll's results (`community_poll_results`) and the moderation queue, and admins' agents can act on it (`community_moderate`). Admins' agents can read the community's levels and a member's points (`community_levels`), change the level names, starting points, what each contribution earns, the daily reaction limit and whether members see the leaderboard (`community_set_levels`), and add or take away a member's points with a reason (`community_correct_points`), checked and recorded in the audit log just as if you'd done it in Admin → Community. A member's own agent can read their direct messages (`my_messages` lists their conversations, `read_my_conversation` opens one), never anyone else's, and reading doesn't mark them read. Turn them on in **Admin → Agents** first.

## Analytics

**Admin → Analytics → Community** shows active members, posts and replies each week for the last 12 weeks, how many new members took part in their first week, and whether paying customers whose members take part stay and pay more than quiet ones. Every number is counted; nothing is estimated.
