---
title: Automations
summary: Get a weekly report of how the site did, a note whenever someone publishes and a weekly site audit of broken links, missing alt text and stale pages, by email, in Slack or at a webhook, and see what every run sent.
section: Operate
covers-features: automations
covers-screens: /admin/automations
covers-tools: get_site_audit
sources: apps/server/src/modules/automations/**, packages/contracts/src/automations.ts, apps/web/src/features/admin/automations.tsx, apps/web/src/features/admin/site-audit.tsx
---

Admin → Automations has ready-made recipes you switch on, point at the places you want them sent, and test. Each one is off until you turn it on. Only admins can change them; viewers can look.

::video{demo="automations" title="Automations"}

## The recipes

| Recipe | When it runs | What it sends |
| --- | --- | --- |
| Weekly report | Once a week, on the day and hour you pick (Monday at 08:00 UTC unless you change it) | Visitors, your top 5 pages, form answers, sign-ups and revenue for the last 7 days, each against the 7 days before |
| Publish notification | Within a minute of a publish | Who published which page, the header or the footer, with a link to it |
| Site audit | Once a week, on the day and hour you pick, or whenever you press Run now | Broken links (on your site and to other sites), images without alt text, missing or long descriptions and slow pages on the live site, and the pages nobody has changed in a while |

The weekly report covers the last 7 whole days in UTC, ending the day before it's sent. The page shows the numbers it would send right now, so you know what to expect. A change of "New" means the week before had none. Revenue is what paid invoices brought in, less tax, before refunds, in each currency you charge in. It counts invoices paid from the day automations arrived, so it starts at zero.

Publishes in the same minute go as one message, and a page published twice shows once with "2 times". Links go to the live page; the header and footer link to your home page.

## The site audit

The site audit reads everything visitors can see: every published page and translation, your answers and their translations, and the header, footer (in each language you offer), not-found page and overlays. It looks for:

- **Broken links**: a link to an address with no page, to a page that isn't published, or to an overlay that isn't live, whether it opens on the same page or on another (`/pricing#overlay-newsletter`). A link that one of your redirects catches lands; redirects match capitals exactly, as the site does, so `/Old-Page` and `/old-page` are different addresses. Links to your docs (`/docs/…`) need a doc that exists; links to files in Admin → Media need the file, and it must be public; referral links (`/r/…`) need an approved affiliate with that code or short link, or visitors land on the home page instead.
- **Links to other sites that are broken**: each address is visited once per run, the way a browser would open it but without your cookies, and one that answers "not found" (404 or 410) is a broken link. Redirects count as landing.
- **Links to other sites that couldn't be reached**: one that didn't answer within 5 seconds, refused the connection, has an invalid security certificate or answered with an error is listed apart under **Couldn't reach**, as it may be the other site's bad day: open it to see. Addresses that don't lead to a public site (on a private network, say) are never visited and are listed here too.
- **Anchors that land nowhere**: a link like `#pricing` with nothing on the page by that name, or `/about#team` when the About page has no "team". A `#` link in the header, footer or an overlay is checked on every page it shows on, and the problem says on how many it misses ("2 of the 14 pages it's shown on"). Each one says how to fix it: link to a heading in an Article block (`## Getting started` is `#getting-started`) or to an FAQ list's Anchor id, set in its Style panel; when the target is on another page, put that page in the link (`/about#team`).
- **Images without alt text**, which screen readers can't describe. An image block with no alt of its own is fine when its file has alt text in Admin → Media: the site shows that. Images in article text show only their own alt. Background images and video posters are decorative and don't count.
- **Descriptions**: a page with no meta description, or one over 160 characters, where search results cut it off. Pages behind a password and pages hidden from search engines don't need one.
- **Slow pages**: pages whose real visitors had a poor loading time, responsiveness or layout shift over the last 28 days, as Admin → Analytics shows under Speed. A page needs at least 50 speed readings from real visitors before it can count as slow, and it's listed once, with each number that's poor.
- **Pages that couldn't be checked**: if a page's published copy can't be read, it's listed so you can open it and publish it again, and the rest of the site is still checked.
- **Pages to refresh**: published pages nobody has changed in 6 months. Pick another span (from 30 days to 2 years) under the recipe. Prices, dates, names and screenshots go stale, so these are worth a read.

Press **Run now** to check the site straight away. It takes a few seconds on most sites, and up to a few minutes when they link to many other sites; it shows how far it has got and who started it. Only one audit runs at a time: if another admin, or the weekly run, has already started one, Run now says who and shows its progress. What it finds is grouped by page, in plain words, with the block it's in as the editor's Layers panel names it and a few words of its text. **Open in editor** goes straight to the block on the page (or the translation), selected and scrolled into view, at a width that shows it: a block hidden on desktop opens at phone width. The counts at the top filter the list, and the filter is in the address so you can share it. When there's nothing to fix, the page says so.

Run now, and the weekly run when the recipe is on, also sends to the channels that are on: the counts, the pages with the most problems and the pages to refresh, with a link back to the full list.

A run checks the first 300 addresses on other sites, four at a time. When there are more, or the run's time runs short, the page and the messages say how many weren't checked and why.

Connected agents can read the latest audit with the `get_site_audit` tool and propose fixes, typos included, for an admin to accept. See [Agents and the API](/docs/agents-and-the-api).

## Where it sends

Turn on any of three channels for each recipe. Switching one off keeps its choice for next time.

- **Email** goes to the admins you tick, in the notice email. If email isn't set up on the server, the page says what's missing and runs skip email until it is.
- **Slack** posts to the channel you saved in [Admin → Alerts](/docs/the-admin-panel). If that's a plain webhook rather than Slack, it gets JSON.
- **Webhook** posts to one endpoint from Admin → Integrations, signed with that endpoint's secret the same way as [every other webhook](/docs/connect-forms). Its `type` is `automation.weekly_report`, `automation.pages_published` or `automation.site_audit` (with the full audit).

**Send a test now** runs the recipe straight away on the channels that are on, marked as a test, and shows what each channel did. The publish test uses your latest publish, or a sample page if nothing has been published yet. The site audit has Run now instead, which is a real run.

## The run log

Each recipe lists its runs, newest first: when, whether it was scheduled, a publish, a test or a Run now (and who sent it), a one-line summary and a status. Open a run to see each channel's result (sent, failed with the reason, or skipped with why) and exactly what went out. The last 200 runs of each recipe are kept.

Each send is tried once. If a channel fails, fix what the run log says and send a test.

## Good to know

- Turning the weekly report on never sends last week's report late: the first one goes at the next time you picked. A report more than a day late (say the server was down) is skipped, and two reports are never sent within four days, even if you move the day.
- Turning the publish notification on never sends publishes from before.
- The site audit follows the same schedule rules: it never runs late for a week before you turned it on.
- If an audit stops before it finishes, nothing is sent, and the page says so with the time. Run it again. An audit stops after 10 minutes, and one that stops answering (say the server restarted mid-run) is marked as stopped after 15.
- Connected agents get the first 25 pages and 150 problems of the latest audit, with counts of the rest.
- Changing a recipe, sending a test and pressing Run now are recorded in the [audit log](/docs/the-admin-panel), like other admin changes.
