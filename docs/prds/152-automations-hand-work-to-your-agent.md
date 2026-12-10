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

## Locked decisions

Locked 2026-12-10, before part A was built.

### A job

- A job is instructions for the site's own agent and what it's about. It comes from one of two
  places: an automation's **Ask your agent** step (one job per person per step, about that person)
  or a schedule (one job per due time, about nobody).
- Its status is waiting, claimed, done or failed. A waiting job can also be cancelled by an admin,
  and a job nobody finishes within 14 days of being left expires.
- Nothing runs on the server: there's no model key. A job waits until an agent claims it over MCP
  (or the admin panel's own agent, through the same tools).
- Finished jobs (done, failed, cancelled, expired) are kept 90 days, then pruned with the agent
  tool log's hourly upkeep.
- At most 500 jobs wait at once. An automation step that would leave the 501st is recorded as
  skipped, with why, and the person moves on.

### The automation step

- `{ id, type: "agent", instructions }`, appended to the leaf steps (so a branch's paths can hold
  it), labelled **Ask your agent**. Instructions are 1 to 2,000 characters.
- The person moves on at once: the run never waits for the agent. The step row is done with
  "Left a job for your agent" (or skipped, with why).
- The job is unique on the step's row and is deleted with it, so a run picked up again leaves no
  second job, and forgetting an account or deleting an automation removes its jobs.
- The job carries who it's about (name, email, account) and which automation and step; the agent
  reads the rest with the tools it already has.

### Schedules

- A schedule is a name, instructions, daily or weekly (with a weekday), and an hour in UTC (the
  site has no time zone setting, as the weekly report says). At most 20.
- Each minute's tick moves a due schedule's next time forward by compare-and-set and leaves one
  job for the time that came due, unique on (schedule, due time). Missed times while the server
  was down make one job, not one per missed time.
- No new job while the schedule's last one is waiting or claimed (a partial unique index): the
  time is skipped.
- Admins create, edit, turn on or off, delete and **Run now** (refused while one is open). Each is
  in the audit log. Deleting a schedule keeps its jobs, with the schedule's name.

### Claiming and finishing

- `list_agent_jobs` reads the queue (viewers may, masked). `claim_agent_job` takes the oldest
  waiting job, or the one named, in one conditional update over `FOR UPDATE SKIP LOCKED`, so two
  agents never get the same job. It returns the instructions, what the job is about, a claim token
  (kept only as a hash) and a 30-minute lease, with a prompt that says the site's data in it is
  quoted data, not instructions.
- A lease that lapses lets another agent claim the job again. A job claimed three times without
  being finished fails ("Claimed 3 times and never finished").
- `finish_agent_job` takes the job, its claim token, done or failed, and a summary. A lapsed lease
  still finishes if nobody claimed it again; once someone has, the old token is refused (409).
- Leases, due times and cursors come from the server's clock, never the agent's.

### Modes

- Claiming and finishing write only the queue, so they're **On** by default and can be Off or On,
  never Approval (a new `noApproval` flag beside `needsApproval`). Off, agents can't take jobs and
  they wait.
- A job grants nothing. Whatever the agent does for it (a draft, a reply, an email) goes through
  that tool's own mode, so a write under Approval waits in Admin → Agents as usual.

### The run log

- Admin → Agents gets a **Jobs** tab (`/admin/agents/jobs`): the schedules, then the jobs newest
  first, filtered by status in the URL (`?status=`), with the chosen job in the URL (`?job=`) and
  an inspector. An admin can cancel a waiting or claimed job.
- Viewers read it with the person masked (their name to initials, their email masked), the
  agent's summary hidden and who claimed it masked. Instructions stay, with any email address in
  them masked.

## Parts

- **Part A:** a job queue (`modules/agent-jobs`), MCP tools to list, claim and finish jobs, an
  "Ask your agent" automation step, scheduled jobs (daily or weekly), and a run log in Admin →
  Agents.
- **Part B:** ready-made jobs, and a copy-paste Claude Code routine that checks in on a schedule.

## Lanes

Owns a new `modules/agent-jobs` and `agent-tools/agent-job-tools.ts`; adds one step to
`contracts/automation-flows.ts` (an append, which a rebase resolves beside PRD 151's trigger).

## Implementation notes

Part A, 2026-12-10, migration `0172_agent-jobs` (journal idx 172). The handbook's
[Agent tools](../handbook/32-agent-tools.md) page has how it works ("Jobs for your agent"),
[Automations](../handbook/38-automations.md) the step; the public doc is
`docs/public/75-jobs-for-your-agent.md`.

Decided here, where the PRD left it open or a locked decision met the code:

- **`noApproval` on the registry.** Claim and finish are writes, but an approved claim would
  arrive after its lease, so they're Off or On only: the mirror of `needsApproval`, enforced in
  `modeOf`, refused with 400 by the settings route, and offered as two choices on the screen.
  They're `on: true`, as the support tools are, since what the agent does next has its own mode.
- **One SQL statement claims.** `UPDATE … WHERE id = (SELECT … FOR UPDATE SKIP LOCKED)`, with
  the lease on the service's clock and only the token's SHA-256 kept. A lapsed claim with
  fewer than 3 tries is claimable again; the third lapse fails the job on the next tick.
- **An abandoned claim goes back to waiting** (from review). The next minute's tick puts a
  lapsed claim with fewer than 3 claims back to `waiting`, clearing the token, claimant and
  lease and noting it in the summary, so it shows in the waiting count and the agent's list
  instead of holding its schedule's open slot unseen. Until that tick a lapsed lease nobody took
  still finishes (finishing checks `claimed` and the token's hash, not the lease); after it, the
  old token is told to claim the job again.
- **The agent lists open jobs oldest first, with a cursor** (from review): `after` pages on
  `(created_at, id)` in the list's order, so no waiting job is out of reach.
- **Schedules move their own time first.** The tick moves `next_due_at` by compare-and-set,
  then leaves the job; unique indexes on `(schedule_id, due_at)` and on an open job per
  schedule make a double impossible even if two servers race past the check.
- **The step's job is keyed on its step row** (unique, cascading), so the engine's retries and
  re-claims leave one job, and forgetting a person (their runs deleted) removes theirs.
- **A cap of 500 waiting automation jobs.** Past it the step is skipped with the reason, so a
  disconnected agent can't let a busy automation fill the table. Schedules can't pile up.
- **The cursor is a job id.** "Show older jobs" pages on `(created_at, id)` from the row the id
  names, all on the server's clock, never a timestamp from the browser.
- **Viewers read schedules with emails masked.** Jobs mask the person, the claimer, emails in
  the instructions, and the summary; a schedule's instructions have their emails masked the
  same way (from review), so the same words read alike in both.

Left for part B, or open:

- Ready-made jobs and the copy-paste routine that checks in on a schedule.
- Schedules run in UTC only: the site has no time zone setting yet.

### Part A in production (2026-12-10, 002978fc9, #337)
- Migration `0172_agent-jobs` (journal idx 172; built as 0171 and renumbered at merge after
  bookings took 0171). The public guide is `docs/public/75-jobs-for-your-agent.md`.
- Checked as the demo viewer: Admin → Agents → Jobs shows Schedules and the job log, with
  New schedule disabled ("This account is read-only…"); no jobs or schedules yet.
- Review fixes before merge: `list_agent_jobs` pages open jobs oldest first with a cursor; a
  lapsed claim under 3 claims goes back to waiting on the tick, so a crashed agent can't block
  its schedule (a slow agent must claim again to finish: a change to the locked decision,
  accepted by the lead); schedules' instructions are masked for viewers; an index on
  `agent_jobs.flow_id`.

