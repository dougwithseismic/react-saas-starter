# PRD 37: Comparison pages and case studies

## Goal

Buyers search "X vs Y" and "alternatives to Y", and believe results with numbers. Give the site a
comparison template (a feature matrix with honest verdicts, "X vs Y" and "alternatives to Y" pages)
and a case study type with a permission flag that keeps it unpublished until the client agrees.

## Locked decisions

- Site blocks, not a new content type: Comparison, Alternatives and CustomerStory are page
  editor blocks, so comparisons and case studies get drafts, autosave, A/B tests, redirects and
  the sitemap for free. They stay whole in the editor (no preset), like Book a call.
- The permission flag is the CustomerStory block's `approved` prop, off by default. The server's
  publish refuses a page holding any story without it (409); the editor explains it. No
  migration.
- The template names no competitor. Its comparison is with building it yourself and gives that
  side the rows it wins; its case study is this site's own, with figures read from the code.
- No review or rating structured data: there are no reviews to mark up.

## Acceptance criteria

- WHEN an admin inserts a Comparison block THEN the system SHALL show a matrix of two named
  columns with a Yes, Partly or No verdict per side per row, optional words per verdict, a note
  per row and up to two "who should pick which" cards, all editable.
- WHEN a visitor chooses "Where they differ" on a published comparison THEN the system SHALL show
  only rows whose verdicts differ and say how many each side leads.
- WHEN the matrix is shown on a phone THEN the system SHALL stack each row as the feature over the
  two verdicts, readable without sideways scrolling.
- WHEN an admin publishes a page holding a CustomerStory block whose Client approved is off THEN
  the system SHALL refuse with 409 and a message naming the setting, and the page SHALL stay
  unpublished.
- WHEN Client approved is turned on THEN the system SHALL publish the page.
- WHEN an unapproved story is open in the editor THEN the system SHALL show a notice at the top
  of the block; visitors SHALL never see it.
- WHEN the site template is installed THEN the system SHALL add a comparison page, an
  alternatives page and an approved case study, published and listed in the sitemap.

## Implementation Notes

Built 2026-11-29 by the lead (the side session couldn't start over Remote Control).

- Blocks: `apps/web/src/features/site/blocks/compare.tsx` (Comparison, Alternatives) and
  `blocks/story.tsx` (CustomerStory). The matrix is a semantic `<table>` displayed as a CSS grid
  (`thead`, `tbody` and `tr` are `display: contents`), so it reflows on phones and still reads as
  a table. A verdict with no custom words shows its label on the published page.
- Approval: `storiesAwaitingApproval` in `packages/contracts/src/site.ts`, checked in
  `pages.publish`. It covers the admin panel, the editor, the MCP tools and the API.
- Template: `packages/contracts/src/site-template/pages/compare.ts` with addresses in
  `sitemap.ts`: `/compare/starter-vs-building-it-yourself` (11 rows: 8 to the starter, 2 to
  building it yourself, 1 even), `/alternatives` (5 options), `/customers/this-site`.
- Tests: `apps/server/tests/integration/case-studies.test.ts` (refused, nothing public,
  approved, published) and `apps/web/tests/e2e/compare.spec.ts` (matrix filter, alternatives,
  case study, on desktop and mobile).
- Handbook: `docs/handbook/29-comparisons-and-case-studies.md`; block table in `23-site-editor.md`.
- Footer: About gains Customers and Compare, Resources gains Alternatives.
- Production: a content patch inserts the three pages (published) where the address is free,
  and replaces the footer only if it still matches a version nobody has edited.

### Production (2026-11-29)

- Live as 1a581fa (no migration). The content patch inserted the three pages, published, and
  replaced the footer, which still matched the unedited version.
- Checked live at 1280 and 390 wide: the comparison shows 11 rows and "Where they differ" narrows
  it to 10 with the lead summary, no sideways scroll; the alternatives page lists 5 with the
  starter marked; the case study renders without the approval notice; the footer has Customers,
  Compare and Alternatives; all three addresses are in the sitemap and the comparison's table is
  in the server-rendered HTML.
- Fixed after launch: with one even row the summary read "The other 1 are the same on both";
  it now says "The other one is the same on both" (shipped with PRD 38).
