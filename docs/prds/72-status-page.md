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

### Part A (2026-12-03): the whole PRD

Shipped as one part (#188, 6ed71035). How it works is in `docs/handbook/46-status.md`.

- The server's job runner checks every minute: the API (`/health` on its own port), the database
  (`select 1`), the website (`index.html` from the web origin), and email and payments as
  configured or not (Stripe is never called). Two failures in a row mark a component degraded.
  Results roll up into one row per component per day for the 90-day bars.
- `/status` is a site page (template point 50 adds it and the footer's Resources link). It shows
  the overall line, each component's state, uptime and bars, and open and recent incidents.
  `/status/rss.xml` is the feed, proxied by Caddy to the API. The footer shows a dot beside the
  link while something is degraded or an incident is open.
- Admin → Status opens, updates and resolves incidents (audited). Agent tools: `get_status`
  (read) and `draft_incident_update` (off until an admin turns it on, and drafts for approval).
- Migration `0106_status-page`: five new tables (`status_components`, `status_checks`,
  `status_daily`, `status_incidents`, `status_incident_updates`).

**In production (2026-12-03).** The deploy carrying 188, 189, 187 and 192 succeeded. 109
migrations are applied and the five tables exist. The site patch added `/status` and replaced
`/site-footer`, `/` and `/customers/this-site`; the second dry run found 113 pages up to date
(`/store/product` left alone with unpublished changes). `/status` reads "All systems
operational" with API, Database and Website up and 90 days of bars. Email and payments don't show
because neither is set up. `/api/status` and `/api/status/summary` return 200, `/status/rss.xml`
returns the feed, and `/api/admin/status` returns 401 signed out.

Open items:

- The page's intro names email and payments while they aren't set up, so it lists five checks
  above three rows.
- No incident has been posted in production yet.
