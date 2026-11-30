---
title: Automations
summary: Get a weekly report of how the site did and a note whenever someone publishes, by email, in Slack or at a webhook, and see what every run sent.
section: Operate
updated: 2026-11-30
---

Admin → Automations has ready-made recipes you switch on, point at the places you want them sent, and test. Each one is off until you turn it on. Only admins can change them; viewers can look.

## The recipes

| Recipe | When it runs | What it sends |
| --- | --- | --- |
| Weekly report | Once a week, on the day and hour you pick (Monday at 08:00 UTC unless you change it) | Visitors, your top 5 pages, form answers, sign-ups and revenue for the last 7 days, each against the 7 days before |
| Publish notification | Within a minute of a publish | Who published which page, the header or the footer, with a link to it |

The weekly report covers the last 7 whole days in UTC, ending the day before it's sent. The page shows the numbers it would send right now, so you know what to expect. A change of "New" means the week before had none. Revenue is what paid invoices brought in, less tax, before refunds, in each currency you charge in. It counts invoices paid from the day automations arrived, so it starts at zero.

Publishes in the same minute go as one message, and a page published twice shows once with "2 times". Links go to the live page; the header and footer link to your home page.

## Where it sends

Turn on any of three channels for each recipe. Switching one off keeps its choice for next time.

- **Email** goes to the admins you tick, through your email provider's notice template. If email isn't set up on the server, the page says what's missing and runs skip email until it is.
- **Slack** posts to the channel you saved in [Admin → Alerts](/docs/the-admin-panel). If that's a plain webhook rather than Slack, it gets JSON.
- **Webhook** posts to one endpoint from Admin → Integrations, signed with that endpoint's secret the same way as [every other webhook](/docs/connect-forms). Its `type` is `automation.weekly_report` or `automation.pages_published`.

**Send a test now** runs the recipe straight away on the channels that are on, marked as a test, and shows what each channel did. The publish test uses your latest publish, or a sample page if nothing has been published yet.

## The run log

Each recipe lists its runs, newest first: when, whether it was scheduled, a publish or a test (and who sent it), a one-line summary and a status. Open a run to see each channel's result (sent, failed with the reason, or skipped with why) and exactly what went out. The last 200 runs of each recipe are kept.

Each send is tried once. If a channel fails, fix what the run log says and send a test.

## Good to know

- Turning the weekly report on never sends last week's report late: the first one goes at the next time you picked. A report more than a day late (say the server was down) is skipped, and two reports are never sent within four days, even if you move the day.
- Turning the publish notification on never sends publishes from before.
- Changing a recipe and sending a test are recorded in the [audit log](/docs/the-admin-panel), like other admin changes.
