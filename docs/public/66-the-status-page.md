---
title: The status page
summary: A public page at /status that says whether your product is working, with 90 days of uptime per part and the incidents you post, plus a feed and a dot in the footer while something is wrong.
section: Operate
covers-screens: /admin/status
covers-tools: get_status, draft_incident_update
sources: apps/server/src/modules/status/**, packages/contracts/src/status.ts, apps/web/src/features/admin/status.tsx, apps/web/src/features/site/blocks/pages/status.tsx, apps/server/src/modules/agent-tools/status-tools.ts
---

`/status` tells visitors whether your product is working, with no sign-in needed. Your server checks itself every minute, keeps 90 days of uptime, and shows the incidents you post. The footer links to it, and while something is wrong a dot shows beside the link: amber, or orange during a major outage.

## What visitors see

- An overall line: **All systems operational**, a line saying one or some systems are degraded while checks are failing, **We're looking into an issue** while a minor incident is open, or **Major outage** while a major one is open.
- Each part of the product, its state (**Operational** or **Degraded**), its uptime over 90 days and a bar for each day: green at 99.9% or more, amber at 95% or more, orange below that, and grey for a day with no checks.
- Open incidents with every update, newest first, then the incidents resolved in the last 90 days.
- A feed of incident updates at `/status/rss.xml`, with the newest 50.

Times show in UTC. You can change the words around the board in the page editor, such as the headings and the empty text, but not the states or incidents.

## What's checked

Every minute your server checks:

| Part | Check |
| --- | --- |
| API | the server answers its health check |
| Database | the database answers a query |
| Website | the web service answers |
| Email | the email settings are complete; nothing is sent |
| Payments | the Stripe settings are complete; Stripe isn't called |

A part shows as degraded after two failed checks in a row, and as operational again after the next check that passes. Email and payments with none of their settings set are switched off on purpose, so they're left off the page. With some settings set but not all, the check fails and names what's missing, such as "Not set: EMAIL_FROM" (see [Email](/docs/email) and [Plans and billing](/docs/plans-and-billing)).

Uptime only counts minutes when your server was running its checks. If the whole server is down, nothing is recorded, so for uptime of the server itself also use a monitor outside your hosting.

## Post an incident

Go to **Admin → Status**. It shows what visitors see, and why each check last failed.

1. Choose **New incident**.
2. Give it a **Title** (up to 120 characters), choose the **Impact** (**Minor** or **Major outage**), tick the parts it affects, and say **What's happening** (up to 2,000 characters).
3. Choose **Post incident**. It shows on `/status` and in the feed.

To keep visitors posted, choose **Post an update** on the incident, set where it stands (**Investigating**, **Identified** or **Monitoring**), write the **Update** and choose **Post update**. When it's over, choose **Resolve**, write a **Closing note** and choose **Resolve incident**. A resolved incident takes no more updates. Every incident and update goes in the audit log.

## Agents

An admin's agent can read what `/status` shows now, with why each check last failed (`get_status`). It can draft an incident or an update to an open one (`draft_incident_update`), but nothing shows on `/status` or in the feed until an admin approves it in **Admin → Agents**, and it's posted as that admin. See [Agents and the API](/docs/agents-and-the-api).
