---
title: Bookings
summary: Sell one-to-one sessions from your own hours. People pick a time in their own time zone and book it, free or paid through your store's checkout. Nobody can book a time someone else has, and they can move or cancel by the link in their email.
section: Billing
covers-screens: /admin/bookings
covers-api: Bookings
sources: apps/server/src/modules/bookings/**, packages/contracts/src/bookings.ts, packages/db/src/schema/bookings.ts, apps/web/src/features/bookings/**, packages/emails/src/templates/booking.tsx
---

Bookings let people book a session with you: an intro call, a paid hour of advice, a review of their work. You say when you're free and what each session is. They pick a time on your site, in their own time zone, and pay if it isn't free. Both of you get an email, with a calendar file and the meeting link.

Everything is in **Admin → Bookings**, which has three tabs: **Bookings**, **Types** and **Hours**.

## Set your hours

Open **Admin → Bookings → Hours**.

- **Time zone.** Your hours and days off are in this zone. Bookers see times in theirs, so a 09:00 start in London reads 04:00 to someone in New York.
- **Days.** Tick the days you take sessions and set the hours. A day can have more than one stretch, such as 09:00 to 12:00 and 14:00 to 17:00. A new site starts with Monday to Friday, 09:00 to 17:00.
- **Email to.** Who hears of each booking, move and cancellation, with the booker's email and their note. Leave it blank if nobody needs telling.

Press **Save**. The booking pages show the new hours straight away.

Under **Time off**, add the days you're away: a single day, or from one day until another. Those days offer no times. Bookings already made on them stay; cancel them yourself if you need to.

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

## Moving and cancelling

The link in every booking email opens the booking's page. Until the time set in **Changes until**, the booker can:

- **Move it** to another open time. They get an email with the new time and a calendar file that updates the event in their calendar.
- **Cancel it**. The time opens to others. A paid booking is refunded in full to the card they paid with.

After that time, the page says to reply to the confirmation email instead.

You can cancel any booking still to come from the **Bookings** tab: press **Cancel** on its row. The booker gets an email, and a paid booking is refunded in full.

The refund includes any tax added at checkout, and the cancellation emails go once Stripe has answered. If Stripe doesn't answer, the booker's email says their refund is on its way and it's asked for again every 10 minutes for up to a day. If Stripe turns it down, it isn't asked for again: you get an email with a link to the order, to refund it yourself from **Admin → Store → Orders**.

## Paid sessions and your store

A paid session is sold through your store's checkout, so its orders show in **Admin → Store → Orders** and in your Stripe dashboard like any other. The buyer also gets the store's order email.

You don't manage the session's product in the store: it isn't in your shop, carts or bundles, and its price is set on the session in **Admin → Bookings**. Refunding the order in full, in Stripe or in **Admin → Store → Orders**, cancels the booking and emails the booker.

If Stripe isn't connected, a paid session shows **Needs Stripe** in the Types tab, and its page says it can't be paid for just now.

## The demo

The read-only demo account sees **Admin → Bookings** with real bookers' names as initials and their emails masked, and can't change anything.
