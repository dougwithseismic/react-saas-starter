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

Live 2026-11-29 as a74f2a9 (PR #38), migration 0030 (`page_edits`; 30 migrations in production).

- `propose_page_edit` (write, off by default, Off/Approval/On) stores a pending edit per page; a
  newer edit replaces the waiting one. Refuses unknown or repeated keys, moved links (shared
  `sameLinks` guard), header/footer/not-found, no-op edits; 409 on a stale `baseUpdatedAt`.
  `get_page_text` now returns `baseUpdatedAt`. Each new edit raises an `agent.proposed` alert.
- Admin routes `GET /api/admin/page-edits`, `POST /api/admin/pages/{pageId}/edits/{editId}/accept`
  (`{ keys?, force? }`) and `/decline` (`{ keys? }`), admin-only and audited
  (`page.edit_accepted`, `page.edit_declined`). Accepting writes only the chosen fields through
  `pages.update` with the draft's `updatedAt`; stale → 409 unless `force`, and a field whose text
  changed is always refused.
- Editor: "Suggested edits" card over the canvas (bottom sheet on phones), word-level diff, dashed
  outlines on touched blocks, accept/decline per field or all, changed-elsewhere notice reused.
  "Edit copy with an agent" handoff in the Style panel for the page.
- Checked live: `/api/admin/agent-tools` lists `propose_page_edit`, `/api/admin/page-edits` returns
  `{ edits: [], pending: 0 }`, Admin → Agents renders, the pricing editor shows the handoff panel.
  The demo is read-only, so a live propose/accept wasn't run; the integration test covers it.
- Open: in Approval mode the call waits as a proposal and the stored edit then needs the editor
  review (two steps). Staleness is page-level, so an admin's own autosave also turns the buttons
  into "Accept anyway"; the per-field check still protects changed text.
