# PRD 41: Content loose ends

## Goal

Close the gaps PRDs 33–38 left on the content roadmap checklist.

## Locked decisions

- A published answer, topic or author whose slug changes keeps a 301 from the old address, as pages
  already do.
- The changelog gets an RSS feed next to the answers feed, linked from the changelog page head.
- Stale pages also show when a page's new visitors fell against the previous window, not only age.
- Every answer page ends in a next step (tool, download or plan) chosen in the answer editor, with a
  sensible default.
- Handbook: a Search Console DNS (TXT) recipe; a monthly recipe for checking whether ChatGPT and
  other assistants name the product, with a prompt list; and a page mapping the content roadmap
  checklist to the Admin screens.

## Acceptance criteria

- WHEN a published answer's slug changes THEN the old address SHALL answer 301 to the new one.
- WHEN a feed reader opens the changelog feed THEN it SHALL list every entry, newest first.
- WHEN a page's new visitors fall by half or more against the previous window THEN the content report
  SHALL flag it.
- WHEN an answer is published THEN its page SHALL end in a next step.

## Implementation Notes

Filled in after shipping.
