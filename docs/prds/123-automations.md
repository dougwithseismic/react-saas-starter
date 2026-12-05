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
