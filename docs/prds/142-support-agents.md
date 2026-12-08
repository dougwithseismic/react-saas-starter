# PRD 142: Your agent answers support, and answers become public pages

## Goal

Intercom bills for every answer its AI gives. Operator Stack's rule is that AI work comes from the
buyer's own agent (DECISIONS, 2026-11-29: "It should always be that an agent like Claude Code can
hook in and do these instead"), so support gets agent tools, not a model key on our server.

## Locked decisions

- **Agent tools on the existing registry** (`modules/agent-tools`, MCP at `/api/mcp` and WebMCP):
  `list_support_conversations` (status, assignee, since), `read_support_conversation`,
  `search_help` (/docs and /answers), `draft_support_reply`, and `send_support_reply` and
  `resolve_support_conversation` as writes.
- **Off, Approval or On**, like every write tool. Under Approval a draft waits in the
  conversation above the composer with **Send**, **Edit** and **Discard**; under On the agent's
  reply goes out under the name the owner gives it ("Ada, the assistant") and the customer can
  always ask for a person, which hands the conversation back as `open` and unassigned.
- **Never sends a note or private data** it wasn't shown: tools read what the admin's token can
  read, and notes are marked internal in what the tools return.
- **Turn a conversation into an answer.** In a resolved conversation, **Make it an answer**
  creates a draft page in Answers (PRD on answers, `modules/answers`) with the question and the
  team's reply, names and details removed, for an admin to edit and publish. An agent can do the
  same with `draft_answer_from_conversation`.
- **The prompt and connect command** show in Admin → Support → Settings → Agent, like the other
  agent features.

## Acceptance criteria

- WHEN the agent mode is Approval and an agent calls `draft_support_reply` THEN the draft SHALL
  show in the conversation and SHALL NOT reach the customer until an admin presses Send.
- WHEN the mode is Off THEN write tools SHALL answer that they're off.
- WHEN a customer writes "talk to a person" (or presses the button) in a conversation the agent
  is answering THEN it SHALL move to Open, unassigned, and the agent SHALL stop replying there.
- WHEN an admin presses Make it an answer THEN a draft answer SHALL exist with no customer name
  or email in it.

## Tasks

Tools and tests, the draft strip in the conversation, the handover, Make it an answer, the
settings card, the handbook's agent-tools page and the changelog. After PRD 140 A.

## Implementation Notes

(Filled in after shipping.)
