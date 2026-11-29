# PRD 51: Agents propose, admins approve

## Goal

Rivals (GrowthBook 5.2, VWO's MCP, Framer's agent) let an agent run experiments with a human
approval step. Our agent tools can already start a test or decide an affiliate application, but a
write either runs at once or is off. Add a third setting, "needs approval": the agent's call is
queued, an admin sees what it wants to do and approves or declines it, and only then does it run.
Add tools for the growth loop itself so an agent can draft a test and a page rule.

## Locked decisions

- Each writing tool has one of three modes: off, needs approval, on. Writes default to off, as
  today. Read tools are unaffected.
- A call in "needs approval" mode is validated and checked for audience exactly like a normal
  call, then stored with its input and caller and answered with `{ status: "pending",
  proposalId }`. Nothing else happens until an admin decides.
- Approving runs the tool's handler with the input as stored, as the approving admin (not the
  agent's user, whose role may have changed), and records the result. Declining needs no reason (one is optional). Proposals expire
  after 7 days.
- Admin → Agents gets a Proposals tab: what was asked in plain words, by whom, when, the input,
  and Approve / Decline. Each decision is audited (`agent.proposal_approved`,
  `agent.proposal_declined`). A new proposal raises an admin alert (PRD 48).
- An agent can read the outcome with `get_proposal`.
- New tools: `create_experiment` (a draft page test from one template change with Variant B's
  text) and `show_variant_to_audience` (a PRD 49 rule from a finished test). Both write; both
  default to off.
- Migration 0027.

## Acceptance criteria

- WHEN a tool is set to needs approval and an agent calls it THEN the system SHALL store a
  proposal, answer pending, and change nothing else.
- WHEN an admin approves a proposal THEN the system SHALL run the tool as the approving admin and
  show the result; WHEN they decline THEN the tool SHALL never run.
- WHEN a proposal is older than 7 days THEN it SHALL show as expired and can't be approved.
- WHEN an agent calls `get_proposal` THEN it SHALL see pending, approved (with the result),
  declined or expired.
