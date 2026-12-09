---
title: A/B and bandit tests
summary: How to run split and multi-armed bandit tests on site pages, choose a goal, read the results, apply the winner and keep showing it to the audiences it won, with no deploy or third-party script.
section: Growth
covers-features: ab-tests, personalisation
covers-screens: /admin/experiments, /admin/experiments/new, /admin/experiments/$experimentId, /admin/experiments/$experimentId/compare, /admin/site/countries, /admin/experiments/$experimentId/variants/$variantId/edit
covers-tools: get_experiments_dashboard
covers-api: Experiments
sources: apps/server/src/modules/experiments/**, apps/server/src/modules/personalisation/**, packages/contracts/src/experiment*.ts, apps/web/src/features/experiments/**, apps/web/src/features/admin/experiment*.tsx, apps/web/src/features/admin/site-country.tsx
---

You can test what converts on the marketing site without a deploy or a third-party script. Pick a published page and a goal, build each variant in the page editor, and start the test. Each visitor sees one variant, always the same one. When the evidence is strong, the results page suggests a winner, and applying it writes the winner into the page's draft, ready to publish.

::video{demo="ab-tests" title="A/B and bandit tests"}

## Start a test

1. Open Admin → Experiments and click **New experiment**.
2. Optionally start from a template. There are three tests worth running first: a new hero headline, a new label on the main button, or the pricing page's middle plan highlighted as "Most popular". The template writes Variant B for you.
3. Choose the page, what changes and the goal.
4. Choose the traffic: a fixed split or a multi-armed bandit.
5. Build each variant, publish the page, then click **Start test**.

The New experiment page estimates how many visitors the test needs, and how many days that takes, from the page's conversion rate for that goal over the last 28 days. Until 100 visitors have been measured, it starts from 3% and says why. You can overwrite either figure. A bandit usually needs fewer visitors than the estimate; a test with more variants needs more.

### Schedule it

A test can start and stop by itself. Under **Schedule**, on the New experiment page or on the test's page, set **Start** and **Stop** to **By hand** or **At a time**. A time starts at the next whole hour for the start, and two weeks after the start for the stop. Next to the stop are quick lengths of 7, 14 and 28 days, plus the number of days the sample needs when that's 180 or fewer. Both times must be in the future, and the stop must come after the start. Times are in your browser's time zone.

The server checks the schedule every five minutes. A test that can't start on time, because its page isn't published, say, starts as soon as it can. At its stop, the test pauses and asks you to pick a winner, and admins get the alert **A test reached its scheduled stop** (see [Webhooks and alerts](/docs/webhooks-and-alerts)). Once a test has started, only its stop can change.

## What can vary

| Kind | What varies | Where you build it |
| --- | --- | --- |
| The whole page | Each variant is its own copy of the page | The full editor, in variant mode, from each variant's **Edit page** button |
| One section | A **Split test** block holds one version of the section per variant | Inline on the page's canvas, one tab per variant |

A test starts as a draft with Control and Variant B at 50/50. You can add up to eight variants, and the weights must add up to 100. Each variant says in words what it changes from the page. If the page is edited after a variant was copied from it, the variant says so and can catch up while keeping its own edits. **Compare** shows two variants side by side at desktop or phone width.

Only one page test can run on a page at a time. Variants, goal and traffic can change only while the test is a draft.

### Build a page variant

In a whole-page test, every variant but Control has an **Edit page** button on the test's page. Control is the page itself, which you change in the page editor as usual. **Edit page** opens the full editor over the variant's own copy of the page, with the test's and the variant's names at the top.

- Change any block as you would on the page. The editor saves as you go, and saves only this variant's content: names and weights stay as you set them on the test's page.
- Page settings, history and publishing aren't here. **Preview** shows the variant as visitors will see it, and **Done** saves and takes you back to the test.
- It opens only while the test is a draft. Once the test has started, it says **Variants are locked while the test runs.**

### Test your course page

Every course's page at `/courses/<course>` is drawn from one design, the **Course** page, so a test on it runs on all your courses at once. Choose **Course**, marked "every course", in the page list. View page, the previews and Compare open it at one of your published courses, and the visitor estimate is measured there. **Enrolled in a course** makes a good goal: it counts the visitors who go on to start one.

## Goals

A goal is one to five events from the analytics registry, counted when any or all of them happen. Each can be narrowed to a page or a link address where the event allows it. Examples: a sign-up, a click on the pricing button, a visit to `/pricing`, a newsletter sign-up or a new paid subscription. Each visitor converts at most once per test, and only after they were assigned.

Visitors are assigned before the page renders, so the control never flashes. The assignment lives in a first-party cookie with no personal data. Bots get the control and aren't counted. Admins are never counted; they preview any variant by adding `?experiment=<id>&variant=<key>` to the page address.

## See a test on the page

Signed in as an admin, any page with a test on it (running, paused or still a draft, including a section test in the site header or footer) shows a bar at the bottom of the screen. It names the test and lists its variants; choose one and the page swaps to it in place. The address changes too, so a reload keeps it and you can send the link to a colleague who's an admin.

The blocks the variant changes are outlined for a moment and the first one scrolls into view. **Change 1/3** steps to the next one. On Control the bar outlines where the test makes its changes instead, so you can see what's being tested before you flip. With more than one test on the page, the arrows move between them.

With the bar focused, the left and right arrow keys move between variants and Escape goes back to what visitors see. Visitors never get the bar, and previewing never counts anyone.

## Split or bandit

- **Split** sends traffic at random by the weights you set. Use it when you want a clean comparison.
- **Bandit** splits by weight until every variant has 100 visitors, then sends more traffic to the variants doing best (Thompson sampling). Use it when you'd rather lose fewer conversions while the test runs.

## Read the results

The results page shows visitors, conversions, conversion rate with a 95% interval, uplift against the control, and each variant's chance to beat the control and to be best, day by day. **Download CSV** saves the daily numbers. Results refresh every 30 seconds while the test runs.

A winner is suggested once every variant taking traffic has at least 100 visitors and one of them has at least a 95% chance to be best. You still complete the test and choose the winner yourself; the dialog preselects the suggestion.

Admin → Experiments opens on a dashboard: tests running, visitors and conversions over 30 days, and a **Needs a decision** list.

| Flag | Means |
| --- | --- |
| Traffic split is off | A split test's visitors don't match its weights. Check for a broken variant. |
| Scheduled start didn't happen | A draft is still waiting 15 minutes after its start time, usually because its page isn't ready. |
| Ready to call | A winner is suggested. |
| Stopped on schedule | The test paused itself at its stop. Pick a winner. |
| No clear winner | Running 28 days or more without a suggested winner. |
| Idle draft | A draft unchanged for 14 days. |

Below it, **All tests** lists every test with what it needs in words. Filter it by **All**, **Running**, **Drafts**, **Paused** or **Completed**, each with its count; the filter is kept in the address, so a reload or a shared link opens the same list. On a phone the filter takes its own line and fits the screen.

### Short links and QR codes

A short link or QR code that goes to the test's page can leave the variant to the test or open one variant (see [Short links and QR codes](/docs/short-links-and-qr-codes)). Under **By audience**, choose **Link** to see each link's visitors and conversions by variant.

People sent by a link that opens one variant aren't in the test: they don't count in its visitors, conversions, chances or winner. **Pinned by links (not in the test)** lists them with the variant each link opens. Once they're more than a tenth of the test's visitors, the results say so, since the test has fewer people to judge by.

**Links for each variant**, on a running or paused page test, makes a short link and QR code for every variant in one click, or finds the ones you've already made. Put one on each flyer, poster or table card to see which works. Each shows its QR code with **SVG**, **PNG** and **Print sheet** downloads, its scans and clicks over the last 30 days, and the visitors and sign-ups it sent to its variant. A test on a product's page says why it has none.

A bandit can learn per link: set **Learn per** to **Link** and it finds the best variant for the people each short link or QR code sends, such as "Best for visitors from Table cards: Variant B". People who came another way learn from everyone.

## Finish a test

Pausing keeps showing returning visitors their variant and assigns nobody new. Completing records a winner, or none to keep the control. **Apply winner to page** copies the winning variant into the page's draft (for a section test, it replaces the Split test block with the winning version). Publish the page to make it live.

**Duplicate** makes a new draft with the same page, goal, traffic and variants, and none of the counts.

## Audiences and countries

::video{demo="personalisation" title="Audiences and personalisation"}

A variant can lose overall and still win with one group: phones, say, or visitors from search. Once a page test is complete, you can keep showing its winner to just that audience, and everyone else gets the page as published.

1. Open the finished test's results. Under **By audience**, choose **Device**, **Source** or **Country** in **Split results by**.
2. A group whose leader isn't the control, once every variant in it has at least 100 visitors, offers a button such as **Show Variant B to phones**.
3. Choose it. From the next page load, that audience gets the variant, with no test running.

The audiences are desktops, phones or tablets; search, social or direct visitors, or visitors from other sites; and countries. Device comes from the visitor's browser, and source from where they first came from.

Visitors get their version on the first load, with no flicker: the page waits for the answer before it shows, just as it does for a test. Bots and admins always get the page as published, so search engines index what you published and the editor edits it.

Each rule is listed under **Shown to audiences** in the page's details in Admin → Pages, and under its group on the results page. **Stop** it there, and that audience gets the published page on its next load. A newer rule for the same audience replaces the old one, a test running on the same page takes priority while it runs, and deleting the test keeps its rules.

### Show a variant to a country

The **Country** view lists the eight biggest countries with at least 2% of the visitors whose country is known, and adds the rest up as **Other countries**. Below it, **Show a variant to a country** picks any variant and any country, even one too small for the table, so a market you know is different needn't wait for traffic.

A bandit can learn per audience too: set **Learn per** to **Device**, **Source**, **Country** or **Link** and it finds the best variant for each one, such as "Best for phones: Variant B".

### Turn on countries

A visitor's country comes from a header your host adds to each request. There's no IP lookup. In **Admin → Site settings → Countries**, enter the **Country header** and choose **Save country header**:

| Host | Header |
| --- | --- |
| Cloudflare, with the domain proxied (the orange cloud) | `cf-ipcountry` |
| Vercel | `x-vercel-ip-country` |
| Amazon CloudFront | `cloudfront-viewer-country`, added to the origin request policy |
| Railway | None. Proxy your domain through Cloudflare and use `cf-ipcountry` |

The card checks your own request and says whether the header is working. Only name a header your proxy sets on every request, and behind Cloudflare keep the host's own address private, or visitors who reach it directly can choose their own country.

Until a header is named, nothing changes: countries aren't recorded and a country rule matches nobody. Visitors from before then show as **Not recorded**. A country is a hint, like device and source, so don't make it the only thing between a visitor and a price.

## Agents

An [agent connected to your site](/docs/agents-and-the-api) can read the experiments dashboard as an admin (`get_experiments_dashboard`). It gets every test with its page, status, visitors and conversions; its leader, or its winner once complete, with that variant's conversion rate, uplift and chance to be best; how close all its variants are to the 100 visitors each needs before a winner is suggested; and its flags from **Needs a decision**. With them come how many tests are in each state, and visitors and conversions per day over the last 30 days. It only reads. Drafting a test, starting, pausing or completing one, and reading one test's results are in [Agents and the API](/docs/agents-and-the-api).
