---
title: Support chat
summary: Answer questions from anyone on your site or in your app through a chat bubble in the corner, with a greeting, office hours and your team's faces, and work every conversation from one inbox in Admin → Support, with saved replies, round robin, snoozes, a "How did we do?" once it's resolved and Reports on how your team is doing.
section: Operate
covers-features: support
covers-screens: /account/support, /admin/support, /admin/support/$conversationId, /admin/support/settings
covers-settings: support
covers-api: Support
sources: apps/server/src/modules/support/**, apps/server/src/modules/data-export/**, packages/contracts/src/support.ts, packages/contracts/src/support-team.ts, packages/contracts/src/support-import.ts, apps/web/src/features/support/**, apps/web/src/features/admin/support/**
---

Anyone on your site or in your app can ask your team a question from the chat bubble in the corner. You answer from **Admin → Support**, and they see your reply in the bubble straight away, or by email if they've gone.

::video{demo="support" title="Support chat"}

## What visitors and members see

The bubble opens a small panel with your greeting, how soon you usually reply and, if you choose, the faces of up to three people on your team. They type a question and send it. Visitors don't need an account: the browser remembers their conversation. When a visitor signs in on the same browser, their conversation moves to their account.

The bubble holds one conversation at a time: a new message goes into the latest one. A message to a conversation you resolved within the last day reopens it, and after that it starts a new one.

While they type, you see "typing…" in your inbox, and while you type they see your first name and "is typing". When you've read their messages, they see **Seen**.

### Pictures and PDFs

Either side can attach images (JPEG, PNG, WebP, GIF or AVIF) and PDFs, up to 10 MB each and four to a message: with the paperclip, or by pasting a screenshot. A message can be files alone. Images show in the conversation and open full size; a PDF shows its name and size.

Files are private. Only the person in the conversation and your team can open them, and a file on a note is for your team alone. Images are kept without their location and camera details.

### A sound and notifications

When you reply, a signed-in member's bubble and Support page play a short sound. The speaker at the top mutes it on that browser. Visitors without an account don't hear it.

Members can also choose **Turn on notifications** in the bubble or on the Support page. Then a reply they haven't seen within a few seconds reaches their phone or computer, even with your site closed, and opens the conversation. This uses the same device notifications as [the community](/docs/the-community), so it needs the same push settings on your server.

### Help before they ask

As they type a question (three letters or more), the panel suggests up to three of your help pages and answers that match. Turn this off with **Help suggestions** in the settings.

### The Support page in the app

Signed-in members also have **Support** in the app's sidebar. It lists every conversation they've had, newest first. They can open one, read it and reply, which reopens it however long ago it was resolved, or start a **New conversation**. A search at the top looks through your help pages and answers. The bubble stays out of the way on this page.

### How did we do?

Once you resolve a conversation, the bubble and the Support page ask "How did we do?": **Good**, **Okay** or **Bad**, and a comment if they like. They answer once, and aren't asked again even if the conversation is reopened. The reply email after you resolve asks the same: its three answers open the chat with theirs picked, and nothing is recorded until they send it.

### Email me this chat

A signed-in customer can choose **Email me this chat** (the envelope at the top of the bubble, or of a conversation on the Support page) to get the conversation by email at their account's address, once they've confirmed it: their messages and your team's replies, never your notes. A long chat sends its newest 500 messages and says so. Visitors who haven't signed in aren't offered it, since the address they typed could be anyone's. This needs email to be set up.

### Office hours

Set a time zone and one or two windows per day. Outside them, the bubble says your team is away and when it's back, in the visitor's own time ("Back Monday at 09:00"), and asks for an email with their first message so you can answer later. Messages still arrive as usual. With no office hours set, the bubble always shows you as available.

### Emails when they've gone

A reply someone hasn't read after five minutes is emailed to them with a link back to that conversation. If it's resolved by then, it opens as a past chat to read, and writing again starts a new one. Visitors are asked for an email after their first message. This needs email to be set up.

Your team gets an email too: when a customer has waited 10 minutes for a reply, counted in your office hours, whoever has the conversation is emailed, or every admin when nobody has it. It's sent once a wait.

## Answering in Admin → Support

The inbox lists conversations newest first. Filter it by status (**Open** is your turn, **Waiting** is theirs, **Snoozed**, **Resolved**) and by who has them (you, nobody or a teammate), or search by subject, name or email.

Open a conversation to read it and reply, with files if you need them. **Reply and resolve** replies and closes it in one go. A **note** is for your team only and the customer never sees it, nor its files. The first person to reply is assigned the conversation if nobody had it. Beside the conversation is who's asking: for a member, their workspaces and plan, their orders, their courses and their other conversations. Once they've said how you did, their answer and who had the conversation show at the top of it.

A new site comes with one sample conversation, marked **Sample data**, so you can try the inbox before a customer writes. Resolve it when you're done; it doesn't come back.

**Block** takes someone's conversations out of your inbox without telling them, and stops them sending files. **Unblock** brings them back.

### Saved replies

Type `/` at the start of a reply, or after a space, and a few letters of a title to put in a saved reply. `{first_name}` in it becomes the customer's first name. Everyone on the team shares them, and your own agent can read them too.

### Snooze

From an open or waiting conversation's status, **Snooze** it for an hour, until tomorrow, for 3 days, until next week or until a date and time you pick. It leaves your inbox for **Snoozed** and comes back as open at that time, or as soon as the customer writes. The customer never sees it: to them it stays open.

## Reports

**Admin → Support → Reports** (the chart button at the top of the inbox) shows how your team did over the last 7, 30 or 90 days:

- **Conversations** started, and how many nobody has answered yet. A chat you resolved without replying isn't waiting, and a hello from Live counts only once the visitor writes back.
- **Median first response**: how long customers waited for your first reply, with the 90th percentile (the slowest tenth) beneath it. Your agent's replies count, since that's what the customer saw; a hello from Live doesn't.
- **Median time to resolve**: from the customer's first message to the conversation being resolved.
- **Ratings**: the share rated Good, with the counts of each answer.
- A chart of conversations started and resolved each day.
- A row for each person on the team, and one for your agent: the conversations they have, their replies, their median first response and their ratings.

Times count only your office hours, in their time zone: a question that comes in on Friday evening and is answered on Monday at 9:15 counts 15 minutes. With no office hours set, every minute counts and days are in UTC. The sample conversation is left out.

**Download CSV** gets the same figures, a row for each day and a row for each person, for a spreadsheet. The demo account can read Reports too.

## Your support data

- **Download all conversations**, under Reports, builds a zip of every conversation since the first: your customers' contacts, every message (your team's notes too) and the ratings, as JSON and CSV. Files are listed by name, type and size, without their contents, and the sample conversation is left out. It builds in the background and emails you a link when email is set up. Only admins can ask for it, one at a time, three a day, and only the admin who asked can download it, within 24 hours. The demo account can't.
- **A customer's own data.** When someone downloads their data from **Account → Privacy**, their zip holds their conversations as they saw them: their messages, your team's replies, their ratings and their files' names. Never your notes, who had the conversation or when it was snoozed.
- **Deleting an account.** When someone deletes their account, or an admin removes it, support forgets them and keeps your figures. Their name and address go, every message in their conversations reads "Deleted with the account", their files are deleted and a rating keeps its score without its comment. Reports read the same as before. In the inbox they show as **Deleted account**, and if they come back on the same browser they start as a new visitor.

## Import past conversations

Moving from another help desk? Bring its history with you from **Admin → Support → Settings → Import**. Export your old conversations as a CSV with a row per message, choose the file, and we check it first: how many conversations and messages it adds, who they're for, and why any row can't be used, by line. Nothing is written until you press **Import**. Start from the [sample file](/samples/support-import.csv).

| Column | What goes in it |
| --- | --- |
| `conversation` | Your old help desk's name or number for the conversation. Rows with the same value are one conversation, put in time order. |
| `time` | When the message was sent, with its time zone: `2026-03-01T09:30:00Z` or `2026-03-01T10:30:00+01:00`. Not in the future. |
| `from` | `customer`, `team`, or `note` for one only your team sees. |
| `customer_email` | Who asked. One row of each conversation needs it. |
| `customer_name` | Optional: their name. |
| `teammate_email` | Optional: the admin who wrote a team reply or note. Leave it empty to put it under your name. |
| `words` | The message. |
| `status` | Optional: `open`, `waiting` or `resolved`, from the conversation's last row that has one. With none, it comes in resolved. |

- A conversation with a row that can't be used is left out whole, so fix the file and import it again: what's already here is skipped, never added twice.
- A conversation joins the customer's account when the email is the address they confirmed, and otherwise gets a contact of its own. An address someone typed into the bubble isn't checked, so their chats stay separate.
- One open conversation per customer: if they already have one, an open conversation from the file comes in resolved.
- Imported conversations come in read, with nobody assigned, and send no emails or notifications.

## Settings

In **Admin → Support → Settings**:

- **Where the chat shows**: **Chat on the site** and **Chat in the app**, both on to start with.
- **Which pages**: show the site bubble on every page, only on some, or on all but some. Write a path like `/pricing`, or end it with `*` to match everything under it (`/blog/*`).
- **What it says**: your **Greeting**, your **Reply time** ("Usually replies in a few minutes", "in under an hour", "in a few hours" or "within a day") and **Team faces**, which shows up to three admins, those with a photo first, by first name.
- **Office hours**: a **Time zone** and the windows for each day. Leave it off to always show you as available.
- **Help suggestions**: on or off.
- **Team**: who gets new conversations. **Nobody** leaves them for whoever answers first. **Round robin** gives each one to the available admin who got one least recently. While your agent answers support, round robin leaves new conversations to it, and gives one out when the customer asks for a person. Under **Available**, switch anyone off to skip them.
- **Saved replies**: add, edit and remove your team's saved replies, each a title and the text.
- **Import**: bring in past conversations from a CSV (see above).

The demo account can look around but can't change these settings.

## Limits

- One person can send 20 messages a minute, and one address can start 5 new conversations an hour.
- A message is up to 4,000 characters, and a greeting up to 280.
- A file is up to 10 MB, a message carries up to four, and one person can upload 20 files in ten minutes, two at a time (the rest wait their turn). One address can upload 40 files in ten minutes and 200 MB a day.
- **Which pages** takes up to 50 paths.
- Up to 300 saved replies, each with a title of up to 80 characters.
- A snooze goes up to 90 days ahead, and a rating's comment is up to 1,000 characters.
- A customer can have a chat emailed to them 3 times an hour.
- An import file is up to 5 MB and 20,000 rows.
