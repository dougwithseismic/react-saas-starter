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

(after shipping)
