# PRD 149: Links and QR codes that pick a page's variant

## Goal

The user, 2026-12-09: "We should integrate the A/B testing with the QR codes. That'd be a
phenomenal feature so that, when we choose a page that's going to get sent to, we also say which
variant, maybe."

Where things stand on 2026-12-09:

- **Page tests** ([Experiments](../handbook/24-experiments.md), PRDs 22, 53, 61):
  - visitors are assigned on the server before the page renders (`POST /api/experiments/assign`);
  - the first assignment wins and is kept;
  - results split by device, source and country ("Results by audience");
  - only admins can ask for a variant by name (`?experiment=<id>&variant=<key>`), and they are never
    counted.
- **Short links and QR codes** ([Short links](../handbook/53-short-links.md), PRD 148):
  - a link's destination is a site page or an address elsewhere;
  - a link can have a destination per device, and rotate between up to five destinations, with a
    winner.
- **The two don't know about each other.** Someone who scans a QR code for a page under test gets
  a random variant, like everyone else. Nobody can send a printed flyer to the version of the page
  written for it. A test's results can't say how people from a given link or QR code did.

Done means anyone running the site can:
- point a link or QR code at a page **and choose which variant it opens**: "the café poster always
  shows the version about the café discount";
- or leave the choice to the test, and see in the test's results **how people from each link
  did**;
- trust that pinning never spoils the test: people a link pins are kept out of its results.

## Sense check (2026-12-09)

Worth building:
- **Message match.** A landing page that repeats the promise of the ad or flyer that brought
  someone converts better. Today that takes a separate page for each channel. With a pin it's one
  page, one test, and a variant per channel.
- **Print and in-person traffic is a blind spot in page tests.** A QR scan arrives with no
  referrer, so it's just "Direct" in the results. Knowing which link brought each visitor fixes
  that for every link, pinned or not.
- **Only a product that owns both can do it.** A separate QR tool can't see the page's variants,
  and a separate testing tool can't see the scans. Both are first-party here.

Where it could go wrong, and the rule for each (locked below):
- **Bias.** People who are pinned didn't get a random variant. Counting them would skew the test, so
  they are kept out of its results, allocation and winner, and reported apart.
- **Flip-flopping.** Someone the test already showed A who then scans a code pinned to B would see
  the page change. Whoever already has a version keeps it.
- **Stale pins.** Tests end and variants get deleted. A link whose pin no longer exists opens the
  page as published, and Admin → Links says so.
- **Two tests in one.** A link that rotates between destinations is a test of its own. Arms can pin
  variants, and then the link's rotation is the test for those people; the page's test never counts
  them.

## Locked decisions

### Choosing a variant

- Wherever a link's destination is a page of the site, the Variant field appears if that page has
  a test in any state but completed. This covers:
  - the main destination;
  - each device destination;
  - each rotation arm;
  - a scheduled swap.
- The choices: **Whatever the test shows** (the default) and each of the test's variants, by
  name, with the control first.
- The same field is in Edit link from the Share dialog. The agent tools `create_link` and
  `set_link_destination` and the admin routes take an optional variant key. OpenAPI and the
  public docs describe it.
- A pin is stored with the destination it belongs to, as the test's id and the variant's key. The
  page's address is not changed. When the destination's page changes, its pin is dropped.

### What the visitor sees

- `/go/<key>` adds one signed, short-lived token (`lt`) when it sends someone to a page of the site.
  The token names the link, plus the pinned test and variant if there is one.
  - It's signed with the server secret and lasts a day.
  - It's an address parameter, not a cookie, so it keeps working once links move to their own
    short domain (PRD 148 C).
  - The site passes it to assign, then removes it from the address bar.
- At assign:
  - **Not yet assigned, valid pin, test running:** they see the pinned variant. The assignment is
    stored with `link_id` and `pinned = true`.
  - **Already assigned** (by the test or an earlier pin): they keep their variant. Only `link_id` is
    filled in, and only if it was empty.
  - **No pin:** the test assigns as usual, and the assignment stores `link_id`.
  - **Test draft, scheduled or paused:** they see what any visitor sees then.
  - **Test completed, or variant deleted:** they see the published page.
  - **Bots, admins and the read-only demo** follow the rules they follow today.
  - **A bad or expired token** is ignored: an ordinary visit.
- Pinned assignments convert and earn revenue like any other, so a link's results can show them.
  - They never count in the test's results or its chance-to-win.
  - A bandit never learns from them.
  - They never affect the traffic split or the scheduled or automatic winner.

### Results

- **The test.** "Results by audience" gains **By link**. For each link that brought at least one
  visitor, it shows visitors, conversions and rate per variant, ordered by visitors.
  - Pinned visitors appear in their own block, **Pinned by links (not in the test)**: visitors and
    conversions per link and variant.
  - When pinned visitors pass a tenth of all the page's assignments, the test says how many there
    are and that they're left out.
- **The link.** When the link's destination page has a test, its page splits visitors and
  conversions by variant, and says whether the link pins one.
- **Stale pins.** Admin → Links flags any link whose pin points to a completed test or a deleted
  variant: "The test ended, so this link opens the page as published". The daily health check
  reports it with broken links.

### Data

- **Destinations:** one migration adds `pin_experiment_id` and `pin_variant_key` (nullable) wherever
  destinations live: the link, its device destinations, rotation arms and scheduled swaps.
- **Assignments:** `experiment_assignments` gets `link_id` (nullable, set null when the link is
  deleted) and `pinned` (boolean, default false).
- **Indexes:** `link_id` is indexed for the breakdown.
- **Existing rows:** links and assignments made before this have no pin and no link, so every
  query reads them as today.

## Parts

- **Part A, pin a variant and results by link.** Everything in the locked decisions:
  - the Variant field everywhere a site page is a destination, plus the agent tools and admin
    routes;
  - the signed token;
  - the assign rules;
  - leaving pinned visitors out of the statistics, allocation and bandits;
  - By link and the pinned block in test results;
  - the variant split on the link's page;
  - stale-pin flags and the health check;
  - the handbook pages `24-experiments.md` and `53-short-links.md`, OpenAPI and the public docs;
  - server tests for every assign rule and for leaving pinned visitors out of the results, and an
    e2e test that sets a pin in Admin → Links and checks the results at 1440 and 390.
- **Part B, a QR code per variant.**
  - On a running test's page, **Links for each variant** makes, or reuses, one pinned link and QR
    code per variant. Print A/B tests ("which flyer works") are then two clicks.
  - **Link** becomes a Learn per choice for contextual bandits.

### Not now (parked)

- Personalisation rules by link ("people from this link see this section"). Personalisation already
  decides by source; a link condition is its own row.
- Pinning a variant from an email's links or an affiliate's `/r/` link.

## Market

No separate tool can do this, because it would need both sides:
- link and QR tools rotate between whole addresses, but can't see a page's variants or keep an
  experiment's statistics clean;
- testing tools can force a variant through an address parameter for previews, but can't see
  scans, and count forced visits or leave the job to the user.

Joining our own link rotation, tests and first-party analytics is the wedge. It's no claim about a
named competitor, so it needs no source.

## Implementation notes

### Part A (LIVE 2026-12-09, 8659b4b13, #325)

- Pins are stored as the test's id and the variant's key on the link (`pin_experiment_id`,
  `pin_variant_key`), by device (`target_pins`), inside each rotation arm and on scheduled swaps.
  `links/pins.ts` checks every write path (admin routes, device targets, arms, swaps, the agent
  tools `create_link` and `set_link_destination`); a pin to another page's test or a missing
  variant is a 422 saying why. CSV import carries no pins.
- `/go/<key>` adds `lt` for people sent to a site page: `links/token.ts`, HMAC with the server
  secret under its own purpose, compared in constant time, good for a day. The site strips it and
  sends it with one assign.
- `experiment_assignments.link_id` (FK, set null) and `pinned`. Every query that counts a test
  filters `pinned = false` (results, daily series, segments, bandit draws and allocation, winner,
  refunds, dashboard, opportunities). Revenue prefers a counted assignment over a pinned one, for
  subscriptions and, after the lead's review, store orders too (`creditOrder`).
- Results: By audience → Link (`GET /api/admin/experiments/{id}/links`), with "Pinned by links
  (not in the test)" and a note above 10% pinned; the link's stats page splits its people by
  variant (`GET /api/admin/links/{id}/variants`). Stale pins show "Variant ended" and raise
  `link.broken` once in the health check.
- Gates: the session's full server suite 1705/1705 on the same base; on the merge, web unit 1650,
  e2e 108 (links, experiments, page-edits, admin, events), links and experiments server tests
  51/51; a review agent found the order-revenue ordering above and nothing else serious.
- The demo recorder's front door (`apps/web/tests/demos/proxy.ts`) now routes `/go/`, `/l/` and
  every feed to the server as `deploy/Caddyfile` does; before, a short link there rendered the
  app shell instead of redirecting.
- Left as is: per-variant page speed (`analytics/speed.ts`) includes pinned visitors, since it
  measures the variant, not the test; migration 0163's FK and index lock
  `experiment_assignments` briefly while they build, fine at this table's size.
- Production: no links or running tests in the demo organisation, so the check is read-only (the
  destinations' tests, the sample test's Link view and endpoint). No links were made in
  production by the lead.

### Part B (LIVE 2026-12-09, 5049e4674, #327)

- "Links for each variant" under Variants on a running or paused page test: "Make links" (or "Make
  the missing link") gives each variant a link pinned to it, keyed `<page-slug>-<variant>` when
  free, titled "<page> · <variant>", tagged with the page's campaign and `content: variant-<key>`.
  A link already pinned to a variant (main destination only, not rotating or device-split) is
  reused. Each card has the QR code, Copy link, SVG, PNG, Print sheet, Stats, 30-day scans and
  clicks, and the visitors and conversions it sent. A product's test explains why it has none.
- `GET`/`POST /api/admin/links/variant-links` (admin only, audited); POST is 201 when it made any,
  200 when none were missing, 422 for a product's or a completed test. Share's "preferred key, else
  random" step is now one helper, `createPreferring`.
- Learn per: Link. A contextual bandit can learn per link; a visitor no link brought learns from
  everyone, and pinned visitors still never teach it. `segments?segment=link` groups by link with
  labels; Best per audience names each link's leader. No migration (the context column is text),
  so 0165 was released.
- Gates: the session's full server suite 1706/1707 before the audit rule for the new POST was added,
  then those files green; on the merge, web unit 1650, e2e 104 (links, experiments, page-edits,
  admin), links, experiments and audit server tests 53/53.
- Checked on a local stack: the B link from part A was reused, Control's was made, 6 visitors on
  B's card, no sideways overflow at 390. Production has no running tests in the demo organisation,
  so the live check is read-only.
