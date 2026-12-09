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
  every export; the panel hides the buttons from the others and says why.
- **CSV cells go through `lib/csv.ts`**, so a name that starts with `=` can't run as a formula.
- **Every export is audited with counts only** (`site.export_downloaded` with the kind and the
  number of rows), never what's in it.
- **One place to find them**: Admin → Settings → Export, with the four CSVs and, in part B, the
  zip. The Orders and course Students screens link to the same downloads.
- **Part A has no migration.** The CSVs are built on the request from what's stored.
- **Money is in the currency it was paid in**, as a decimal amount with its currency code, never
  converted.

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
5. WHEN a `viewer` or content editor asks for any export THE server SHALL answer 403 with the
   read-only message, and the panel SHALL show the Export screen's note instead of buttons.
6. THE files SHALL be named `<site>-<kind>-<YYYY-MM-DD>.csv` and served `private, no-store`.

### Part B — the owner zip

7. WHEN an admin asks for **Everything** THE system SHALL queue a `data_exports` row of kind `site`
   (one at a time site-wide, three a day), build it off the request like PRD 71's exports, and
   email the admin a link: the four CSVs, products, courses with their modules and lessons (as
   JSON and the lesson text), pages, newsletter posts and subscribers, affiliates and commissions,
   and the community's posts.
8. THE download SHALL be served only to admins, and expire like PRD 71's exports.

## Tasks

- A1. `modules/site-export/` (server): `GET /api/admin/exports/{kind}.csv` for `orders`,
  `customers`, `students`, `members`; admin-only guard; audit; tests in
  `tests/integration/site-export.test.ts` with seeded rows and a viewer's 403.
- A2. Web: Admin → Settings → Export (the four downloads with row counts from
  `GET /api/admin/exports`), links from Orders and course Students. Handbook 22-admin-panel.
- B1. Migration: `data_exports.kind` gains `site`; `collectSite` in `modules/data-export/`;
  `POST /api/admin/exports/site`; the Export screen's "Everything" card.

## Implementation Notes

(Filled in after shipping.)
