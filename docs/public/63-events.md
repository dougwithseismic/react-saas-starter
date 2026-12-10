---
title: Events
summary: Run meetups, workshops and talks for anyone at /events, with free registration by name and email or tickets paid by card, scanned in at the door from a phone, or calls for your community's members, once or every week, every two weeks or every month. Pages you design in the editor, a waitlist, a confirmation with the calendar file, a link that cancels, reminders, emails to attendees you design like a campaign, a thank-you that asks how it went, a report of sales, sources and check-ins, automations started by buying a ticket or checking in, a live room with the stream, a chat and a Q&A, and the recording made a course lesson.
section: Growth
covers-features: events
covers-screens: /admin/events, /admin/events/$eventId
covers-tools: create_event, publish_event, get_event_report, list_event_attendees, list_event_designs, choose_event_design
covers-api: Events
sources: apps/server/src/modules/events/*.ts, apps/server/src/modules/agent-tools/event-tools.ts, packages/contracts/src/event-reports.ts, packages/contracts/src/event-messages.ts, apps/web/src/features/email-editor/event-message-kind.tsx, apps/server/src/modules/community/event*.ts, apps/server/src/modules/community/room*.ts, apps/server/src/modules/community/attendees-csv.ts, packages/contracts/src/events.ts, packages/contracts/src/door.ts, packages/contracts/src/community-events.ts, packages/contracts/src/community-room.ts, apps/web/src/features/events/**, apps/web/src/features/community/events.tsx, apps/web/src/features/community/room.tsx
---

Events are the meetups, workshops, talks and calls you run on your own site. Each one is for one of three audiences:

- **Anyone**: listed at `/events` with its own page at `/events/<its address>`, and anyone can register for free with their name and email, no account needed, or buy a ticket.
- **Unlisted**: for anyone with the link. The same page and registration, but it isn't listed, isn't in search engines and isn't in your site's search. Share the link with who you want.
- **Members of a space**: inside your [community](/docs/the-community), for whoever reads that space, so the plans that decide who reads also decide who comes. Members answer Going, Maybe or Can't go.

Everyone gets reminded and can put it in their calendar, and once it's over the recording can become a course lesson.

::video{demo="events" title="Events"}

## Events for anyone

### The events page

`/events` lists what's coming up, soonest first, as cards with the date, title, when and where, and past events below. Visitors filter by category, online or in person, and month, and the filters stay in the address, so a filtered list can be shared. An event that's on now is marked **On now**, a full one **Waitlist**, a cancelled one **Cancelled**.

### An event's page

Each event's page shows its cover, title and summary, then:

- **when**, in the event's own time zone, with the visitor's own time beside it when it's different, and when the doors open;
- **where**: the venue's name, address and a link to the map, or **Online** (or both, for a hybrid event). The online link is never on the page: who registers gets it;
- the description, the **hosts and speakers** with their photos, the **agenda**, **getting there** and **accessibility**, **questions** and your **refund policy**;
- **registration** and **Add to calendar** (a calendar file, Google and Outlook) beside it, or under the details on a phone, with a **Register** button at the top that jumps to it.

Search engines read each page as an event (date, place, organiser, speakers, and whether places are left), and it's in your sitemap and your site's search. A shared link previews with the event's title, summary and cover.

### Design the pages

The events page and every event's page are designed once, in the site editor, like the store's product page. **Admin → Events** offers **Add the pages** if your site doesn't have them yet. Open **Events** or **Event** in **Admin → Pages** to change their design: the **Event list** block draws the events, and anything you put around it shows on every event. The **Event** page is built from the event blocks in **Insert → Event** (**Register**, **Add to calendar**, **Hosts**, **Agenda**, **Venue**, **Questions**, **Event text** and **Event countdown**) and words and pictures filled in from the event's fields. Each block shows what that event has and is left out when it has nothing for it (no hosts, no venue), so one design fits every event; in the editor it shows faded with the reason. The older **Event details** block, all of it in one, still works. Before you have events, the editor shows samples. The **Event card** block features one event, by its address, on any page, and any event block can go on another page too, showing the event you pick in its panel.

### A design for each kind of event

An event's page can have a design of its own: a workshop led by its date, a conference with its speakers first. **Admin → Events → Designs** shows each design drawn with your next event, and how many events use it. The Event page is your first design.

- **New design** asks for a name and starts as a copy of your default design, or as the **Workshop** (a big date and a countdown) or **Conference** (the speakers first) design, then opens it in the page editor, where the **Previewing** bar draws it with any of your events.
- One design is the **default**: every event you haven't chosen a design for uses it. Each design's menu has **Set as default** (a design you haven't published can't be the default), **Duplicate**, **Rename** and **Delete**.
- **Delete** asks first and lists the events that use the design. They go back to the default. The default itself can't be deleted: make another design the default first. Nor can the Event page, which your events show when no other design is published.

In an event's editor, the **Page design** card shows the design with that event's details. Choose another design, or **Default**, and it's saved straight away. For a date in a series, you choose whether the dates after it change too. **Edit design** opens the design in the editor, previewing that event, and **Preview** opens the event's page.

Designs are listed in **Admin → Pages** too, but you manage them in **Admin → Events → Designs**. The demo account sees the designs and changes nothing.

### Registering

Registration asks for a name and an email, and offers a box to get your newsletter as well (they confirm it by email first). Then:

- **a confirmation email** with the calendar file and a link to their registration. For an online event, the link to join is on their registration and emailed from 15 minutes before;
- **their registration's page** shows their place, the link to join once it opens, and **Cancel my registration**. Cancelling gives the place to the first on the waitlist, who's emailed;
- **a waitlist**: once an event with a limit on places is full, registering joins the waitlist, and each place that frees up goes to the next in line;
- **reminders** a day and an hour before, and an email if you cancel the event or change its time.

Registering again with the same email sends that registration's link again, and nothing else, so nobody sees someone else's registration. A member who's signed in with a verified email sees their own registration on the page, and their registration is linked to their account.

### Selling tickets

An event for anyone or unlisted can sell tickets instead of taking free registrations. Open the event in **Admin → Events**, choose **Tickets**, and **Add a ticket** for each kind you sell, such as Early bird, Standard and VIP. Each has:

- a **name**, a **description** of what it gets them, and a **price**. A price of 0 makes it free. **Pay what you want** lets buyers choose what they pay, your price at least;
- its own **places**, if you want a limit for it. The event's own limit on places counts every ticket together;
- the dates it's **on sale from** and **until**, so an early bird can end on its own and a late ticket can start later;
- the **least and most** someone can buy in one go;
- an **access code**: the ticket stays hidden on the page until someone types the code, for speakers, sponsors or friends.

Save, and the event's page sells them where registration was. Visitors choose how many of each, type their name and email, and can name who each ticket is for. Free tickets come at once. Paid ones open a card payment on the page, through your store's [Stripe checkout](/docs/the-store), and their places are kept for 15 minutes while they pay. Paid tickets need Stripe connected; until it is, only free ones sell.

Each person gets their ticket by email, with a QR code to show at the door, on their phone or printed, and a link to the ticket's own page. The page shows their name, the ticket, when and where, the QR code and a short code, the link to join an online event from 15 minutes before, and **Add to calendar**. Paid orders are in **Admin → Store → Orders** and the buyer's **Account → Orders**; refunding a ticket there cancels it. The confirmation email links to the order's [invoice](/docs/the-store#invoices), with the buyer's company and VAT number if checkout asked for them. If someone's payment goes through after their 15 minutes were up and the last places had gone, their money goes straight back and they're told.

The Tickets tab shows how many of each are sold and how many are being paid for now, and **People** lists every ticket with its name and answers. A ticket that's been sold can't be removed: end its sales instead. An event with tickets sold can't be deleted: cancel it.

### Ticket options

Under the tickets, **Ticket options** sets the rest, saved with them:

- **Group discount**: a percentage off every ticket when someone buys at least so many paid tickets. Free tickets don't count towards it.
- **Booking fee**: a fixed amount, a percentage of the price or both, on each paid ticket. Buyers see it next to each price and in the total before they pay. Free tickets carry none, nor does a ticket a discount makes free, and it isn't refunded when a ticket is cancelled.
- **Questions**: up to 10, answered in words, from a list or yes or no, asked once per order or for each ticket, and required or not. Answers show on **People** and on each ticket's page.
- **Passing tickets on**, on unless you turn it off, and **cancelling from the ticket's page**, off unless you turn it on, until so many hours before the event.

**Discount codes** for an event are made in **Admin → Store → Discounts**: set **Works on** to the event's tickets, and pick some of its tickets if the code is only for them, such as 20% off VIP. Such a code works only on that event's page, in the **Have a code?** box, which takes access codes too. A code and the group discount don't add up: the buyer gets whichever takes more off. A code with a usage limit counts a checkout still being paid for, or a payment still settling, so two buyers can't both take its last use.

A buyer who doesn't know yet who's coming can leave the names out and put a name on each ticket later, from its page. There, while the event hasn't started, the holder can:

- **change the name or answers**;
- **send it to someone else**: they're emailed the ticket with a new door code, and the old link and code stop working. The buyer's order page then shows it as passed to someone else, without a link;
- **cancel it**, if the event allows it: its place goes back, and a paid ticket's price is refunded to the card. If most of the order was already refunded, so refunding this ticket would refund the whole order while its other tickets still stand, it isn't refunded automatically: the order says so, for you to decide.

### Members' tickets, tickets that need your yes, and the waitlist

Each ticket has two more settings:

- **Who can buy it**: anyone, the members of a space, people on one of your paid plans, or people on a course. Everyone sees the ticket and whose it is, such as "For members of Builders", but only a member who's signed in can buy it. Anyone else is asked to sign in.
- **Needs your yes**: someone asks for the ticket instead of buying it outright, and you approve or decline each request on the Tickets tab, under **Waiting for your yes**, within 7 days. For a paid ticket, their card is only authorised when they ask, and charged only when you approve. Declining, or not answering in 7 days, releases the card and tells them. Once you approve a paid request it reads **Charging: waiting for Stripe** until Stripe confirms the payment, and then their tickets are emailed. If Stripe hasn't confirmed it after 30 minutes, the request says so: check the payment in Stripe, and that your Stripe webhook endpoint sends `payment_intent.succeeded` and `payment_intent.canceled` (see [Plans and billing](/docs/plans-and-billing)). You can't approve requests once the event is cancelled, or a paid one there's no longer room for. Tickets that need your yes are bought on their own, not with other tickets.

When every ticket is sold, the event's page offers **Join the waitlist**, by name and email. As soon as a place frees up (a ticket cancelled or refunded, a request declined, or more places), the first in line is emailed a link that keeps one ticket for them for 24 hours. If they don't buy it in time, or press **No thanks, pass it on**, it goes to the next. The Tickets tab shows who's waiting and who's been offered a place. The waitlist needs your site to [send email](/docs/email).

### Cancelling an event with tickets

When you cancel an event that sells tickets, everyone holding one is emailed, requests waiting for your yes are released, and the waitlist closes. Tick **Refund every ticket in full** in the cancel dialog to refund every paid order too, booking fees included. If you didn't, the Tickets tab offers **Refund everyone** afterwards. An order is never refunded twice, and each buyer is emailed once Stripe has refunded them.

### Letting people in at the door

Open the event in **Admin → Events**, choose **People**, and **Open the door page** on a phone. For door staff who don't have an account, **Make a door staff link** and send it to them: anyone with it can let people in and sell at the door. **New link** shuts the old one, and **Turn off** shuts it altogether. Door staff are asked for their name, which goes on each person they let in.

On the door page:

- **Scan**: point the phone's camera at a ticket's QR code, on a phone or printed. The page says at once whether to let them in, or that the ticket is already in (when, and who let them in), refunded or cancelled, or not for this event. **Undo** takes a check-in back. You can also type the door code printed under the QR code.
- **Find**: search by the name on the ticket or its door code, and **Let in**.
- **Sell**: sell tickets at the door, paid in cash or on your own card reader. Choose the ticket and how many, type their name and, if they want their tickets emailed, their email. The sale is kept in **Admin → Store → Orders** as a paid order marked paid at the door; Stripe never sees it, so refund it by hand. A door sale counts against the event's places like any other, but ignores the ticket's sales dates and access code.

The count at the top shows how many are in, and updates as other phones let people in. Each ticket gets in once: if two phones scan the same ticket, the second is told who let them in and when. If the connection drops, scanning and finding go on from the list on the phone, and the check-ins are sent once it's back; anything that needs your attention then (someone another phone let in first) is shown on the page. Selling at the door needs a connection. The door page has to open once with a connection on each phone before it can work offline, and a ticket bought after the connection dropped isn't on the phone's list until it's back.

A ticket that's been let in can't be changed, passed on or cancelled from its page.

### Who's coming, and who came

**People** lists everyone with a ticket or a registration: their ticket, their answers, when they came in and who let them in, whether they bought at the door, and what they said about it afterwards. Find someone by name, email or door code, and filter by ticket or by who's in. **Export CSV** downloads what's shown, with a column for each question.

### Emailing attendees

On **People**, **Email attendees** opens a new email on the email editor's canvas, the same canvas as a campaign, starting with the event's name, when and where. Write it, add pictures and buttons, and greet each person by their first name. **Who gets it** is beside the email: everyone with a ticket or a place, or only some tickets, and everyone, only who came in or only who didn't. It counts them as you change it. **Send** shows how many it's going to and sends once; **Send a test** sends it to you first.

It goes through your newsletter's sending, from its sender: while sending is paused (by you, or because spam complaints passed 0.3%) it waits, and it counts toward the warm-up's daily limit along with your newsletter. If the event is cancelled while it's going out, the rest isn't sent. An address that bounced, marked your emails as spam or that you suppressed in the newsletter is left out. Each email has a link to stop messages about this event; tickets, reminders and the email after it still come to them. A sent email shows how many it went to, and how many were left out or failed.

### Reminders and the email after it

Ticket holders get a reminder a day and an hour before, with their tickets' QR codes for a venue or the link to their ticket's page for an online event, and an email if you change its time. Each address gets one, however many tickets it holds.

Two hours after it ends, everyone with a ticket or a place gets a thank-you with the replay (once you've made the recording a lesson) or the event's page, and your next few events. It asks **How was it?** from 1 to 5: a score in the email opens a page with it chosen, and a click there keeps it, with a comment if they like. Nothing is kept as the page opens, so mail scanners that open every link don't add scores. Someone with a ticket who wasn't let in at the door gets a sorry we missed you instead. **People** shows the average, how many gave each score and what they wrote. Both emails can be redesigned in **Admin → Emails**, like every email the site sends.

### Tagging attendees and starting automations

[Automations](/docs/automations) can start when someone **buys a ticket** or **checks in** at the door, for one event or any, and **attends an event** happens as they're let in. Add a tag step to tag them, and use the tag in a segment.

### The report

An event's **Report** tab shows how it sold:

- **Tickets sold**, **Revenue**, **Orders** and **Checked in**, with a chart of tickets sold each day. Revenue is what buyers paid for tickets and fees, less refunds. Days are in the event's time zone. Only tickets that are valid now count: a refunded or cancelled one drops out.
- **Tiers**: each ticket's sales, what it took and how many of its holders came.
- **Where buyers came from**: the UTM source of the visit they bought in, else the site that sent them, else where they first came from, else **Direct**. Tickets sold at the door show as **At the door**. **Campaigns** lists the UTM campaigns.
- **Discounts**: each code and the group discount, with the tickets and the money taken off.
- The check-in rate, and once the event has ended, its no-shows: valid tickets that were never let in.

The report counts tickets, free ones included; an event that takes free registrations without tickets has none to count. **Export CSV** downloads the same numbers. **Admin → Analytics → Events** shows them across all your events over the last 7, 30 or 90 days, with a row per event that opens its report. The report has counts and money only, never a buyer, so the read-only demo account sees it in full.

## Events for members of a space

### What members see

Members open `/community/events`, the **Events** link under All posts. It follows the community's address, which you set in **Admin → Site settings → Community**. They see:

- **the calendar**: a month grid on a computer and an agenda grouped by day on a phone, with past events below. Every time is in the member's own time zone, and an event that runs past midnight shows on each day it touches;
- **On now**: an event that's on, or starts within 15 minutes, comes first, above the calendar and above the community's feed, marked **On now** or **Starting soon**;
- **an event's page**: its cover, title, when and where, the host, the space and the description. When the event's own time reads differently, it shows beside theirs;
- **an answer**: **Going**, **Maybe** or **Can't go**, with how many are going, maybe and waiting, and the places left when there's a limit. While the event is on, the page stops asking and shows who's going;
- **Add to calendar**, until it starts: a calendar file (.ics), and links for Google Calendar and Outlook;
- **What was covered**, once it's over: your notes and, under **From the chat**, a summary of the chat, when you've written them;
- **Watch the replay**, once you've made the recording a lesson.

Nobody signed out sees an event, and a space a member can't read keeps its events from them too. A cancelled event stays on the calendar, marked.

### Places and the waitlist

Give an event a limit on places and, once it's full, **Going** becomes **Join the waitlist**. Members on the waitlist see their place in line. When someone going changes their answer, or you add places, the first in line gets the place and is told in the bell and by email. Two members can't both take the last place.

## Online, in person or both

- **A meeting**: add your video call's link. **Join the meeting** shows on the event's page to the members going, the host and the space's moderators, from 15 minutes before the start until the end. Until then, the page says when it will appear. A member who turns up once it's on presses **Join in**, which answers Going, and gets the link.
- **A stream**: **Watch the stream** shows to everyone who can see the event, and while the event is on, the stream plays in its [live room](#the-live-room).
- **In person**: the venue's name and address, a map link, how to get there and what access is like.
- **Hybrid**: both. The page shows the venue and says it's online too.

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

1. Go to **Admin → Events** and choose **New event**.
2. Choose who it's for: **Anyone**, **Unlisted** or **Members of a space**, and which space. For anyone or unlisted, its address at `/events/…` is made from the title unless you type one.
3. Give it a title, a summary for its card, a description and a cover, and a category (such as Meetup or Workshop) to filter by.
4. Set when it starts and ends, in which time zone (your site's, unless you pick another), and when the doors open. To repeat it, choose **Every week**, **Every two weeks** or **Every month** under **Repeats**, and a **Last date** if it ends.
5. Choose where: online, with a meeting's link or a stream's link, in person, with the venue, or both.
6. Add the hosts and speakers, the agenda, questions, a limit on places and your refund policy if you like.
7. **Publish** shows it now; **Save as draft** keeps it for admins only. A draft's page shows to admins, marked, and to nobody else.

## Run it

**Admin → Events** lists every event, in a list or a grid, with **Upcoming**, **Past** and **Drafts**, a search and a filter by who it's for. Open one to:

- **edit** it. Moving the start keeps its length, and everyone registered or who answered hears about the new time;
- set its **Tickets**, if it sells them (see [Selling tickets](#selling-tickets));
- see **People**: who registered, bought a ticket or answered, then the waitlist and who said maybe, marked **No account**, **Newsletter**, **Came** (to the live room) or **In** (let in at the door), with **Copy who's going**, filters and **Export CSV**, and the door page (see [Letting people in at the door](#letting-people-in-at-the-door));
- **Unpublish** it, back to a draft;
- **Cancel event**: it stays listed, marked cancelled, and everyone registered or who answered is told;
- **Delete** it. An event still to come that people registered for has to be cancelled first, so they're told.

Cancel and Delete each ask first, and every change is in the audit log. For a date in a series, saving, cancelling and deleting ask whether it's for this date or for this date and the ones after it. Space events are still linked from **Admin → Community**.

## Sample events

A new site comes with sample events, so nothing starts empty. On `/events`: an evening **meetup** in person (its venue marked as a sample, so change it to yours) and an online **workshop**. In the community: **Office hours** every Thursday at 17:00 in your site's time zone, in the Questions space, and a **Live lesson** from last week in Announcements, with its notes, a summary of the chat and the sample course's first lesson as its replay. They're hosted by your first admin, and none of the online ones has a meeting link: add yours in **Admin → Events**, or change them or delete them. Each set is only added once, to a site with none of its kind.

## Replays

After an event ends, edit it to add the recording (a video from your [media library](/docs/the-media-library) or a link), notes and a summary of the chat. An online event's summary is already written from its live room, and you can change it. Then **Replay as a lesson** adds a published lesson at the end of the course module you choose, with the video, the notes and the chat's summary, and the event's page links to it with **Watch the replay**. See [Courses](/docs/courses).

## Agents

Your connected agent can draft an event with `create_event`: for anyone, unlisted, or a space's members. It waits unpublished in **Admin → Events** until you publish it, or until the agent does with `publish_event`. Tickets and prices are still set on the event's **Tickets** tab. `get_event_report` reads an event's report, or all your events' over 7, 30 or 90 days, and `list_event_attendees` lists who's coming, filtered by name, email, door code, ticket or whether they're in. `list_event_designs` lists your event page designs, and `choose_event_design` sets the one an event's page uses, by its name, or `default`. `create_community_event` still drafts an event in a space.

The three that write are off until you turn them on in **Admin → Agents**, where you can also make each call wait for your approval. The read-only demo account can read the report and the attendees, with people masked, and can't create or publish anything. See [Agents and the API](/docs/agents-and-the-api).
