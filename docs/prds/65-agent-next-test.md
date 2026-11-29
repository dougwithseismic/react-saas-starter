# PRD 65: Agents suggest the next test

## Goal

Deepen the wedge: we own the funnel, revenue and test history, so an agent can say what to test
next and why, then draft it for approval. Rivals sell this loop as a separate product.

## Locked decisions

- No model on the server (DECISIONS, 2026-11-29). A read tool `get_growth_opportunities`
  returns ranked, explained opportunities computed on the server from data we hold: pages with
  traffic and weak conversion, finished tests' learnings, untested high-traffic sections,
  audiences where a variant leads.
- The agent drafts the test with the existing tools (`propose_split_test` and friends) under
  Off/Approval/On.
- Admin → Experiments shows the same opportunities with a copyable prompt per item.

## Acceptance criteria

- WHEN a page has traffic and no test THEN it SHALL appear as an opportunity with its numbers
  and a reason.
- WHEN an agent calls `get_growth_opportunities` THEN it SHALL get the same list the admin sees.

## Implementation Notes

(after shipping)
