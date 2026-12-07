---
title: Members' home
summary: Give each signed-in member their own page on your site, at /home, with where they left off, their courses, downloads, orders, plan, newsletter choices and profile, designed once in the page editor and where a sign-in from your site lands.
section: Your site
covers-features: members-home
covers-screens: /admin/site/members
covers-settings: members-home
covers-api: Members
sources: packages/contracts/src/members-home.ts, packages/contracts/src/members-site.ts, apps/server/src/modules/members/**, apps/web/src/features/members/**, apps/web/src/features/admin/site-members.tsx
---

Members' home is each member's own page on your site. When someone signs in from one of your pages, they land there and see only their own things, in your site's look: the course they were taking, what they bought, their plan and their profile. Nobody has to find their way into an app to pick up where they left off.

::video{demo="members-home" title="Members' home"}

## What members see

Members open `/home` (you can change the address in **Admin → Site settings → Members' home**). Each section shows only once it has something in it:

- **Continue**: their most recent unfinished course, with the lesson and "Resume at 4:12" where its video stopped. On a phone it's the first thing on the page;
- **Your courses**: the courses they've started, with lessons done, and under **Included in your plan** the ones their plan opens that they haven't started;
- **Downloads**: the files from their orders, each with a fresh link that works for seven days;
- **Membership**: their plan, what it includes and when it renews or ends. Owners and admins of the workspace get **Manage billing** and **Cancel membership**, which asks first. With no plan, the plans they can buy;
- **Orders**: their last ten orders, opened in place for the items, totals and tracking; an order on a payment plan with a payment due says **Payment due**, with **Pay it now**;
- **Reviews**: what they're asked to review (something they bought, a course they finished, your community), with **Write a review** and **Not now**, and the reviews they've written; see [Verified reviews](/docs/verified-reviews);
- **Email**: their newsletter subscription, every issue or only some topics, and **Unsubscribe from everything**. Someone not on the list gets **Subscribe**;
- **Profile**: their photo, name, handle, bio, links, your [profile fields](/docs/the-community#joining) and who sees them, with a page of their own at `/members/<handle>`, where other members of your community can **Message** them (see [The community](/docs/the-community#direct-messages)).

A new member with nothing yet sees **Start here** right under the welcome: up to three courses that are free or free with an email, the newsletter and up to three products. Once they can read a space in the [community](/docs/the-community), the welcome links to it. A signed-out visitor sees a Sign in button that comes back to the page.

## Design it

Members' home is a page in **Admin → Pages**, badged Members. Edit it like any page: move, restyle or remove its sections, or add your own blocks around them. In the editor each section shows sample content, so you can see the whole design without a member's data. It can't be deleted.

Members' home is ready once that page is published. Until then, sign-ins land in the app, and `/home` shows what it showed before.

## Choose where sign-ins land

In **Admin → Site settings → Members' home**:

1. Change its address if you like: `/home` by default, one to three parts like a page's. An address a page already uses is refused.
2. Choose where a sign-in from your site lands: **Members' home** (the default), **The app** or **The page they came from**.

A sign-in that was sent somewhere, from a locked lesson, a paywall or the basket, always goes back there. Admins and the read-only demo always open the app. A new account made from the community's join button goes straight into the community, and sets up the app only if they open it.

## Privacy

Each member's home is drawn on the server for them and never cached for anyone else, so one member never sees another's. It's never in search engines, your sitemap or your llms files. Profiles are members-only by default; a member can make theirs public or hidden. A members-only page opens to the members of your community: anyone signed in, or, when you [approve new members first](/docs/the-community#joining), only the people you've let in, and never to someone you've banned from it. The member always sees their own, and you and your moderators see every one.

See [Courses](/docs/courses), [The store](/docs/the-store) and [The newsletter](/docs/the-newsletter) for the parts each section shows.
