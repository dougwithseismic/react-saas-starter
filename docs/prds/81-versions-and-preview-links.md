# PRD 81: Versions, preview links and scheduled publishing

## Goal

Framer keeps every published version with restore, and shares previews. We keep one draft and one
live copy.

## Locked decisions

- Every publish of a page, site part, style set or component stores a version (who, when, a
  summary of what changed); Admin and the editor list them with a visual diff and Restore (restores
  to the draft).
- Shareable preview links for a draft (signed, expiring, noindex) that non-admins can open.
- Schedule a page publish or unpublish for a time, through the job runner.
- Retention: the last 100 versions per page, older ones pruned weekly.

## Parts

Split 2026-11-30 so each ships on its own:

- **Part A: versions.** Every publish stores a version (who, when, what changed); Admin and the
  editor list them with a visual diff and Restore to the draft; the last 100 per page are kept,
  older ones pruned weekly.
- **Part B: preview links and scheduling.** Signed, expiring, noindex preview links for a draft,
  and scheduled publish or unpublish through the job runner.

## Acceptance criteria

- WHEN an admin restores an older version THEN the draft SHALL match it and publishing SHALL make
  it live.
- WHEN a preview link is opened signed out THEN the draft SHALL render until the link expires.

## Implementation Notes

(after shipping)
