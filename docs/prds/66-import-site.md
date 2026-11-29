# PRD 66: Agents import your existing marketing site

## Goal

Switching kit: a buyer with a Framer, Webflow or WordPress site shouldn't rebuild it by hand.
Their agent reads the old site and recreates its pages in our blocks, as drafts.

## Locked decisions

- The agent fetches the old pages itself (the server makes no outbound crawl). A tool
  `import_page` takes a page's title, address, description and sections mapped to our block
  types, validates them against the block schemas, and saves an unpublished page.
- `list_blocks` (or the existing block catalogue tool) gives the agent each block's props and
  an example, so the mapping is guided.
- Images stay as links to the old site until the buyer uploads replacements; the editor flags
  them.
- Redirects from the old addresses can be added in one step after review.

## Acceptance criteria

- WHEN an agent calls `import_page` with valid sections THEN an unpublished page SHALL appear in
  Admin → Pages marked as imported.
- WHEN a section doesn't fit a block's schema THEN the tool SHALL refuse it with the field to fix.

## Implementation Notes

- **Tools** (`apps/server/src/modules/agent-tools/tools.ts`). `list_blocks` (read, on by default)
  returns the import catalogue in `packages/contracts/src/site-import.ts`: 14 blocks, each with
  its purpose, props as JSON Schema and an example that fits (a unit test checks every example).
  `import_page` (write, off by default, Off/Approval/On through the generic write-tool path)
  checks each section against the block's strict schema and refuses with the field path. It
  saves an unpublished page with `pages.imported_from` and the agent marker, and lists images
  still on other sites.
- **Refusals.** A slug used by a page or by a redirect gets a 409, so nothing on the site
  changes (people creating pages still take over a redirect, as before). Links must pass
  `isSafeUrl`, which now also refuses whitespace and control characters. Images must be https;
  relative image paths are resolved against the source site.
- **Redirects.** "Redirect the old address" (`POST /api/admin/pages/{id}/import-redirect`, audit
  `page.import_redirected`) adds a row to `page_redirects` once checked: not the page's own
  address, `/`, a reserved, backend (`backendPath`, now in contracts and shared with the SEO
  routes), language or file path, another page's address, or another page's redirect. It
  answers 301 once the page is published. Old paths are stored decoded, matching Hono's
  `c.req.path`, so `/über-uns` works.
- **UI.** An Imported badge and source link in Admin → Pages, an "Import with an agent" panel
  (prompt to copy, tool mode, `claude mcp add`), and an editor list of images on other sites.
- **Limits.** Block list limits are one set of constants (`blockListLimits`), shared by the
  import schemas and the editor.
- **Tests.** `tests/integration/site-import.test.ts`, `tests/unit/site-import.test.ts`,
  `apps/web/tests/e2e/site-import.spec.ts` (desktop and mobile).
- **In production** (2026-11-29, 3ccb63e, PR #48): server 16:37Z, web 16:36Z; 38 migrations,
  `pages.imported_from` exists, and Admin → Pages shows the import panel. Admin → Agents lists
  `list_blocks` and `import_page`. No pages have been imported yet.
- **Open.** No image upload, so an old-site image is replaced by editing its address. Sections
  that fit none of the 14 blocks are mapped to the closest or left out. A redirect only works
  once the domain points here. At 375px the Pages toolbar still overflows sideways (it already
  did before this change).
