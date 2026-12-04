---
title: Coming soon and maintenance mode
summary: Show visitors a coming soon page with a waitlist before you launch, or a maintenance page while you work, and keep seeing the real site yourself.
section: Your site
covers-features: site-status
covers-screens: /admin/site/status
covers-tools: get_site_status, set_site_status
covers-api: Site status
sources: apps/server/src/modules/site-status/**, packages/contracts/src/site-status.ts, apps/web/src/features/site-status/**, apps/web/src/features/admin/site-status.tsx, apps/web/src/features/site/blocks/site-status.tsx
---

One switch in **Admin → Site settings → Site status** puts the whole public site behind one of two pages: **Coming soon**, with a waitlist and a countdown to your launch, or **Maintenance**, with the time you'll be back. You design both in the page editor, and you keep seeing the real site while visitors see the page.

::video{demo="site-status" title="Coming soon and maintenance mode"}

## Switch the site's status

Open **Site settings → Site status** and choose one of three:

- **Live.** Everyone sees your site.
- **Coming soon.** Visitors see the coming soon page at every address, until you launch.
- **Maintenance.** Visitors see the maintenance page at every address, until you go live again.

Click **Switch to coming soon** or **Switch to maintenance**. Taking a live site off asks you to confirm first. The change shows on the next page anyone loads. To launch, choose **Live** and click **Go live**.

While the site isn't live, a bar across the admin panel says so, with **See what visitors see** and **Change status**. On the site itself, a small note at the bottom of the screen does the same.

### A launch time

With coming soon chosen, pick a **Launch time** and save. The coming soon page counts down to it, and at that time the site goes live by itself, even if nobody is signed in. Visitors with the page open are moved onto the site within about a minute. Leave the time empty to launch by hand.

### A back-by time

With maintenance chosen, pick **Back by** to tell visitors when to return. Search engines are told the same, so they try again then instead of thinking the site has gone. Without a time, they're asked to try again in an hour. Maintenance never ends by itself: go live when you're done. Visitors with the page open are moved onto the site within a minute of that.

Times are on your site's clock: the time zone in **Site settings → General**, shown next to each time. The coming soon and maintenance pages show them on the same clock, and if you're somewhere else, the card also says what the time is where you are.

## Design the two pages

Both pages are in **Admin → Pages**, marked **Site status**. Open one in the editor and change anything: the name at the top, the heading and text, the button, the consent line and the social links. Publish to put your changes live, as with any page. They're shown without your site's header and footer, and they can't be deleted, only edited. If one is unpublished, visitors see the starter's version instead of an error.

The coming soon page's waitlist adds people to **Admin → Audience** like any other sign-up, tagged `waitlist`. Each one confirms their address from an email before you can send them anything, and the consent line is kept with the sign-up.

Overlays, A/B tests and audiences never run on these pages.

## Who still sees the real site

- **You and other admins**, signed in, see the real site at every address, so you can keep editing and checking pages. Add `?view=visitor` to any address, or use **See what visitors see**, to look at it as a visitor would. Team members with view-only access see what visitors see; send them a preview link if they need the real site.
- **Anyone with a preview link.** Under **Who sees the real site**, click **Create preview link** and send it to a client or a tester. It lets their browser see the real site for 7 days, without an account. The link is shown once, so copy it before you leave the page. Revoke it there to turn it off straight away. You can have 20 at once.

## What stays open

These carry on as they are, whatever the site's status:

- your app, sign-in, account pages and the API, so customers can still sign in and pay;
- legal pages: anything under `/legal`, and pages at `/privacy`, `/terms`, `/cookies` and the like;
- pages you keep open: in the editor, turn on **Keep open when the site isn't live** in the page's settings. A pricing page to share before launch, say. It takes effect at once.

The card lists every page that stays open.

## What search engines see

- In **coming soon**, your home page shows the coming soon page and may be listed, so people searching for you find it. Every other address is marked not to be listed, and your sitemap lists only the home page.
- In **maintenance**, every address answers with the "back soon" status search engines expect, and the time to come back. Your sitemap and robots.txt stay as they are, so nothing is dropped from search.

Links to your site shared while it isn't live show your site's share image (Site settings), never a page's, and your answers and changelog feeds are hidden until you go live.

No page is kept in any cache while the site isn't live, so going live shows the real site straight away.

Search engines only see the switch when your server renders pages. If it doesn't, Site status warns you: visitors still see the page, but search engines get an ordinary page, without the signals that ask them to wait.

## What it doesn't hide

Coming soon isn't a password. It hides your pages, but the API, your answers and site search carry on answering, so services and agents that use them keep working. To keep a page private before launch, give it a password as well, in the page's settings in the editor: see [Edit pages in place](/docs/edit-pages-in-place).

## For agents

Agents connected to the site can read the status with `get_site_status`. Owners and admins can ask one to switch it with `set_site_status`; every change is in the audit log, as is every preview link made or revoked. See [Agents and the API](/docs/agents-and-the-api).
