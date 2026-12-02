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
