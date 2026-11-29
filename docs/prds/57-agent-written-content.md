# PRD 57: Agents write the variants

## Goal

The user's call (2026-11-29): AI-written content "should never be 'I use an Anthropic key for
this'… It should always be that an agent like Claude Code can hook in and do these instead."
PRD 52's "Test with AI" calls Claude from the server with `ANTHROPIC_API_KEY`. Replace that
with tools a connected agent (Claude Code, a desktop assistant, a browser agent over WebMCP)
calls to read a section and propose a split test. The starter then needs no model key at all,
and the buyer brings whichever agent they already pay for. PRD 54 already does translation this
way (`get_page_text`, `save_page_translation`).

## Locked decisions

- No model calls from the server. Remove `modules/experiments/writer.ts`, the `write_variants`
  tool, `@anthropic-ai/sdk` (`pnpm remove`), `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL`, and the
  Setup item "AI-written test variants". Setup instead gets "Connect an agent", which is done
  when an admin has a personal access token or an MCP call has been logged.
- Agents read with PRD 54's `get_page_text`, extended with each top-level section's id, label
  and fields (the shared contracts walker, using the test-writing rules: no alt text).
- `propose_section_test` writes. Input: `{ pageId, sectionId, variants: [{ name, fields: [{ key, text }] }] (1–4), goal?, allocation? }`.
  It creates a DRAFT experiment that wraps the section in Split test arms on the server (move
  `wrapInSplitTest` to contracts). It only rewrites text keys that exist and never touches
  links, layout or images. It follows the normal write modes (off by default; Approval queues a
  proposal). It never starts the test: an admin starts it, or an agent does through
  `set_experiment_status` when that tool is on.
- Editor: "Test with AI" becomes "Test with an agent", built from the same pieces as PRD 54's
  "Translate with an agent": a copyable prompt naming the page and section (with the admin's own
  instruction, e.g. "lead with the price"), the connect command, and the tool's mode. While the
  panel is open, a draft for this section appears live with "Review and start".
- No migration.

## Acceptance criteria

- WHEN an agent calls `get_page_text` for a page THEN the system SHALL return its sections with
  ids and text fields.
- WHEN an agent calls `propose_section_test` with up to 4 variants THEN the system SHALL create a
  draft experiment for that section with those arms, changing only the text keys sent.
- WHEN the tool is set to Approval THEN the call SHALL wait in Admin → Agents until approved.
- WHEN the server has no model key THEN nothing in the product SHALL mention one.

## Implementation Notes

- Contracts: `section-tests.ts` replaces `variant-writer.ts`. It holds the section walker
  (`pageSections`, `sectionFields`, `sectionLabel`, `isTestableSection`, using the shared
  `text-fields.ts` walker with alt text, media, roles and placeholders skipped), `wrapInSplitTest`
  and `splitTestFor` (moved from the web app), `sectionTestInputSchema` (1–4 variants of 1–40
  fields, text up to 2000 characters, optional `goal`, `allocation` and `name`) and the
  instructions `get_page_text` hands agents. The `SplitTest` node now records the section it
  wraps in `custom.section`, since the arms' copies get fresh ids.
- Server: `get_page_text` without a language, or with the default one, returns the draft's
  top-level sections (`{ sectionId, label, fields }`; none for the shared header and footer);
  with another language it is PRD 54's translation read, unchanged. `propose_section_test`
  (admin, write tool, off by default) checks that the section is on the page and not already in
  a test, refuses keys that aren't text in that section, link or image address changes
  (`sameLinks`) and duplicate or "Control" names, then creates the draft through
  `experiments.create` (block kind, one arm per variant, default name "<section> on <page>"),
  wraps the section in the page's draft and saves it with `pages.update`. If the page save
  fails, the experiment is removed. It returns the experiment and the editor and results paths.
  Approval mode queues it like any write tool, and the generic `agent_tool.called` audit entry
  covers it, so no new audit rule.
- Removed: `modules/experiments/writer.ts`, the `write_variants` tool, `@anthropic-ai/sdk`,
  `ANTHROPIC_API_KEY`/`ANTHROPIC_MODEL` and the "AI-written test variants" Setup item. Setup's
  "Connect an agent" (Agents group, optional) is done when an admin has a personal access token
  or a tool call has come in over MCP. The registry's `viewers` and per-tool `limit` options
  stay, though no tool uses them now.
- Web: `features/agent-tools/agent-handoff.tsx` holds the shared pieces (tool mode with a link to
  Admin → Agents, copyable prompt, folded "Connect Claude Code"), used by "Translate with an
  agent" and the new "Test with an agent" (`features/experiments/test-with-agent.tsx`). The
  prompt asks for 3 variants and names the section's label, id and the page path, plus the
  admin's instruction. While the panel is open it refetches experiments every 5 seconds; when a
  new block draft for the page appears and the page's draft has its split test for this section,
  the canvas loads that draft and selects the test, whose settings offer "Review and start"
  (also shown for any draft split test).
- Concurrency: page draft saves take an optional `baseUpdatedAt`; the editor's autosave sends
  the `updatedAt` it last loaded or saved, and the server answers 409 `CONFLICT` (under the row
  lock) when the draft moved, for example because an agent drafted a test meanwhile. Autosave
  then stops and the editor offers Reload, keeping the person's edits until they choose it, so a
  stale tab can no longer drop the split test and orphan its experiment. Clients that don't send
  the field save as before. `HTTPException` can now carry an error code in `cause`.
- Tests: unit (`agent-tools.test.ts`: sections, the create call and wrapped arms, refusals, the
  5-variant cap, cleanup on a failed save), integration (`section-tests.test.ts` end to end with
  Approval and the stale editor save refused; `setup.test.ts` for "Connect an agent"), web unit
  (`section-tests.test.ts`) and e2e (`experiments.spec.ts`, the panel and a mocked draft landing;
  `admin.spec.ts`, the changed-elsewhere notice and Reload).

### In production (2026-11-29)

- Live as e95bac7 (PR #36, rebase-merged with the trailing-slash fix f841e24).
- `get_page_text` on `/` returns the home page's sections.
- Admin → Agents lists `propose_section_test` and `save_page_translation` as off, and `write_variants` is gone.
- Setup shows "Connect an agent" and doesn't mention Anthropic.
- `/pricing/` 301s to `/pricing` (query kept), and `//evil.example/` 301s to `/evil.example`.
