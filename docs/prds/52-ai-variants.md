# PRD 52: Write test variants with AI in the editor

## Goal

GrowthBook, VWO, Framer and Webflow write variants for you. In the editor, select a section,
ask for N rewrites ("shorter", "lead with the price"), pick the ones worth testing and start a
split test in one action. Assignment stays on the server, so there's still no flicker.

## Locked decisions

- Server-side only: the browser never sees the provider key. One adapter, Anthropic by default
  (`ANTHROPIC_API_KEY`, latest Sonnet), with a fake in tests. Without a key the button explains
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
