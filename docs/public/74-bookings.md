---
title: Bookings
summary: Sell one-to-one sessions from your own hours, one at a time or as packages. People pick a time in their own time zone and book it, free or paid through your store's checkout, or from a package they've bought. Nobody can book a time someone else has, and they can move or cancel by the link in their email.
section: Billing
covers-screens: /admin/bookings
covers-api: Bookings
sources: apps/server/src/modules/bookings/**, packages/contracts/src/bookings.ts, packages/db/src/schema/bookings.ts, apps/web/src/features/bookings/**, apps/web/src/features/account/orders.tsx, packages/emails/src/templates/booking.tsx, packages/emails/src/templates/booking-reminder.tsx, apps/server/src/modules/agent-tools/booking-tools.ts
---

Bookings let people book a session with you: an intro call, a paid hour of advice, a review of their work. You say when you're free and what each session is. They pick a time on your site, in their own time zone, and pay if it isn't free. Both of you get an email, with a calendar file and the meeting link.

Everything is in **Admin → Bookings**, which has four tabs: **Bookings**, **Types**, **Packages** and **Hours**.

## Set your hours

Open **Admin → Bookings → Hours**.

- **Time zone.** Your hours and days off are in this zone. Bookers see times in theirs, so a 09:00 start in London reads 04:00 to someone in New York.
- **Days.** Tick the days you take sessions and set the hours. A day can have more than one stretch, such as 09:00 to 12:00 and 14:00 to 17:00. A new site starts with Monday to Friday, 09:00 to 17:00.
- **Email to.** Who hears of each booking, move and cancellation, with the booker's email and their note. Leave it blank if nobody needs telling.

Press **Save**. The booking pages show the new hours straight away.

Under **Time off**, add the days you're away: a single day, or from one day until another. Those days offer no times. Bookings already made on them stay; cancel them yourself if you need to.

## Connect your calendar

So nobody books you when you're already busy, connect your own calendar under **Hours → Your calendar**. Its busy times come off the times people can book. Only when you're busy is read, never what your events say, and you don't sign in to Google or Microsoft.

1. Copy your calendar's private address:
   - **Google Calendar:** Settings, then your calendar under **Settings for my calendars**, then **Secret address in iCal format**.
   - **Outlook:** Settings, **Calendar**, **Shared calendars**, **Publish a calendar**, then the **ICS** link.
2. Paste it into **Private address** and press **Connect**. It's read straight away to check it. If it can't be read, you're told why and nothing is saved.

Your calendar is read again every 15 minutes. The card shows when it was last read and your next busy times. Press **Read now** after adding an event you want counted at once.

- **All-day events** close the whole day, in your time zone.
- **Repeating events** count every time they happen, less the ones you've removed.
- **Events shown as free**, and cancelled ones, don't count.

If a read fails, say your calendar's server is down, the card says why and when it last tried, and the busy times from the last good read still count. It's tried again every 15 minutes. If your calendar refuses the address, copy it again: it may have been reset. A calendar that takes longer than 5 seconds to read is stopped and counts as a failed read too.

If one of your events can't be read, usually a repeating event with an unusual rule, it's left out and the rest still count. The card says how many were left out: their times stay open to book, so block them some other way or change the event.

The address lets anyone who has it read your calendar, so it's kept secret. Once saved, only its site shows, such as `calendar.google.com/…`. To change it, press **Replace the address** and paste the new one. **Remove** stops its busy times counting and deletes the address here. Your calendar isn't touched either way.

## Add a session

Open **Admin → Bookings → Types** and press **New type**.

| Field | What it does |
| --- | --- |
| Title | What people book, such as "Intro call". |
| Address | Its page, `/book/intro-call`. Leave it empty to make one from the title. |
| Description | A few lines on what the session is, shown on its page. |
| Length in minutes | From 10 minutes to 8 hours. |
| Price | Leave it at 0 for a free session. A paid session needs Stripe connected. |
| Meeting link | Your video call's link. It goes in the confirmation and on the booking's page, never on the public page. |
| Buffer after | Time kept clear after each session, so two never run back to back. |
| Notice | How soon a session can start from now, in hours. |
| Open ahead | How many days ahead people can book. |
| Changes until | How many hours before the start the booker can still move or cancel it. |
| Reminders | Up to three emails before each session: 15 or 30 minutes, 1 or 2 hours, a day, 2 days or a week before. A new session starts with a day and an hour before. Untick them all to send none. |
| Remind me too | You get the same reminders, at the **Email to** address in **Hours**, with the booker's email and note. |
| On the booking page | Turn it off to hide the session without deleting it. |

Times are offered every 30 minutes inside your hours, or as often as the session's length when it's shorter than that.

A session can't be deleted while it has bookings to come. Turn **On the booking page** off instead, and delete it once they're done.

## How people book

Your sessions are listed at `/book`, and each has its own page at `/book/<address>`. Link to them from your site's header, a page or an email.

1. They choose a day, then a time. Times show in their browser's time zone, and they can pick another from the list.
2. They give their name and email, and a note if they want to share anything beforehand.
3. A free session is booked at once. A paid one holds the time for 15 minutes while they pay with Stripe's form, without leaving the page.

They land on their booking's page: when it is, in their time and yours, with **Join the call**, a **Calendar file** and a **Google Calendar** link. The confirmation email has the same, with the calendar file attached.

If someone else books a time first, even a second before, they're told plainly and choose another. Two people can never book the same time.

A paid session is booked once Stripe confirms the payment. If they leave without paying, the time opens to others again after 15 minutes.

## Sell packages of sessions

A package is several sessions of one type sold together at one price, such as five coaching calls for the price of four. The buyer pays once, then books each session when it suits them, with nothing more to pay.

Open **Admin → Bookings → Packages** and press **New package**.

| Field | What it does |
| --- | --- |
| Name | What people buy, such as "Five coaching calls". |
| Session | The type each session is, one with a price: a free session needs no package. Once someone has bought the package, this can't change: add a new package for another type. |
| Sessions | How many, up to 100. |
| Price | For all of them, paid once through your store's checkout. Needs Stripe connected. |
| Lasts, in days from purchase | Leave it empty and the sessions don't run out. A session booked before the end still happens. |
| On sale | Turn it off to stop selling it. People who bought it keep their sessions. |

Packages on sale are listed at `/book`, under your sessions. Buying one needs an account, so the sessions are kept somewhere: someone signed out is asked to sign in first. They pay with Stripe's form without leaving the page, and once Stripe confirms the payment they get an email saying how many sessions they have and until when.

To use one, they open the session's page while signed in. It says how many sessions they have left, and when they pick a time, booking from their package is already chosen, so there's no checkout. They can choose to pay instead. Their name and email are filled in from their account. **Account → Orders** shows each package they've bought, with the sessions left, until when, and **Book a session**. One paid by a method that takes a few days, such as a bank debit, shows as being paid for until it clears.

- **Cancelling** a session booked from a package, by its link or from the **Bookings** tab, gives the session back to the package, as long as the package hasn't run out.
- **Moving** it keeps the same session.
- **Refunding** the package's order in full cancels the sessions not yet booked. Sessions already booked stay booked: cancel them from the **Bookings** tab if they should go too.

Press a package to see who bought it, with how many sessions each has booked and has left, until when, and the order. **+** adds a session to someone's package and **−** takes one off, such as a goodwill session or one taken back after a no-show. Each change is in **Admin → Audit**. A package that has run out can't be changed.

A package someone has bought, or started to buy, can't be deleted: turn **On sale** off instead. A session type can't be deleted, or made free, while a package sells it.

## Moving and cancelling

The link in every booking email opens the booking's page. Until the time set in **Changes until**, the booker can:

- **Move it** to another open time. They get an email with the new time and a calendar file that updates the event in their calendar.
- **Cancel it**. The time opens to others. A paid booking is refunded in full to the card they paid with.

After that time, the page says to reply to the confirmation email instead.

## Reminders

Before each session, the booker gets the reminders its type has: when it is in their time zone, how soon it starts, the meeting link, and a link to their booking's page to move or cancel it while they still can. With **Remind me too** on, you get them as well, in your time zone.

Each reminder goes once. A moved booking gets reminders for its new time, and none for its old one. A cancelled booking gets none. A reminder whose time had already passed when the session was booked isn't sent, so someone booking for this afternoon gets their confirmation, not a day-before reminder too.

Each reminder's wording is under **Admin → Emails**, as **Booking reminder**.

You can cancel any booking still to come from the **Bookings** tab: press **Cancel** on its row. The booker gets an email, and a paid booking is refunded in full.

The refund includes any tax added at checkout, and the cancellation emails go once Stripe has answered. If Stripe doesn't answer, the booker's email says their refund is on its way and it's asked for again every 10 minutes for up to a day. If Stripe turns it down, it isn't asked for again: you get an email with a link to the order, to refund it yourself from **Admin → Store → Orders**.

## Paid sessions and your store

A paid session is sold through your store's checkout, so its orders show in **Admin → Store → Orders** and in your Stripe dashboard like any other. The buyer also gets the store's order email.

You don't manage the session's product in the store: it isn't in your shop, carts or bundles, and its price is set on the session in **Admin → Bookings**. Refunding the order in full, in Stripe or in **Admin → Store → Orders**, cancels the booking and emails the booker.

If Stripe isn't connected, a paid session shows **Needs Stripe** in the Types tab, and its page says it can't be paid for just now.

## The demo

The read-only demo account sees **Admin → Bookings** with real bookers' names as initials and their emails masked, and can't change anything. It sees your packages and who bought them the same way: buyers as initials, emails masked, and every button off. It sees whether a calendar is connected and its busy times, but not its address or even its site.

## Agents

An agent connected to your site can list your bookings and read one (including whether a package paid for it), list your session types and packages with who bought them, and read your hours, days off, calendar and open times. It can also cancel a booking, but that's off until you turn it on in **Admin → Agents**, and even then every cancellation waits for an admin to approve it. Approved, it's cancelled as if you'd pressed **Cancel**: the booker is emailed and a paid booking refunded in full.
