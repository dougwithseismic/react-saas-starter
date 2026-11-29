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

- Migration `0031_agent-drafts.sql` adds `answers.sources`, `answers.agent_drafted_at`,
  `answers.agent_revision` and `pages.agent_drafted_at`.
- Four admin tools in `agent-tools/tools.ts`: `list_answers`, `get_answer` (reads) and
  `draft_answer`, `draft_article` (writes, off by default, Off/Approval/On like the others).
- `draft_answer` on a draft writes it in place; on a published answer it stores
  `agent_revision` and leaves the live answer and its `updated_at` alone. Two audited routes act
  on a revision: `POST /api/admin/answers/{id}/revision/publish` (409 when the answer changed
  after the agent read it) and `DELETE /api/admin/answers/{id}/revision`.
- Concurrency: a redraft needs `updatedAt` (409 when stale), and the editor now sends
  `baseUpdatedAt` on every save so a person never overwrites an agent's newer draft either.
- The link guard (`refusedLinks` in `contracts/src/agent-drafts.ts`) checks Markdown links,
  images and next-step addresses against the published site addresses (`siteAddresses`, read
  per call) and the draft's listed sources.
- `draft_article` builds the page from `articlePresets` (guide, post, plain), Article block
  first, sources listed under the Markdown.
- Stale: published and unchanged for `contentLimits.staleAfterDays`, or falling (`fallingPaths`
  in analytics). The list counts and filters both (`?show=agent|stale`).
- New response fields have Zod defaults so older payloads still parse.
- Known limits: `list_answers` computes staleness and gaps in memory over the whole library;
  the guide preset's related cards keep the template's links and aren't link-checked.

**Live 2026-11-29** (3a21b06, PR #40; server and web deployed, migration 0031 ran pre-deploy).
- Review before merge found and fixed: the regex link guard missed titled links, nested
  brackets, broken fences and spaced `<…>` targets, so it was replaced by a parse with
  mdast-util-from-markdown + GFM (`agent-tools/links.ts`, the renderer's parser), which also
  catches email autolinks and refuses query strings on site links (referral codes); article
  sources are escaped and checked in the final Markdown; Publish takes `baseUpdatedAt` and
  409s when an agent redrafted meanwhile; one revision waits at a time; unpublish moves
  `updated_at` so a waiting revision can't republish; a new draft can't take a redirecting
  address; the guide preset's related cards keep only published guides.
- Production check: on the demo, the agent tools list `list_answers` and `get_answer` on, and
  `draft_answer` and `draft_article` off by default. Admin → Answers shows the Agent drafts
  (0) and Stale (0) filters and Draft with an agent, and `?show=stale` stays in the URL. The
  public answer API returns `sources` and no agent or revision fields. There are 6 published answers.
- Open: no agent drafts in production yet, since the demo is read-only and the tools are off by default.

