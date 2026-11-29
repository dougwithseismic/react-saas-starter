# PRD 52: Write test variants with AI in the editor

## Goal

GrowthBook, VWO, Framer and Webflow write variants for you. In the editor, select a section,
ask for N rewrites ("shorter", "lead with the price"), pick the ones worth testing and start a
split test in one action. Assignment stays on the server, so there's still no flicker.

## Locked decisions

- Server-side only: the browser never sees the provider key. One adapter, Anthropic by default
  (`ANTHROPIC_API_KEY`; `claude-opus-5-5` unless `ANTHROPIC_MODEL` says otherwise, with
  server-side refusal fallbacks), with a fake in tests. Without a key the button explains
  how to turn it on.
- Only text props are rewritten; layout, links and images stay as they are.
- Admin-only, rate limited, and each generation is counted in the agent-tool call log.
- No migration.

## Acceptance criteria

- WHEN an admin asks for variants of a section THEN the system SHALL return up to 4 rewrites of
  its text that keep its structure.
- WHEN they choose variants and start a test THEN the system SHALL create the experiment with
  those arms in one step.
- WHEN no key is set THEN the editor SHALL say so instead of failing.

## Implementation Notes

- Superseded by PRD 57 (2026-11-29): the server no longer calls a model. The writer, the
  `write_variants` tool, `@anthropic-ai/sdk` and the `ANTHROPIC_*` settings are gone; connected
  agents draft section tests with `propose_section_test`. The notes below record what PRD 52
  shipped.
- Contracts: `variant-writer.ts` (fields in, named variants out; limits of 40 fields, 4
  variants, 30 generations per admin per hour). `experimentCreateSchema` takes `arms`, the names
  of the arms after the control, for one-section tests only.
- Server: `modules/experiments/writer.ts` calls `client.beta.messages.parse` with a Zod output
  format, medium effort and `fallbacks: "default"`; a refusal returns no variants. `settle` keeps
  only the keys that were sent, keeps the original where a rewrite is empty, drops variants that
  change nothing and caps the count. The `write_variants` agent tool wraps it (admin audience;
  the registry's new `viewers: false` and per-tool `limit` keep viewers out and set the hourly
  budget; 503 without a key, 409 when nothing new comes back), so every
  generation is in the agent-tool call log. Setup gains "AI-written test variants".
- Web: "Test with AI" in the full editor's Style panel for a selected top-level section
  (`features/experiments/variant-writer.tsx`, tree helpers in `variant-text.ts`). Starting the
  test creates the experiment with its arms in one POST, then wraps the section in a `SplitTest`
  client-side as one undo step.
- Production needs `ANTHROPIC_API_KEY` on the server (Needs you); until then the panel links to
  Setup.
- Production (2026-11-29, e4853d1, PR #33): `POST /api/agent/tools/write_variants` is 401
  signed out and 403 for the read-only demo viewer, which no longer sees it in
  `GET /api/agent/tools`; Setup lists "AI-written test variants" as Off with the
  `ANTHROPIC_API_KEY` step. Not yet exercised against Anthropic in production (no key).
- CI now retries a failed e2e test once (fd8220e) for the intermittent mobile access-tokens
  flake, which had failed about half of main's runs since PRD 49.
