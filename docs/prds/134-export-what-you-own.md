# PRD 134 — Export what you own

## Goal

The owner can take their business with them. Every platform we compete with (Kajabi, Podia,
Circle, Shopify) lets the owner download orders, customers, students and members as CSV, and a
buyer comparing us asks "can I get my data out?" before they move in. Today an owner can export
their own account (PRD 71), an organisation, support (PRD 143) and a few reports, but not the
people and money the site runs on. This is table stakes, and the switching kit's other half: what
comes in through imports can also go out.

## Locked decisions

- **Admins only.** A user whose role is `admin`. Never the read-only demo (`viewer`) or a content
  editor: these files hold customers' names and email addresses. The server checks the role on
  every export (`requireAdmin`; the four paths are in `csvExports.people`, so the viewer is
  refused too); for the viewer the buttons are off and say why (`ExportLink`).
- **CSV cells go through `lib/csv.ts`**, so a name that starts with `=` can't run as a formula.
- **Not audited.** A download is a read and changes nothing, like the site's other CSV exports.
- **The buttons are where the data lives**: Export orders and Export customers on Store →
  Orders, Export students on the Courses list, Export members on Admin → Community. Part B's
  zip gets its own place when it's built.
- **Sample data is left out.** Rows whose id starts `sample_` (the demo's orders, made-up people
  and their enrolments) are never in a file.
- **Part A has no migration.** The CSVs are built on the request from what's stored.
- **Money is in the currency it was paid in**, as a decimal amount (`decimalAmount`) with its
  currency code in upper case, never converted. Dates are ISO 8601 in UTC. Headers are
  snake_case.

## Acceptance criteria

### Part A — four CSVs

1. WHEN an admin downloads **Orders** THE system SHALL return a CSV with one row per order line:
   order id, date paid, status, buyer name and email, product, variant, quantity, line amount,
   order total, refunded, currency, discount code, fulfilment status, tracking. Orders that were
   never paid SHALL be left out.
2. WHEN an admin downloads **Customers** THE system SHALL return one row per buyer email across
   paid orders: name, email, orders, total spent and refunded per currency, first and last order,
   and whether the buyer has an account.
3. WHEN an admin downloads **Students** THE system SHALL return one row per enrolment across every
   course: course, student name and email, enrolled at, how (bought, free, granted, plan),
   lessons completed of the course's lessons, percent, last lesson opened, completed at,
   certificate issued.
4. WHEN an admin downloads **Community members** THE system SHALL return one row per person who
   has posted, replied, reacted or visited the community: name, email, handle, level, points,
   posts, replies, first and last visit, banned.
5. WHEN a `viewer` asks for any export THE server SHALL answer 403 with the read-only message,
   and the panel's buttons SHALL be off with the reason; WHEN a content editor or member asks THE
   server SHALL answer 403, and signed out 401.
6. THE files SHALL be named `<kind>-<YYYY-MM-DD>.csv` (the UTC date) and served
   `private, no-store`.

### Part B — the owner zip

7. WHEN an admin asks for **Everything** THE system SHALL queue a `data_exports` row of kind `site`
   (one at a time site-wide, three a day), build it off the request like PRD 71's exports, and
   email the admin a link: the four CSVs, products, courses with their modules and lessons (as
   JSON and the lesson text), pages, newsletter posts and subscribers, affiliates and commissions,
   and the community's posts.
8. THE download SHALL be served only to admins, and expire like PRD 71's exports.

## Tasks

- A1. `modules/site-export/` (server): `GET /api/admin/exports/{orders,customers,students,members}`
  (paths in `packages/contracts/src/site-export.ts`, listed in `csvExports.people`);
  `requireAdmin`; tests in `tests/integration/site-export.test.ts` with seeded rows beside
  sample ones, and 401/403 for signed out, a member, a content editor and the viewer.
- A2. Web: `ExportLink` buttons on Store → Orders (orders, customers), the Courses list
  (students) and Admin → Community (members). Handbook 22-admin-panel, 39-store, 40-courses,
  45-community.
- B1. Migration: `data_exports.kind` gains `site`; `collectSite` in `modules/data-export/`;
  `POST /api/admin/exports/site`; the Export screen's "Everything" card.

## Implementation Notes

**Part A, live 2026-12-09, 11e6231c2 (#308), no migration.**

- `packages/contracts/src/site-export.ts` names the four kinds, their paths and file names
  (`<kind>-YYYY-MM-DD.csv`). The paths sit in `csvExports.people`, so the read-only middleware
  refuses them to viewers and the web's `ExportLink` disables them there.
- `apps/server/src/modules/site-export/`: `GET /api/admin/exports/{orders,customers,students,members}`,
  `requireAdmin`, `private, no-store`, CSV attachments.
  - Sample rows are left out.
  - Paid orders are the ones with `paidAt`, and money goes through `decimalAmount`.
  - Members' standing comes from `standingsOf` in batches of 500.
  - Posts count only when live (not hidden, deleted or held).
- Buttons:
  - Export orders and Export customers on the Store orders filter row;
  - Export students on the courses list;
  - Export members in the community admin's header.
- Production, checked as the read-only demo: all four paths answer 403 with the read-only
  message, and 401 signed out. On Store → Orders both buttons are disabled, with "Only admins can
  export: this read-only account shows people masked." The courses and community buttons use the
  same component and are covered by the e2e specs; they weren't opened in production (the browser
  pane's background tab didn't draw those routes).
- Gate: server 1,620+, web unit 1,592, full e2e 1,924 passed. Three unrelated specs failed under
  load and passed on rerun.

**Part B, the owner zip: LIVE 2026-12-09, merge 30d26f119 (#311), migration
`0155_site-export`** (a partial unique index: one `site` export building at a time).

- A `data_exports` row of kind `site`, built by PRD 71's worker; `collectSite`
  (`modules/data-export/collect-site.ts`) writes it a page at a time through `zipWriter`.
- Left out: sample rows, secret columns, affiliates' payout method and details, products'
  private download address and commissions' Stripe event ids.
- A site build is failed, not rebuilt, when its lease runs out; it's stopped after 15 minutes,
  and a zip past 200 MB is failed rather than stored.

- Production, 2026-12-09 08:10Z: server and web SUCCESS. As the read-only viewer, Admin → Site
  settings → Export shows Export everything and the four lists disabled with "Only admins can
  export", and `GET /api/admin/exports/site` returns 403; signed out it returns 401.
- Gate: full e2e 1935 passed, 2 phone flakes passed on rerun; server and web unit tests green.

**Open:**

- Move the site's zip to object storage and stream downloads. It's held in the row's `bytea`
  column and read whole to download, which is why it's capped at 200 MB.
