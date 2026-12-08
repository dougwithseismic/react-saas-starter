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

Shipped 2026-12-08 in 38b41812 (PR #291, merged together with #290), migration 0146_support-agent (`support_agent_settings`, `support_drafts`, `support_conversations.handed_over_at`, `support_messages.agent_name`).

- Seven support tools on the agent-tools registry: list, read, search help, draft a reply, send a reply, resolve, and draft an answer from a conversation. The server calls no model.
- Admin → Support → Settings → Agent: Off, Approval or On, the name customers see, the prompt to paste and Connect Claude Code. Support's own mode decides; the four writers are on in the registry so Admin → Agents doesn't queue them a second time.
- Approval keeps the reply as a draft above the composer with Send, Edit and Discard. A teammate's reply, an assignment, a handover or switching to Off drops it, checked under the conversation's row lock.
- Talk to a person, typed or pressed, moves the conversation to Open and unassigned; the agent's writers answer CONFLICT from then on.
- Make it an answer (resolved conversations) drafts an answer with names, emails and phone numbers removed; nothing is published.
- Production, 2026-12-08: the Agent card renders in the read-only demo (so 0146's table answers); `/api/admin/support/agent` answers 401 signed out; a visitor's `POST /api/support/person` with no conversation returns their empty chat.
- Open: `search_help` overlaps 140 B's help suggestions.
