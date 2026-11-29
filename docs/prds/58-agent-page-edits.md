# PRD 58: Agents propose page edits

## Goal

Agents can already write test variants (PRD 57) and translations (PRD 54). Let them propose plain
copy edits to any site page as well, so the buyer's own agent can keep the whole marketing site
current ("update the pricing FAQ for the new Team plan") without a test. No rival starter lets
an agent edit the marketing site; this is the wedge.

## Locked decisions

- A `propose_page_edit` write tool takes `{ pageId, edits: [{ sectionId, fields: [{ key, text }] }], note }`
  and stores a pending edit. It changes text only, refuses unknown keys and changed links (the
  shared guard), follows the Off/Approval/On modes, and never publishes.
- The editor shows pending agent edits as a reviewable diff on the canvas: accept all, accept per
  field, or decline. Accepting writes the draft through the normal concurrency check (409 when the
  page moved since the agent read it).
- Admin → Agents lists pending page edits beside other proposals.
- Migration 0030 for pending edits if they can't live in the existing proposals table.

## Acceptance criteria

- WHEN an agent proposes an edit THEN the page's draft SHALL stay unchanged until an admin
  accepts it.
- WHEN an admin accepts part of an edit THEN only the accepted fields SHALL change in the draft.
- WHEN the page changed since the agent read it THEN accepting SHALL say so instead of
  overwriting.

## Implementation Notes

(after shipping)
