---
title: Jobs for your agent
summary: Hand work to your own AI agent from an automation's Ask your agent step or a daily or weekly schedule; the job waits until the agent claims it over MCP, everything it does goes through each tool's Off, Approval or On mode, and Admin → Agents → Jobs shows what it did.
section: Operate
covers-screens: /admin/agents/jobs
covers-tools: list_agent_jobs, claim_agent_job, finish_agent_job
covers-api: Agent jobs
sources: apps/server/src/modules/agent-jobs/**, apps/server/src/modules/agent-tools/agent-job-tools.ts, packages/contracts/src/agent-jobs.ts, apps/web/src/features/admin/agent-jobs.tsx, apps/web/src/features/automations/fields.tsx
---

Some work needs judgement rather than a template: a welcome post that mentions what a new member does, a summary of yesterday's support chats, a fix for the pages the site audit flagged. You can leave that work for your own AI agent, the one you connect over MCP (see [Agents and the API](/docs/agents-and-the-api)). The site runs no model and needs no model key. Each job waits until your agent checks in and claims it, and whatever your agent does then follows the same Off, Approval and On modes as any other agent action.

## Leave a job from an automation

1. Open **Admin → Automations → For people** and open an automation, or start one.
2. Under **Add a step**, press **Ask your agent**.
3. Write what your agent should do, up to 2,000 characters. For example: "Draft a welcome post for this member in the community."
4. Save, then turn the automation on.

Each person who reaches the step leaves one job about them, with their name and email and what set the automation off. They move straight on to the next step: nobody waits for the agent. The step can go on either path of a branch. If 500 jobs are already waiting, the step is passed with that as the reason, so a stuck agent can't build up a pile.

## Leave a job on a schedule

1. Open **Admin → Agents → Jobs**.
2. Press **New schedule**.
3. Name it, write the instructions, and choose **Every day** or **Every week**, the day, and the hour. Hours are in UTC.
4. Press **Add schedule**.

At that hour the schedule leaves a job. A schedule never has two jobs open at once: if the last one is still waiting or claimed when the next time comes, that time is skipped. If the server was down for a few days, it leaves one job when it's back, not one for each missed day. **Run now** leaves a job straight away (unless the last one is still open), and the switch turns a schedule off and on. You can have up to 20 schedules.

## How your agent works through them

Your agent uses three tools:

- `list_agent_jobs` lists the jobs waiting, oldest first, or any status you ask for, a page at a time.
- `claim_agent_job` claims the oldest waiting job, or one by id. It returns the instructions, who the job is about, a claim token and a short prompt to follow. The claim lasts 30 minutes, and no other agent can take the job meanwhile.
- `finish_agent_job` marks the job done or failed with a summary of what your agent did, using the claim token.

The prompt quotes your site's data (who the job is about, the automation or schedule it came from) on lines marked as data, so a name or a message can't pass for instructions. A claim that runs out lets another agent claim the job, and within a minute the job is back with the waiting ones, with a note in the log. The first agent's token then stops working, so the same job is never finished twice. After three claims that ran out, the job is marked failed. A job nobody finishes within 14 days expires.

Claiming and finishing only change the queue, so these two tools are on by default and are either Off or On in **Admin → Agents**, never Approval. The work itself is different. If your agent drafts a post, sends a reply or changes a page for a job, that tool's own mode decides what happens: under Approval the change waits for you in Admin → Agents, and a tool that's off stays off. Turn **claim_agent_job** off to stop agents taking jobs.

## The run log

**Admin → Agents → Jobs** lists every job, newest first, with where it came from, who it's about, its status and who claimed it. Filter by status (waiting, claimed, done, failed, cancelled or expired); the filter stays in the address, so you can share the link. Press a job to see its instructions, the claim and what your agent said it did. A waiting or claimed job can be cancelled; anything your agent already did, or left waiting for approval, stays.

Only admins can add, change or run schedules and cancel jobs, and each of those is recorded in the audit log. Viewers can read the log, with people's names and emails hidden and your agent's summaries hidden too. Email addresses in a schedule's instructions are hidden from them as well. Finished jobs are deleted after 90 days. When a person is removed from an automation's records, their jobs go too.
