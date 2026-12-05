# PRD 123: Automations that email people at the right moment

## Goal

The user's call (2026-12-04):

> what other features are we possibly missing on the newsletter and community front- did we ever get
> events etc? Start up those subsections with autopilot to start delivery on some of the key
> things that we're missing there. Especially when we've got our competitor pages, we should
> start working on how we make our core product better

Kit, beehiiv, Ghost, Kajabi and Circle send emails when something happens: a purchase, a
finished course, a cancellation, a quiet month. Since PRD 116 removed Loops, our only sequences
are the welcome emails.

## Locked decisions

- An automation is a trigger, optional conditions, and steps (wait, send an email, add or remove
  a tag, give or take access, notify an admin), edited as a list, not a canvas.
- Triggers come from events the product already records: subscribed, bought, plan started or
  cancelled, course finished, event attended, tag added, inactive for N days.
- Emails go through the one sender (PRD 116) and respect unsubscribes and suppressions.
- Agents can create and edit automations as drafts; an admin turns them on.

## Acceptance criteria

1. WHEN a trigger happens to a person THE SYSTEM SHALL start the automation for them once (unless
   it allows repeats) and run its steps on time.
2. WHEN an admin opens an automation THE SYSTEM SHALL show how many people are in each step and
   what each email earned.
3. Turning an automation off SHALL stop new entries and let people finish or leave, as chosen.
4. Starter automations: welcome per plan, a win-back after a cancellation, and a nudge for a
   course not finished.

## Parts

- **Part A**: the engine, triggers, steps, the editor and the starter automations.
- **Part B** (planned 2026-12-05 from the gap scan: Circle 2026-11-19, Ghost 2026-11-04 and Mighty
  2026-11-16 shipped branching and lifecycle automations): an if/else step on a plan, tag, purchase
  or email opened; triggers for a change of plan and a failed payment; and segments by tag, plan or
  purchase that newsletter sends and automations both use.

## Tasks

- Read PRD 100 B (welcome sequences), PRD 116 (one sender), PRD 82 and the event store.

## Open

From the review of part A (PR 235), left for later:

- Saving an automation that's on makes every active run due at once, so a large one sends a
  burst through the next ticks. Working out each run's due time in SQL from its step's start
  and the new wait would move only the runs a change affects.
- `personByEmail` matches `lower(email)`, which no index covers, and the hourly "goes quiet"
  query runs once for each automation using it instead of once for all of them.
- A plan grant given by an automation has no months that `rechain` can read (it reads them from
  the store order line or the gift), so after a term ahead of it is revoked it keeps its dates
  and the workspace may have a gap. A "take" also doesn't undo a subscription whose first
  payment was deferred to that grant's end (`billing/service.ts`, `deferredBillingStart`): the
  subscription starts billing later than it would have.

## Part A in production (2026-12-05)

- Merged as 46eacc93 (#235); server and web deployed 06:20Z. Production has 133 migrations, the
  `automation_flows`, `automation_flow_runs`, `automation_flow_steps`, `automation_tags` and
  `automation_unsubscribes` tables (all empty), `subscribers_confirmed_idx` and
  `automation_flow_steps_sent_idx`.
- `/api/admin/automations/flows` and a flow's people answer 401 signed out; `/admin/automations`
  and the unsubscribe page `/email/automations` load.
- At merge the branch was squashed and rebased after the live room (#234), so its migration was
  regenerated as `0132_automation-flows` (identical SQL), and again after the sample polls (#236).
- Nothing sends in production until the email settings are in (Needs you), as for the
  newsletter. The open items above stand; part B is planned in the next wave.
