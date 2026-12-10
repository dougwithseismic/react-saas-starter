---
title: Short links and QR codes
summary: Make a short link and a QR code for any page, post, product, course or address, or press Share on the thing itself, change where it goes whenever you like without reprinting anything, send phones to their app store, split people between pages until one wins, open one variant of a page's A/B test, and see the clicks, scans, sign-ups and revenue each one brings in.
section: Growth
covers-screens: /admin/links, /admin/links/$linkId, /admin/links/$linkId/stats
covers-api: Short links, Short links admin
covers-tools: list_links, get_link_stats, create_link, set_link_destination, get_link_qr_code
covers-env: RAILWAY_API_TOKEN, RAILWAY_WEB_SERVICE_ID, RAILWAY_PROJECT_ID, RAILWAY_ENVIRONMENT_ID
sources: apps/server/src/modules/links/**, apps/server/src/modules/agent-tools/link-tools.ts, packages/contracts/src/links.ts, packages/contracts/src/link-csv.ts, packages/contracts/src/link-domains.ts, packages/contracts/src/link-switch.ts, packages/db/src/schema/links.ts, apps/web/src/features/links/**, apps/web/src/features/admin/links-report.tsx, deploy/Caddyfile
---

A short link is an address on your own domain, like `yoursite.com/go/spring-menu`, that sends people wherever you choose. Each one has a QR code. Print it on a table card, a flyer or a slide, and change where it goes later: the printed code keeps working, because it holds the short link, not the page.

You make and manage them in **Admin → Links**, under Growth.

## Make a link

Press **New link**, choose where it goes and press **Make link**.

- **Where it goes.** Pick a page, post, product or course from the list, or paste any address. A page of your site can be typed as its path, like `/pricing`.
- **Short link.** The part after `/go/`: letters, digits and hyphens. Leave it blank for a random one. Once someone has used the link, it can't change, so printed codes never break.
- **Name.** Only you see it, in the list and the stats.

The link opens straight away, ready to edit.

## Share from where you work

Pages and posts have a **Share** button in the editor's top bar, and products, courses and events have one in their header. The first press makes a short link for it, named after it, with its address as the link (`/go/spring-menu`) when that's free and as the campaign tag. Every press after that shows the same link.

The dialog has the QR code, the short link with **Copy** (and **Share…** on a phone), downloads of the code as SVG, PNG or a print sheet, and **Edit link** for everything else.

A link made with Share follows what it was made for: change the page's address, or move a product onto a page of its own, and the link goes to the new address by itself. Send the link somewhere else and it stops following.

Events get the button once they're public with an address of their own. A space's event is shared in its space.

## Make many at once

Press **Import** in Admin → Links and choose a CSV file, or paste its rows. Start with a header row naming the columns:

| Column | |
| --- | --- |
| **Destination** | Needed. A path on your site (`/menu`) or an `https://` address. A column called URL or Long URL works too. |
| **Key** | The part after `/go/`. Leave it blank for a random one. |
| **Title** | The link's name. |
| **Tags** | Separate several with commas, semicolons or `\|`. |
| **UTM source**, **UTM medium**, **UTM campaign**, **UTM term**, **UTM content** | Tags added to the address people land on. |

The dialog counts the links as you paste and lists any row that can't be one, with its line and why. Press **Import** and up to 1,000 links are made at once. A key another link already has is listed too, and that row is skipped. **Template** downloads a file with just the header row.

## Move from Bitly, Rebrandly, Short.io or Dub

Bring your links with you. In **Import**, choose the CSV your old tool exports and it's read as it is: each link's destination, title and tags, and its old short link. Or press **With an API key**, pick the tool and paste a key from its settings: your links are read into the box (up to 1,000 at a time), ready to check and import. The key is used for that one read and isn't kept.

Each link keeps its old key where it can, so `bit.ly/spring-menu` becomes `/go/spring-menu` here. A key that's taken here, or used twice in the file, gets a new one, and the dialog says how many. A destination starting `http://` opens over `https://`. The link's page shows where it came from.

Whether the old addresses keep working depends on whose domain they're on, and the dialog says so for each domain in the file:

- **Links on bit.ly, rebrand.ly, short.gy, dub.sh or another shared domain can't keep working after the move.** That domain belongs to the old tool, so those addresses keep going wherever it sends them, and printed codes holding them do too. Share the new addresses from now on.
- **Links on your own branded domain can.** Make that domain your short domain here (below) and point its DNS at this site: the old addresses, keys and all, open the same links. Codes already printed with them keep working.

## Your own short domain

Links can use a domain of your own, like `go.yoursite.com/spring-menu`, instead of `yoursite.com/go/spring-menu`. Press **Short domain** above the list, type the domain and save. It's waiting until it reaches this site:

1. If you deployed to Railway and the server has `RAILWAY_API_TOKEN` and `RAILWAY_WEB_SERVICE_ID` set, the domain is added to your web service for you. Otherwise add it there yourself: on Railway, the `web` service, **Settings**, **Networking**, **Custom domain**.
2. Add the DNS record the dialog shows at your domain's DNS provider. If your host shows a different record, use the host's.
3. Press **Check again**. Once `https://` on the domain answers as this site it's **Live**.

From then on new links, copies, QR codes, print sheets and share cards use the short domain. On it, `/<key>` opens the link, and an affiliate's referral key opens their link with their attribution, the same as `/r/`. Addresses with `/go/` on your site keep working, so codes printed before still open. **Remove** goes back to `/go/`; codes printed with the domain stop working once its DNS record goes.

On Railway, set `SHORT_HOST` to the domain on the `web` service too, so the web build's own files (like `/favicon.ico`) never answer there. Railway sets `RAILWAY_PROJECT_ID` and `RAILWAY_ENVIRONMENT_ID` on every service; `RAILWAY_API_TOKEN` is an account or team token from your Railway account settings, and `RAILWAY_WEB_SERVICE_ID` is the `web` service's id from its settings.

## Export your links

**Export** downloads every link, live and archived, as a CSV: the same columns the import reads, then each link's short link, its clicks, scans and revenue over the last 30 days, its clicks and scans ever, whether it goes somewhere broken, whether it's archived and the day it was made. Edit the file and import it again to make more like them.

## Change where it goes

Pick a new destination and press **Save** (or ⌘S). Everyone who follows the link or scans the code from then on lands on the new page. Changing where it goes never changes the printed code.

- **UTM tags.** Source, medium, campaign, term and content, added to the address people land on. **People land on** shows the full address as you type. On your own site, the tags you leave empty are filled in for you (source `link` or `qr`, medium `short-link` or `qr`, the campaign as the link's key) so Analytics shows where each visit came from. An address elsewhere gets only the tags you set.
- **Tags.** Group links ("Print", "Spring") and filter the list by them.

### History

Every change of where a link goes is kept, with who made it and when. Press **Restore** on any of them to send people there again.

### Scheduled changes

Send a link somewhere new at a set time: a lunch menu that becomes the dinner menu at 5pm, a sale page that starts on Friday. Pick the time and the destination and press **Schedule**. The change happens within a minute of that time, and shows in the history. Remove one before it happens with its bin.

### Expiry

Turn on **Stop sending people to its page** to end a link on a date, after a number of clicks and scans, or both. After that it goes to the page you choose under **Then it goes to**, or your home page.

### Share card

What Facebook, X, LinkedIn, Slack, WhatsApp and other apps show when someone pastes the link: a title, a description and an image. Leave a field empty to use the destination's own; for a page of your site, that's its title, description and share image. The card beside the fields is how it will look.

Search engines aren't shown the card: they're sent on to the page like everyone else.

### Variant

When a link goes to a page with an A/B test on it, a **Variant** field appears under the destination.

- **Whatever the test shows** (the default): each person sees the variant the test picks, and counts in the test like anyone else. The test's results show how the link's people did.
- **A variant**, like **B · Shorter headline**: everyone the link sends sees that variant. They're left out of the test's results, so a QR code on a poster can't skew it, and the test shows them apart under **Pinned by links**. Their sign-ups and purchases still count for the link and the site.

Someone who already saw the test keeps the variant they saw. A test that hasn't started, or is paused, shows them the page as everyone sees it. Send the link to another page and the variant is cleared.

Device destinations, each destination in a rotation, scheduled changes and the **Share** dialog have the same field.

When the test ends, the link opens the page as published. It's marked **Variant ended** in the list and on its page until you pick another variant or **Whatever the test shows**.

To give every variant its own link at once, open the test in **Admin → Experiments** and choose **Make links** under **Links for each variant**. Each link is named after the page and its variant, like `/go/pricing-b`, and shows its QR code and numbers there (see [A/B and bandit tests](/docs/ab-and-bandit-tests)).

### Devices

Send iPhones and iPads, Android phones and computers somewhere of their own: the App Store, Google Play and your web page, from one link and one QR code. Leave one empty and that device goes where the link goes. Other phones always do.

### Rotation

Turn on **Split people between destinations** to send people to up to five pages or addresses. The link's own destination is A; add B to E and give each a weight. Each person keeps going to the same one.

- **Keep the weights** splits people as you set it until you change it.
- **Shift to the best** keeps your weights until every destination has had 100 people, then sends more people to the one doing best, and keeps checking.
- **Best is the one with the most** people reaching a goal (any events you choose, like signing up or buying, as in Experiments) or revenue per person.

The results show each destination's visitors, how many reached the goal (or revenue per visitor), its chance of being best and its share of new people now. Press **Send everyone** on one to make it where the link goes and stop rotating; the change shows in the history, so you can put it back. Turn on **Send everyone to the winner once one is clearly best** and it happens by itself once one is 95% likely to be best.

### Archive

Archive a link to take it out of the list. It keeps working for anyone who has it; find it under **Archived** and unarchive it whenever you like.

## Design the QR code

Each link's page has a QR designer with a live preview.

- **Colour.** Your site's ink colour, or one you pick. **Background** is white unless you change it.
- **Modules and corners.** Square, rounded or dots; square, rounded or circle corners.
- **In the middle.** Nothing, your site's mark (its app icon, else its favicon) or an image from your media library. A code with something in the middle uses the strongest error correction, so it still scans.
- **Frame.** A call to action under the code, like "Scan to book".

Every design is checked before it's saved: the colours must contrast enough and a phone must be able to read the code back. A design that won't scan says why, and isn't saved.

### Download

- **SVG**, for designers and print shops.
- **PNG** at 512, 1024 or 2048 pixels.
- **Print sheet** at A6, A5 or A4: a PDF with the code centred and the short link under it, at 300 dpi.

Downloads are the saved design. While you have unsaved changes, save first to download them.

The **Grid** view of Admin → Links shows every link as its QR code.

## See what each link brings in

The list shows each link's last 30 days: clicks, scans and revenue. Press **Stats** on a link for more, over 7 days, 30 days, 12 months or all time:

- clicks and scans each day (or month), and the share that came from the QR code;
- how many different visitors;
- sign-ups, subscriptions and orders (products, courses and tickets), and the revenue they brought in;
- the top referrers, countries, devices, systems and browsers;
- for a page with an A/B test, the people the link brought into the test by variant, how many reached its goal, and whether the link opens one variant.

A sign-up, subscription or order counts for the link someone followed last, within 30 days before it. Revenue is what they paid, less refunds.

**Admin → Analytics → Links** puts the links side by side: the most followed, and the ones that brought in the most.

### What isn't counted

Bots and link previews (a link pasted into Slack or iMessage, say) are sent on but not counted. Neither are you and your admins when signed in, or anyone you're impersonating. A visitor who hasn't accepted your cookie banner is counted once a day, without a cookie.

## Affiliates' links

Each approved affiliate's referral links are in Admin → Links too, marked **Affiliate**: their main link (`/r/<code>`) and every named link they've made. **Whose links**, above the list, shows all links, only your own short links, or only affiliates'. Search finds an affiliate's links by their name.

An affiliate's link has the same numbers as any link (clicks, scans, sign-ups, orders and revenue), its stats page, and a QR code to download, which opens their link with their attribution. It's read-only here: where it goes is set as before, by the affiliate for a named link and by their group's landing page for the main link. The link's page links to the affiliate in **Admin → Affiliates**. When an affiliate is paused or a named link deleted, the link moves to **Archived** with its numbers, and comes back if they're approved again.

`/r/` works exactly as it did: the referral cookie, attribution and commissions don't change. The export holds your own links only.

## Broken links

Once a day, every live link's destination is checked. A page of your site must be published; an address elsewhere must answer. A link that goes somewhere broken is flagged in the list and on its page, raises the **A short link is broken** alert (route it to Slack in **Admin → Alerts**) and is listed in the weekly report email. A link whose variant's test has ended raises the same alert, once.

## Agents and the API

Connected agents can work with your links too. `list_links` lists them with their numbers, `get_link_stats` reads one link's stats, and `get_link_qr_code` returns its QR code as an image. With the writing tools switched on in Admin → Agent tools, `create_link` makes a link and `set_link_destination` sends one somewhere new, now or at a time you choose; both take a `variant` (like `b`) to open one variant of the page's test. Each change is in the audit log as yours. Every screen here also has an API route, listed under "Short links admin" in the API reference. See [Agents and the API](/docs/agents-and-the-api).

## Who can do what

Admins make and change links, make them with Share and import them, and set the short domain. Viewers, like the public demo's account, can open every link, its QR code, its stats and its rotation's results, see a thing's link in its Share dialog, see the short domain and export the list, but can't make or change anything. Of affiliates' links, the demo's account sees only the sample affiliate's.

A link's key can't be one an affiliate's referral link already uses, and the other way round.

An address that isn't a link shows a "This link doesn't go anywhere" page.
