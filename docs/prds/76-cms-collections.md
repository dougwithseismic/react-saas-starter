# PRD 76: CMS collections

## Goal

Framer's CMS is a collection of items with typed fields, a page template per collection at
`/<collection>/:slug`, and lists of items dropped on any page. Ours has one fixed content type (the
answers library); a blog post, a portfolio piece, a job, a team member or a changelog entry each
mean code. Ship user-defined collections with the Framer CMS grid's speed (recon:
`docs/parity/framer/recon/extract/cms-table.json`) and the editor bindings that make them pages.

## Locked decisions

- **Contract** `packages/contracts/src/collections.ts`. Field types: plain text, formatted text
  (Markdown, rendered like the Article block), image (URL now, media library once PRD 75 lands),
  link, date, toggle, number, colour, option (one of a list), file link, reference (to an item of
  another collection), multi-reference. Every collection has built-in Title, Slug (auto from title,
  unique), Status (draft, published, scheduled with a time) and timestamps.
- **Tables** `collections` (name, slug, fields jsonb, the detail page id, settings) and
  `collection_items` (collection, slug, status, publish_at, data jsonb draft + published copy,
  order). Migration 0045 (regenerated at merge).
- **Admin → CMS**: a left list of collections with item counts and Add; the grid (checkbox, Title,
  Status pill, Slug, one column per field; inline editing for text, number, toggle, option and
  date; a drawer for the rest); sort, filter, search; bulk publish, unpublish, delete; a Fields tab
  to add, reorder, rename and change fields safely (a type change that would lose data asks
  first).
- **Detail pages**: a collection can have a template page designed in the editor; text, image
  and link props on primitives can bind to a field (a "Bind to field" control in the panel that
  shows the field name instead of a value). Published items render server-side at
  `/<collection slug>/<item slug>` with head tags from the bound title/description fields (Framer's
  "CMS variables" in page metadata), and appear in the sitemap; draft items 404 publicly and
  preview in the editor via an item picker (Framer's breadcrumb item dropdown).
- **Collection List block**: pick a collection, a card design (a small tree of primitives with
  bindings, edited like any section), limit, sort (any field or manual order), filter (field
  equals/contains/is set, and "same option as the current item" on detail pages), and "Load more"
  or page numbers. Renders server-side.
- **Import and export**: CSV import with column-to-field mapping and a dry-run preview; CSV export.
- **Scheduled publishing** through the existing job runner (as PRD 43 schedules experiments).
- **Agent tools** (part B): `list_collections`, `list_items`, `draft_item` (proposal for approval),
  `import_items` (proposal) — Framer's "CMS agent" and "MCP content import".
- Admin writes audited.
- **Part A** (first round): collections, fields, grid with inline editing, detail pages with
  bindings, Collection List block with limit and sort, sitemap and head tags. **Part B**: filters,
  pagination, references, CSV, scheduling, agent tools.

## Acceptance criteria

- WHEN an admin creates a "Blog" collection with an image and a formatted-text field, adds an item
  and publishes it THEN `/blog/<slug>` SHALL render server-side through the template page with the
  item's values and head tags, and appear in the sitemap.
- WHEN a Collection List block on the home page is set to the latest three posts THEN it SHALL
  render the three newest published items in the card design.
- WHEN an item is a draft THEN its URL SHALL 404 publicly and preview in the editor.
- WHEN an admin edits a cell in the grid THEN it SHALL save inline with a visible saved state and
  undo.

## Implementation Notes

(after shipping)
