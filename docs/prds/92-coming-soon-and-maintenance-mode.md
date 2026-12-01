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

Shipped in one part (2026-11-30).

- **Data.** Migration `0066_site-status` (on top of PRD 88 part B's `0065`): `site_status` (one row,
  `id = 'site'`; no row means live), `site_preview_links` (sha256 of the token, expiry, maker,
  revoked) and `pages.keep_open`. The module is `apps/server/src/modules/site-status/` (service,
  gate, routes); contracts in `packages/contracts/src/site-status.ts`.
- **Who sees the real site.** The server decides (`siteGate`): legal pages (`isLegalSlug`) and Keep
  open pages for everyone; signed-in admins (`roleSeesRealSite`: role `admin`) and holders of a
  whole-site preview cookie see the real site; everyone else the mode page. This product has no
  separate owner or editor role at the app level, so "owners, admins and editors" became admins.
  Viewers are visitors: the public read-only demo is a viewer anyone can sign in as, so letting
  viewers through would open a closed site to everyone. A viewer who needs the real site gets a
  preview link. `?view=visitor` shows an admin what visitors see.
- **Status codes and caching** as decided: maintenance 503 with `Retry-After` and `noindex`, coming
  soon 200 with `noindex` everywhere but `/`, `no-store` on every site page answer while not live
  (`private, no-store` for the real site). The renderer caches the mode page under `<mode>:<url>`,
  and only when the render drew the mode the server decided (the web bundle reports `siteMode`;
  `renderer.page(url, { mode })` compares), so a switch landing between the decision and the
  render's own read of the status is sent once and never kept. Unknown addresses get the mode page
  too, not a 404, so nothing reveals which pages exist. The sitemap and llms files are `no-store`
  while not live. The live pages API stays at `public, max-age=60`: a page cached just before a
  switch can show for up to a minute, and going live is seen at once because closed answers are
  never cached.
- **Share cards and feeds.** While closed, `/og/<path>.png` answers 404 (`no-store`) for every page
  but the open ones, and the home card is drawn from the site's name and summary (`card(path, {
  siteOnly })`), never the home page's words. The mode page's share image is its own, else the
  site's, else the home card (`shareCardPath("/")`), so a shared link shows nothing of the closed
  page. `/answers/rss.xml` and `/changelog/rss.xml` answer like a page (`gate.feed`): 503 with
  `Retry-After` in maintenance, 404 in coming soon, `no-store`; admins and preview links get them
  with `private, no-store`.
- **Health checks.** Railway checks the web service at `/`, which answers 503 in maintenance, so
  Caddy answers Railway's checker (`healthcheck.railway.app`) and `/healthz` with 200 itself and a
  deploy goes through. `healthz` is a reserved path.
- **Server rendering.** The 503 and `noindex` need the server to render pages (`WEB_TEMPLATE_URL`).
  Without it Admin → Site status warns that search engines won't see the switch
  (`rendering: false` on the admin status).
- **Sitemap and llms files in coming soon** list a single `/` entry built from the home page's title
  and description, without its words or languages, even when no home page is published.
- **What stays open** is tested address by address against the live answer: the app, the API, auth
  callbacks, the Stripe webhook, `/.well-known` files, robots.txt, the sitemap, Site settings files,
  legal and Keep open pages. Public content APIs (answers, site search, overlays) stay open as part
  of the API, so coming soon isn't a password; the docs page says to use page passwords for that.
- **The app's own site routes** (docs, tools, answers) use `beforeLoad: closedGuard`, which returns
  `{ siteClosed }` as route context; their loaders skip their data and `closedOr` renders the mode
  page in place. Throwing from `beforeLoad` caused React errors on hydration, so nothing is thrown.
- **Times** follow the site's time zone from PRD 88 part B (`site_settings.time_zone`): the picker
  reads and writes on that clock (`zonedPickerValue`, `zonedPickerMoment`, which settles clock
  changes), and every label (admin card, admin bar, countdown, back-by line, agent tools) says the
  zone. The card adds "That's … where you are" when the browser's clock differs.
- **Waitlist.** It uses the audience subscribe path (source `waitlist`, the block's consent line,
  double opt-in) rather than a Forms form, so sign-ups reach the audience list exactly like the
  footer signup, and there's no form to set up or break.
- **Admin bar** links read **See what visitors see** and **Change status** (on the Site status page
  the second is hidden); going live happens on the Site status page, with no confirmation, while
  taking a live site off asks first. Instead of a chip in the live-editor toolbar (the live editor
  doesn't open on a mode page), admins get a small pill on the public site saying what visitors
  see, with the visitor view and the switch.
- **Launch.** `launchDue` runs every minute from `index.ts` with a compare-and-swap on the mode and
  the launch time, audited as `site.status_changed` with `scheduled: true` as the admin who set it.
  Open mode pages check every minute (every 10 seconds once the launch time has passed) and reload
  onto the site when it's back.
- **Agents.** `get_site_status` (reads) and `set_site_status` (writes, off by default, destructive,
  viewers refused), audited with `source: "agent"`.
- **Templates and production.** The two pages are template pages (`site-status/coming-soon`,
  `site-status/maintenance`) with no address, never deleted, listed in Admin → Pages with a Site
  status badge. `site-status` is a reserved first segment, as `overlays` is for overlays, so a
  site's own pages at `/coming-soon` or `/maintenance` are left alone. Production gets them
  from the site patch after deploy (dry run, then `--apply`); `template-versions.json` was
  regenerated. Until the patch runs, a closed site shows the template's copy.
- **Catalogue.** Entry `site-status` with a clip recipe stub (`tests/demos/recipes.ts`); the clip is
  recorded with PRD 89 part B.
- **Tests.** `apps/server/tests/unit/site-status.test.ts`, `tests/integration/site-status.test.ts`
  and `apps/web/tests/e2e/site-status.spec.ts`.

### In production (2026-12-01)

- Merged as fa64ec4 (PR #104), after PR #103 changed how the site patch dates template pages; its
  two system pages are `since` template point 24. Server and web deployed at 07:38Z.
- The site patch dry run listed the two system pages to add and `/features` and
  `/customers/this-site` to replace (the feature list changed). It left `/` and `/pricing` alone
  as "published by a person", though both were the template's own copy, put there by
  `--replace` on 2026-11-30: the rule looked at any version a person had ever published, not the
  one that's live. Applied with `--replace home --replace pricing` (both pristine older template
  copies, so nothing was lost); a rerun finds 43 up to date. The rule is being fixed to look at
  the live copy's version only.
- Verified: `/api/site/status` answers `{"mode":"live","closed":false}`, `/pricing` 200 with no
  `X-Robots-Tag`, `/healthz` ok, `/health/ready` ready, `/site-status/coming-soon` and
  `/site-status/maintenance` 404 publicly while live and stay out of the sitemap, Admin → Site
  settings → Site status says "Your site is live", Admin → Pages lists Coming soon and Back soon.
  Maintenance and coming soon weren't switched on in production: that takes the site down, so it's
  the owner's call.
