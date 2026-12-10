# PRD 152: Automations and schedules hand work to your own agent

## Goal

Planned 2026-12-10 from a gap scan. Circle shipped Bots on 2026-11-19: AI agents that run on a
schedule or a trigger, on Circle's AI credits. Here agents act only when a person prompts them,
and an automation's steps stop at wait, email, tag, access, notify and branch.

Done means an automation or a schedule can leave a job for the site's own agent ("draft a
welcome post for this member", "summarise this week's support chats"), the agent picks it up the
next time it checks in over MCP, and its work goes through the same Off / Approval / On modes as
any agent action. No model key on the server (see the agents page): jobs wait until an agent
claims them.

## Parts

- **Part A:** a job queue (`modules/agent-jobs`), MCP tools to list, claim and finish jobs, an
  "Ask your agent" automation step, scheduled jobs (daily or weekly), and a run log in Admin →
  Agents.
- **Part B:** ready-made jobs, and a copy-paste Claude Code routine that checks in on a schedule.

## Lanes

Owns a new `modules/agent-jobs` and `agent-tools/agent-job-tools.ts`; adds one step to
`contracts/automation-flows.ts` (an append, which a rebase resolves beside PRD 151's trigger).

## Implementation notes
