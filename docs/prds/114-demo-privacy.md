# PRD 114: The demo shows sample people, never real ones

## Goal

Production offers a shared read-only demo login on its sign-in page (`DEMO_EMAIL`, role
`viewer`). Anyone can use it, and it can read every admin screen. Today that includes the people
who use the site: Audience (subscribers, enquiries, download requests), the form inboxes and
their files, members and users, store orders and customers, course students, affiliates, and the
audit log's actors. On 2026-12-02, production had no subscribers, enquiries or form submissions
yet, so nothing has leaked. PRD 106 adds more forms to the public site (the launch checklist
download, the footer signup), so real visitors' details are about to arrive, and the demo would
show them to anyone.

The demo must stay convincing, so it keeps the demo seed's sample people (ids starting
`sample_`, `isSampleData` in `packages/contracts/src/sample-data.ts`) in full. Everyone else is
masked on the server, before the response leaves.

## Locked decisions

- **Masking happens on the server**, in one shared helper, keyed on `isReadOnly(role)`. The
  client never receives the real values, so there's nothing to hide in the UI.
- **Sample rows stay readable.** A row is sample data when its own id, or its owner's, passes
  `isSampleData`. Seeded people that predate the `sample_` prefix move to it, or get it in the
  seed script, so the demo keeps its life.
- **What counts as personal:**
  - email addresses;
  - names;
  - phone numbers;
  - postal addresses;
  - IP addresses;
  - user agents;
  - free-text and file answers in form submissions;
  - enquiry messages;
  - payment details beyond the last four digits;
  - payout details.
- **How a masked value reads:**
  - an email becomes `j•••@e•••.com`;
  - a name becomes its initials ("J. D.");
  - free text becomes "Hidden in the demo";
  - files can't be downloaded;
  - IPs and user agents are dropped.
  - Counts, dates, statuses and amounts stay, so the charts and tables still read as real.
- **Search and filters:** searching by an email or name as a viewer matches only sample rows, so
  it can't be used to check whether someone is a subscriber.
- **Exports** (CSV and the like) are refused for viewers, with the read-only message.
- **Agents and MCP:** the read-only tools a viewer may call go through the same masking.
- No new role, and no change to what admins and owners see.

## Acceptance criteria

- WHEN a viewer opens any admin screen that lists or shows people THE SYSTEM SHALL return real
  people's personal fields masked, and sample people's in full.
- WHEN a viewer searches or filters by a personal field THE SYSTEM SHALL match only sample rows.
- WHEN a viewer asks for an export, a file download from a submission, or a raw submission THE
  SYSTEM SHALL refuse it with the read-only message.
- WHEN a viewer calls a read-only agent or MCP tool THE SYSTEM SHALL mask personal data in its
  result the same way.
- WHEN an admin or owner opens the same screens THE SYSTEM SHALL show everything as before.
- A sweep test seeds one real-looking person into every table that holds people. It then calls
  every admin GET route and every viewer-allowed agent tool as a viewer, and fails if that
  person's email, name, phone, IP or free text appears anywhere in a response. New routes are
  covered automatically, because the test enumerates them; it doesn't list them by hand.
- The demo still looks alive: the sample organisation, affiliate, experiment and seeded people
  read in full, checked on a local copy with the demo seed.

## Tasks

1. Inventory every table and route that returns people. Write the list into the handbook page.
2. The masking helper in the server's lib, plus the sample-row rule, with unit tests.
3. Apply it to each module's admin reads, searches and exports, and to the agent tools.
4. The sweep test.
5. Seed: give any seeded people without the prefix a `sample_` id, idempotently.
6. Docs: a handbook note (where the demo is described) and a changelog entry.

## Implementation Notes

**Part A is live** as of 2026-12-03: main c4a7aebc (#165). No migration and no site patch.

- **Masking:** `apps/server/src/lib/demo-privacy.ts` masks on the server, for the `viewer` role only.
  - Emails read `j•••@e•••.com` and names read as initials. Free text reads "Hidden in the demo".
  - Phones, addresses, IPs, devices and browsers are hidden.
  - Rows with a `sample_` id (`isSampleData`) read in full.
  - Admins and owners are unaffected.
- **Allowlists:** the audit log's details and agents' proposals go through a strict allowlist. A key or string the product doesn't name is hidden, so a new tool or audit field can't leak by default.
- **Searches and filters** from the viewer match only sample rows.
- **Exports:**
  - Each CSV export is declared in `csvExports` in `packages/contracts/src/admin.ts`.
    - People exports: subscribers, enquiries, form answers, affiliate commissions and statements, and a workspace's audit.csv.
    - Content exports: glossary and overlay results.
  - `refusedRead` in `apps/server/src/middleware/read-only.ts` refuses the viewer only the people exports. The web `ExportLink` turns those off with the reason.
  - A test fails if an export isn't declared exactly once.
  - This refines the acceptance criterion: content exports hold no one's details, so the demo can still show them working.
- **No side effects:** opening a form answer as the viewer doesn't mark it read. The viewer's device list shows only its own sessions.
- **The sweep:** `apps/server/tests/integration/demo-privacy.test.ts`.
  - It seeds one real-looking person (name, email, phone, address, free text) across every table that holds people.
  - It calls all 211 admin GET routes and 55 viewer-allowed agent tools as the viewer.
  - It fails if any of that person's details appears.
  - Routes are enumerated, not listed by hand, so new routes are covered.
  - Every mask was checked by undoing it alone and watching the sweep fail.
- **Review:** four rounds, all fixed. Round 4 found 1 high: agent proposals for the note tools showed a note's words.
- **Rebases:** these picked up design tasks (109A), compare links (110B), MCP analytics (113A) and notes on components (111A). Before this shipped, design tasks showed the admin's full name to the demo account in production.
- **Production, after the deploy:**
  - Checked as the demo account: the 2 real users of 23 read as initials and a masked email.
  - No real email appeared in users, the audit log, community, subscribers, affiliates, subscriptions, answers, design tasks or notes.
  - The subscribers export returned 403 to the viewer.
  - Counts: 0 subscribers, 0 enquiries, 0 design tasks and 0 component notes.
- **Open:** nothing for part A. PRD 106A's held site patch, which adds public places that collect visitors' details, can now be applied.
