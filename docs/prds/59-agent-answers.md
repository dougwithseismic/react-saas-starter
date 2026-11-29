# PRD 59: Agents draft answers and articles

## Goal

The answers library (PRD 34) and the Article block (PRD 39) are where the site earns search and
assistant traffic. Let a connected agent research and draft them, with admins approving, so the
content roadmap runs without a writer on staff.

## Locked decisions

- Tools:
  - `list_answers` (reads): topics, titles, staleness from PRD 38/41 and gaps;
  - `get_answer` (reads);
  - `draft_answer` (writes): creates or updates an answer's draft, with question, body Markdown,
    topic, sources; never publishes;
  - `draft_article` (writes): an Article block on a new draft page from a preset.
- Every agent draft carries a visible "Drafted by an agent" marker until a person edits or
  publishes it.
- Links must point to existing site pages or to sources listed in the draft; the tool refuses
  others.
- The answers admin gets an "Agent drafts" filter. A copyable prompt for each stale answer starts
  the agent on a refresh.
- No migration if drafts fit the existing columns; otherwise 0031.

## Acceptance criteria

- WHEN an agent drafts an answer THEN it SHALL appear in the answers admin as an unpublished
  draft marked as agent-written.
- WHEN an answer is flagged stale THEN the admin SHALL offer a prompt that asks an agent to
  refresh it.

## Implementation Notes

(after shipping)
