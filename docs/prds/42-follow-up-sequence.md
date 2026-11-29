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

Filled in after shipping.
