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

## Part B: automations that branch (2026-12-05)

### Decisions

- **A branch is a step**: "If … then these steps, otherwise those". Its condition is any of an
  automation's conditions (plan, tag, purchase, segment, payment overdue, course unfinished) or
  "they opened an email" earlier in the same automation. Each path is a short list of ordinary
  steps (at most 10); a branch can't hold another branch, so the editor stays a list. After
  either path, people carry on with the step after the branch. Step ids are unique across the
  whole automation, and an automation has at most 40 steps in all.
- **The branch decides once.** Its step row records the path taken (`path`), so a run picked up
  again after a restart takes the same path.
- **Opens** come from a pixel in automation emails (a public GET that stamps `opened_at` on the
  email's step row, signed with its own purpose). Mail apps that load images for privacy count
  as opens, so the editor and docs call an open a hint, not proof.
- **Two triggers**: "Changes plan" (from and to, each any plan or a given one) reads the same
  subscription events as "Starts" and "Cancels"; "A payment fails" reads `payment.failed`. Both
  start the organisation's owners. Billing's webhook stays the only writer: these read the
  outbox, and "Their payment is overdue" reads the subscription's status (`past_due`, `unpaid`).
- **Segments** are saved rules about people: all or any of plan, has or lacks a tag, bought (a
  product or anything, ever or in the last N days), hasn't bought, subscribed. They live under
  Admin → Automations → Segments with a live count. A newsletter send can go to one (on top of
  its audience and topics), and an automation can check one as a condition or a branch. A
  segment in use by an automation or an unsent post can't be deleted.
- **Folded in from Open**: saving an automation that's on moves only the runs on a removed step
  or a wait whose length changed (their due time is worked out in SQL from when they reached the
  step); "goes quiet" runs one query for every automation using it; `user` gets an index on
  `lower(email)`.
- **From review (2026-12-05)**: a save of one that's on is checked like turning on; a run on a
  step moved into a branch, between its paths or out of one goes back to the branch that now
  decides, and one on a step that changed between a branch and a plain step moves on as if it
  were removed; a send paused before it started still uses its segment; "payment overdue"
  without an organisation on the trigger reads only the ones they own; the segment count is
  rate limited.
- A new starter, "Recover a failed payment": an email, a wait of three days, then a branch on
  "their payment is overdue" that sends a second email and tells the admins.

### Acceptance criteria

1. WHEN a run reaches a branch THE SYSTEM SHALL check its condition once, record the path, and
   take them through that path's steps and then the steps after the branch.
2. WHEN someone opens an automation email THE SYSTEM SHALL record it once, and a later branch on
   "opened" SHALL take the yes path.
3. WHEN an organisation changes plan or a payment fails THE SYSTEM SHALL start the automations
   listening for it for the organisation's owners, without writing billing state.
4. WHEN an admin sends a post to a segment THE SYSTEM SHALL send it only to subscribers in that
   segment, and the send dialog's count SHALL match.
5. WHEN an admin saves an automation that's on THE SYSTEM SHALL leave the due times of runs its
   change doesn't touch.

## Tasks

- Read PRD 100 B (welcome sequences), PRD 116 (one sender), PRD 82 and the event store.

## Open

From the review of part A (PR 235), left for later:

- A plan grant given by an automation has no months that `rechain` can read (it reads them from
  the store order line or the gift), so after a term ahead of it is revoked it keeps its dates
  and the workspace may have a gap. A "take" also doesn't undo a subscription whose first
  payment was deferred to that grant's end (`billing/service.ts`, `deferredBillingStart`): the
  subscription starts billing later than it would have.

Part B folded in the other three: due times on a save, the `lower(email)` index and one "goes
quiet" query for every automation.

From part B's UX pass and review, left for later:

- A step can't be moved into a branch's path, out of one, or between its paths: remove it and
  add it again where it belongs. People on a step that's removed go on to the next step that's
  still there.
- A segment's live count reads every confirmed subscriber and every account with a confirmed
  address, 2,000 at a time, a moment after each change in the editor. That's fine for lists in
  the tens of thousands. A bigger list wants the rules matched in SQL, or a cap.
- An automation's open pixel is a hint: mail apps that load pictures for privacy open every
  email, and the branch can't tell which those are.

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

## Part B in production (2026-12-05)

- Live in d6cf0ada (#246), merged in one batch with #243, #251, #248 and #249. The migration was
  regenerated as `0135_automations-branch` (identical SQL) after the order bump took 0134.
  Production has 136 migrations, the `people_segments` table and the steps' `opened_at` and
  `path` columns.
- At merge two review fixes went in: saving a flow gives its claimed runs a fresh claim id, so a
  worker that read the old steps can't write, and the segment count is rate limited per address
  block. Nothing sends until the email settings are in (Needs you).

