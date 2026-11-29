# PRD 82: Automations

## Goal

Framer's Automations (Nov 2026) run agent workflows on a schedule or on events: a weekly analytics
email, a Slack note per form submission, a Slack note per publish, and a site audit. We own the
data behind each, so ours can be precise and free.

## Locked decisions

- Admin → Automations with ready-made recipes, each on/off with a schedule and a channel (email,
  Slack, webhook): weekly report (visitors, top pages, form submissions, sign-ups and revenue vs last
  week), publish notification, site audit (broken links, missing alt text, missing descriptions,
  slow pages from PRD 69; typos via a connected agent's proposal), and a stale-content nudge.
- Runs are logged with their output; runs use the job runner and the email/Slack adapters.

## Acceptance criteria

- WHEN the weekly report is on THEN admins SHALL get it each Monday with week-on-week numbers.
- WHEN a site audit runs THEN it SHALL list each broken link and missing alt text with the page.

## Implementation Notes

(after shipping)
