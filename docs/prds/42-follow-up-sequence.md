# PRD 42: Follow-up sequence

## Goal

A signup, a download or a tool result starts a short email sequence that brings the reader back:
confirmed subscribers reach Loops as an event carrying their source, so a loop in Loops can start
from it, and a tool offers to email the result.

## Locked decisions

- Thin until reached. Loops sends; the starter sends a `subscribed` event with `source` when a
  subscriber confirms (behind `LOOPS_AUDIENCE_SYNC`). No scheduler in the starter.
- Tools gain an optional "Email me this" that subscribes with source `tool:<slug>` and sends the
  result link.
- A handbook recipe for building the loop in Loops; template ids stay with the user (Needs you).

## Acceptance criteria

- WHEN a subscriber confirms THEN Loops SHALL receive an event with their source.
- WHEN a visitor asks a tool to email the result THEN they SHALL get the double opt-in email and,
  once confirmed, the result link.

## Implementation Notes

Live 2026-11-29 (f465a56, PR #23), no migration.

- Confirming a subscription sends Loops the `subscribed` event with the source (`newsletter`,
  `download:<slug>`, `tool:<slug>`), so a Loops loop can start the welcome sequence per source.
- Every tool has "Email me this" beside Copy link (`POST /api/audience/tools/email`, rate-limited
  with the forms). The server rebuilds the result link from the slug and only numeric query
  values, so visitor text never reaches the email. With consent and no confirmed subscription,
  one email does both: its link confirms, then the confirm page offers "Open your result".
- Template: `LOOPS_TOOL_RESULT_TEMPLATE_ID`, falling back to the download template.
- Production checked: /tools/ab-test-sample-size renders "Email me this"; an unknown slug gets a
  400. Production has no Loops variables yet, so nothing sends until they're set (Needs you).
