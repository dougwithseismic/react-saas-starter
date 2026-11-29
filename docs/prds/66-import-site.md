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

(after shipping)
