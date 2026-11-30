# PRD 92: Coming soon and maintenance mode

## Goal

The user's words (2026-11-30): "another PRD - Coming Soon & Maintenence mode pages."

**Today** a site is either live or not there at all. An owner who wants to collect emails before
launch, or take the site down for an hour while they move hosts, has to unpublish pages one by
one or put a password on each. Nothing tells search engines the site will be back. Framer,
Webflow and the WordPress plugins people install for this (SeedProd and others) all treat it as one
switch.

**What good looks like:**
- One switch in Site settings sets the site to **Live**, **Coming soon** or **Maintenance**, and
  it takes effect at once.
- Visitors see a page designed in the editor like any other, with a waitlist signup on the coming
  soon page.
- The owner, their team and anyone they send a preview link to still see the real site.
- Search engines are told the truth: a site in maintenance answers 503 with when to come back, so
  it keeps its rankings.

## Locked decisions

### The switch

- **Where:** Site settings → **Site status**, a new page in the admin sidebar's Site settings
  group. It shows the three states as cards, the current one marked, with what visitors will see.
- **Who:** owners and admins change it (checked on the server). The read-only demo account sees
  it but can't save. Every change is audited (`site.status_changed`, from → to, with the times
  below), and the Slack and webhook publish alerts say so.
- **When:** it applies on save. A change can also be scheduled:
  - Coming soon can have a **launch time**. At that time the site goes live by itself, through
    the scheduler that publishes pages (PRD 81B), and the coming soon page can show a countdown
    to it.
  - Maintenance can have a **back by** time. It's shown on the page and sent as `Retry-After`.
    The site doesn't go live by itself when the time passes; the owner turns it back.
- **The admin shows the state everywhere:** while the site isn't live, a slim bar sits at the top
  of every admin screen: "Your site is in maintenance mode. Visitors see the maintenance page.",
  with **Preview as a visitor** and **Go live**.

### What visitors see

- **Two system pages**, like the not-found page: `coming-soon` and `maintenance`. Each is edited
  in the page editor, comes from the site template with a good design, and can't be deleted.
  Neither shows in the sitemap or site search.
  - **Coming soon (template):** the site's name and logo, one line on what's coming, a waitlist
    form (the Forms feature, sending sign-ups to the audience list with consent), the countdown
    when there's a launch time, and social links.
  - **Maintenance (template):** the site's name, "We'll be back soon", the back-by time when set,
    and a contact link.
- **Every public site address** shows the mode's page in place: the URL stays as the visitor
  typed it.
  - **Coming soon:** `/` answers 200, so the coming soon page can be shared and indexed. Every
    other address answers 200 with `noindex`, and the sitemap lists only `/`.
  - **Maintenance:** every address answers 503 with `Retry-After` (the back-by time, or one hour)
    and `noindex`. robots.txt and the sitemap are unchanged, so a crawler that checks later still
    finds everything.
- **What stays open in both modes:**
  - the app (sign-in, sign-up, dashboard, admin, invitations and email links);
  - the API, auth callbacks, the Stripe webhook, `/.well-known`, robots.txt and the headers and
    files from Site settings (PRD 80), so services that check them keep working;
  - legal pages, and any page the owner marks **Keep open** in its settings, so a privacy policy
    the waitlist form links to still loads.
- **No overlays, tests or personalisation** run on the mode pages. The cookie banner still does,
  and analytics records the visits as views of the mode page.

### Who sees the real site

- Signed-in owners, admins and editors of the site see it as normal, with a small "Site is in
  coming soon mode" chip in the live-editor toolbar.
- **Preview links** (PRD 81B) work in both modes. Site status also offers **Share a preview of the
  whole site**: a link that sets a cookie for 7 days and can be revoked.
- Nobody else gets past it, including crawlers.

### Agents

- Agent tools gain `get_site_status` (read) and `set_site_status` (write, owner or admin, audited,
  hidden from the read-only demo), so an agent can put the site in maintenance before a migration
  and bring it back after.

### Caching

- While the site isn't live, site pages are sent `Cache-Control: no-store`, so going live shows
  the real site on the next request. The cache headers go back to normal once it's live.

## Acceptance criteria

- WHEN an admin sets the site to Coming soon THEN every public site address SHALL show the coming
  soon page, `/` SHALL answer 200, other addresses SHALL answer 200 with `noindex`, and the sitemap
  SHALL list only `/`.
- WHEN an admin sets the site to Maintenance THEN every public site address SHALL answer 503 with
  `Retry-After` and the maintenance page.
- WHEN the site is in either mode THEN the app, the API, auth callbacks, the Stripe webhook,
  robots.txt, `/.well-known`, files from Site settings, legal pages and Keep open pages SHALL work
  as normal.
- WHEN a signed-in admin, or a visitor with a whole-site preview link, opens a site page THEN they
  SHALL see the real page.
- WHEN a coming soon site reaches its launch time THEN it SHALL go live without anyone acting,
  and the change SHALL be audited.
- WHEN a visitor joins the waitlist THEN their address SHALL reach the audience list with their
  consent recorded.
- WHEN the read-only demo account opens Site status THEN it SHALL see the current state and SHALL
  be unable to change it.
- WHEN the site goes live again THEN the next request to any page SHALL get the real page.

## Parts

- **One part** unless it grows: the setting and audit, the two template pages, server
  behaviour (status codes, headers, what stays open), the bypass cookie and preview link, the
  launch schedule, the admin bar, agent tools, docs (a public docs page, the handbook's site editor
  and deployment pages), a feature catalogue entry and clip recipe (PRD 91), the production patch
  that adds the two pages (dry run first), and a CHANGELOG entry.

## Implementation Notes

(Filled in as it ships.)
