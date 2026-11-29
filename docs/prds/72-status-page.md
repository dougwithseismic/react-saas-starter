# PRD 72: Public status page

## Goal

Buyers judging trust look for a status page, and the products built on this starter need one.
Ship `/status` on the site: live checks, 90 days of uptime, and incident notes admins (or an
agent, through the tool registry with approval) can post.

## Locked decisions

- Checks run from the server's job runner every minute: API, database, the web service, email and
  Stripe configuration (configured or not, never calling Stripe in tests); results stored per
  minute, rolled up daily.
- `/status` is a server-rendered site page in the site template's style: current state per
  component, 90-day bars, open and recent incidents, an RSS feed.
- Admin → Status: open, update and resolve incidents (audited); an MCP tool drafts an incident
  update for approval.
- The site footer links to it and shows a dot when something is degraded.

## Acceptance criteria

- WHEN a check fails twice in a row THEN `/status` SHALL show the component as degraded within two
  minutes, and recover when it passes.
- WHEN an admin posts an incident THEN it SHALL appear on `/status` and in the feed.
- WHEN everything is up THEN `/status` SHALL say so and show 90 days of uptime per component.

## Implementation Notes

(after shipping)
