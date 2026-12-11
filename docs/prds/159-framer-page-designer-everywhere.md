# PRD 159 — Framer Page Designer Everywhere

## Goal

Close every remaining gap where content or templates cannot yet be designed in the Framer-style visual page designer — bringing Answers and Glossary pages onto the typed data-field design system (matching Events, Products, Categories, Posts, Courses, and Bookings), adding a Paywall break block to the email/newsletter canvas, and giving every admin content area a clear, consistent "Design in editor" entry point.

## Locked decisions

- Follows PRD 155 & PRD 156's typed data-field registry (`packages/contracts/src/data-fields.ts`); no arbitrary CMS collections.
- Existing Answers and Glossary public URLs (`/answers/<slug>`, `/glossary/<slug>`), SEO structured data (`QAPage`/`DefinedTerm`), glossary auto-linking, and translations continue working identically.

## Acceptance criteria

### Part A — Answers & Glossary in the Framer page designer
- WHEN an admin opens the Answer page or Glossary Term page in the Framer page designer, the editor SHALL provide `{answer.*}` / `{term.*}` typed fields, `Insert → Answers` / `Insert → Glossary` blocks, and a `Previewing: <item>` picker in the top bar.
- WHEN a visitor requests `/answers/<slug>` or `/glossary/<slug>`, the server and client SHALL render the published page design filled with that item's data (falling back cleanly if unpublished).
- WHEN an admin views `Admin → Answers` or `Admin → Glossary`, a clear **Design page** action SHALL open the Framer designer for that template.

### Part B — Newsletter canvas paywall break & consistent designer entry points
- WHEN an admin designs a newsletter post on the Framer email/post canvas, the Insert panel SHALL include a **Paywall break** block so paid posts can be designed on the canvas without dropping back to raw Markdown.
- WHEN an admin visits Courses, Events, Store, Newsletter, Bookings, Emails, Answers, or Glossary, each screen SHALL surface a consistent, discoverable button to open its Framer page/email designer.

## Tasks

1. **Part A**: Add `answer` and `term` sources to `data-fields.ts`, add Answer/Term blocks, template pages, SSR/client rendering, and Admin → Answers / Glossary designer links.
2. **Part B**: Add Paywall break block to email/newsletter canvas and audit/standardize "Design in editor" entry points across all admin modules.

## Implementation Notes

_(Filled after shipping)_
